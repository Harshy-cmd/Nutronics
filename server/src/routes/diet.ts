import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { DISCLAIMER } from "../services/aiEngine.js";
import {
  addDishesToMeal,
  getPatientDietPlan,
  listVerifiedFoodsForPatient,
  removeDishFromMeal,
  setMealSlotEaten,
  swapMealDish,
} from "../services/diet/dietService.js";
import {
  DietPlanValidationError,
  generateAndSaveAiDietPlan,
} from "../services/diet/dietPlanGenerator.js";

export interface DietRouterOptions {
  llmGenerateJson?: (prompt: string) => Promise<unknown>;
}

const AddItemsSchema = z.object({
  day: z.number().int().min(0).max(6),
  slot: z.enum(["Breakfast", "Lunch", "Dinner", "Snack"]),
  items: z
    .array(
      z.object({
        foodId: z.string().min(1),
        quantity: z.number().finite().min(0.25).max(6).optional(),
      })
    )
    .min(1)
    .max(10),
});

const SwapSchema = z
  .object({
    itemId: z.number().int().positive().optional(),
    mealId: z.number().int().positive().optional(),
    foodId: z.string().min(1),
    quantity: z.number().finite().min(0.25).max(6).optional(),
  })
  .refine((d) => d.itemId !== undefined || d.mealId !== undefined, {
    message: "itemId or mealId is required",
  });

const SlotEatenSchema = z.object({
  eaten: z.boolean(),
});

export function createDietRouter(options?: DietRouterOptions) {
  const router = Router();

  // GET /api/patient/diet
  router.get("/", (req: Request, res: Response) => {
    const plan = getPatientDietPlan(req.user!.id);
    res.json({
      ...plan,
      disclaimer: DISCLAIMER,
    });
  });

  // GET /api/patient/diet/foods
  router.get("/foods", (req: Request, res: Response) => {
    const q = typeof req.query.q === "string" ? req.query.q : "";
    const filterParam = typeof req.query.filter === "string" ? req.query.filter : "all";
    const filter = ["all", "lower_calorie", "high_protein", "low_sodium"].includes(filterParam)
      ? (filterParam as "all" | "lower_calorie" | "high_protein" | "low_sodium")
      : "all";
    const limit = typeof req.query.limit === "string" ? Number(req.query.limit) || 150 : 150;

    const catalog = listVerifiedFoodsForPatient(req.user!.id, { q, filter, limit });
    res.json({
      ...catalog,
      disclaimer: DISCLAIMER,
    });
  });

  // POST /api/patient/diet/items
  router.post("/items", (req: Request, res: Response) => {
    const parsed = AddItemsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid dish selection" });
    }
    try {
      const diet = addDishesToMeal(
        req.user!.id,
        parsed.data.day,
        parsed.data.slot,
        parsed.data.items
      );
      res.status(201).json({ ok: true, diet });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // DELETE /api/patient/diet/items/:itemId
  router.delete("/items/:itemId", (req: Request, res: Response) => {
    const itemId = Number(req.params.itemId);
    if (!Number.isInteger(itemId) || itemId <= 0) {
      return res.status(400).json({ error: "Invalid dish item id" });
    }
    try {
      const diet = removeDishFromMeal(req.user!.id, itemId);
      res.json({ ok: true, diet });
    } catch (err) {
      const message = (err as Error).message;
      res.status(message.includes("not found") ? 404 : 400).json({ error: message });
    }
  });

  // POST /api/patient/diet/swap
  router.post("/swap", (req: Request, res: Response) => {
    const parsed = SwapSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid meal swap" });
    }
    try {
      const diet = swapMealDish(req.user!.id, parsed.data);
      res.json({ ok: true, verificationStatus: "PENDING", diet });
    } catch (err) {
      const message = (err as Error).message;
      res.status(message.includes("not found") ? 404 : 400).json({ error: message });
    }
  });

  // PATCH /api/patient/diet/slots/:day/:slot/eaten
  router.patch("/slots/:day/:slot/eaten", (req: Request, res: Response) => {
    const day = Number(req.params.day);
    const slot = String(req.params.slot);
    const parsed = SlotEatenSchema.safeParse(req.body);
    if (!Number.isInteger(day) || day < 0 || day > 6 || !parsed.success) {
      return res.status(400).json({ error: "Invalid meal slot status update" });
    }
    try {
      const diet = setMealSlotEaten(req.user!.id, day, slot, parsed.data.eaten);
      res.json({ ok: true, diet });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // POST /api/patient/diet/generate
  router.post("/generate", async (req: Request, res: Response) => {
    try {
      const diet = await generateAndSaveAiDietPlan(req.user!.id, {
        llmGenerateJson: options?.llmGenerateJson,
      });
      res.status(201).json({ ok: true, diet });
    } catch (err) {
      if (err instanceof DietPlanValidationError) {
        return res.status(err.statusCode).json({
          error: err.message,
          code: err.code,
          violations: err.violations,
        });
      }
      const message = (err as Error).message || "Failed to generate personalized diet plan";
      res.status(502).json({ error: message });
    }
  });

  return router;
}
