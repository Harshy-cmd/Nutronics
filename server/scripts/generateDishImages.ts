import fs from "node:fs";
import path from "node:path";
import { GoogleGenAI } from "@google/genai";
import sharp from "sharp";
import { config } from "../src/config.js";
import { db } from "../src/db/schema.js";
import { sanitizeGeminiError } from "../src/services/llm/geminiProvider.js";
import {
  getVerifiedDietFoods,
  slugifyFoodId,
  upsertDishImageManifest,
} from "../src/services/diet/dietService.js";

const DISH_BUCKET = "dish-images";

export interface DishImageTarget {
  foodId: string;
  name: string;
  category: string;
  servingSize: string;
  inCurrentPlans: boolean;
}

/**
 * Collects verified dataset dishes prioritized cleanly:
 * 1. Dishes currently referenced in any patient's `meal_items`
 * 2. Curated composite / direct dishes (`food-*`)
 * 3. Remaining IFCT2017 entries
 */
export function collectPrioritizedDishes(planOnly = false): DishImageTarget[] {
  const planRows = db.prepare("SELECT DISTINCT food_id FROM meal_items").all() as Array<{
    food_id: string;
  }>;
  const planFoodIds = new Set(planRows.map((r) => r.food_id));
  const verifiedFoods = getVerifiedDietFoods();

  const targets: DishImageTarget[] = verifiedFoods
    .filter((f) => !planOnly || planFoodIds.has(f.id))
    .map((f) => ({
      foodId: f.id,
      name: f.name,
      category: f.category,
      servingSize: f.servingSize,
      inCurrentPlans: planFoodIds.has(f.id),
    }));

  targets.sort((a, b) => {
    if (a.inCurrentPlans !== b.inCurrentPlans) return a.inCurrentPlans ? -1 : 1;
    const aCurated = a.foodId.startsWith("food-") ? 0 : 1;
    const bCurated = b.foodId.startsWith("food-") ? 0 : 1;
    if (aCurated !== bCurated) return aCurated - bCurated;
    return a.name.localeCompare(b.name);
  });

  return targets;
}

export function getDishDiskFilename(foodId: string): string {
  return `${slugifyFoodId(foodId)}.webp`;
}

export function hasExistingDishImage(foodId: string): boolean {
  const filename = getDishDiskFilename(foodId);
  return fs.existsSync(path.join(config.dishImagesPath, filename));
}

function hasSupabaseConfig(): boolean {
  return Boolean(process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
}

function supabaseHeaders(contentType?: string): Record<string, string> {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY!.trim();
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    ...(contentType ? { "Content-Type": contentType } : {}),
  };
}

async function ensureDishImagesBucket(): Promise<void> {
  if (!hasSupabaseConfig()) return;
  const baseUrl = process.env.SUPABASE_URL!.trim().replace(/\/$/, "");
  const res = await fetch(`${baseUrl}/storage/v1/bucket`, {
    method: "POST",
    headers: { ...supabaseHeaders("application/json"), Prefer: "return=minimal" },
    body: JSON.stringify({
      id: DISH_BUCKET,
      name: DISH_BUCKET,
      public: true,
      file_size_limit: 2 * 1024 * 1024,
      allowed_mime_types: ["image/webp", "image/png", "image/jpeg"],
    }),
  });
  if (res.ok || res.status === 409) return;
  const check = await fetch(`${baseUrl}/storage/v1/bucket/${DISH_BUCKET}`, {
    headers: supabaseHeaders(),
  });
  if (check.ok) return;
  const body = await res.text().catch(() => "");
  throw new Error(`Supabase bucket check failed (${res.status}): ${body.slice(0, 200)}`);
}

async function uploadDishImageToSupabase(filename: string, bytes: Buffer): Promise<string> {
  const baseUrl = process.env.SUPABASE_URL!.trim().replace(/\/$/, "");
  const uploadUrl = `${baseUrl}/storage/v1/object/${DISH_BUCKET}/${encodeURIComponent(filename)}`;
  const res = await fetch(uploadUrl, {
    method: "POST",
    headers: { ...supabaseHeaders("image/webp"), "x-upsert": "true" },
    body: new Uint8Array(bytes),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Supabase upload failed (${res.status}): ${body.slice(0, 200)}`);
  }
  return `${baseUrl}/storage/v1/object/public/${DISH_BUCKET}/${encodeURIComponent(filename)}`;
}

function buildFoodPhotoPrompt(dish: DishImageTarget): string {
  return [
    `Overhead studio food photograph of ${dish.name} (${dish.servingSize}) served in a clean matte ceramic bowl or plate.`,
    "Minimalist plain soft warm-neutral background, natural soft daylight, realistic appetizing Indian home-cooked presentation.",
    "Centered composition, crisp focus, no text, no watermarks, no hands, no utensils overlapping.",
  ].join(" ");
}

async function generateDishPngOrBytes(ai: GoogleGenAI, dish: DishImageTarget, model: string): Promise<Buffer> {
  if (model.startsWith("imagen-")) {
    const res = await ai.models.generateImages({
      model,
      prompt: buildFoodPhotoPrompt(dish),
      config: {
        numberOfImages: 1,
        aspectRatio: "1:1",
      },
    });
    const b64 = res.generatedImages?.[0]?.image?.imageBytes;
    if (!b64) {
      throw new Error(`No image bytes returned by ${model} for ${dish.foodId}`);
    }
    return Buffer.from(b64, "base64");
  }

  const response = await ai.models.generateContent({
    model,
    contents: buildFoodPhotoPrompt(dish),
    config: {
      responseModalities: ["IMAGE"],
    },
  });
  const parts = response.candidates?.[0]?.content?.parts || [];
  const imgPart = parts.find((p: any) => p.inlineData?.data);
  if (!imgPart?.inlineData?.data) {
    throw new Error(`No inline image returned by ${model} for ${dish.foodId}`);
  }
  return Buffer.from(imgPart.inlineData.data, "base64");
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const planOnly = args.includes("--plan-only");
  const noUpload = args.includes("--no-upload");
  const uploadExisting = args.includes("--upload-existing");
  const fromDirArg = args.find((a) => a.startsWith("--from-dir="));
  const limitArg = args.find((a) => a.startsWith("--limit="));
  const modelArg = args.find((a) => a.startsWith("--model="));
  const limit = limitArg ? Math.max(1, Number(limitArg.split("=")[1]) || 0) : Infinity;
  const model =
    modelArg?.split("=")[1]?.trim() ||
    process.env.GEMINI_IMAGE_MODEL?.trim() ||
    "gemini-2.5-flash-image";

  fs.mkdirSync(config.dishImagesPath, { recursive: true });

  const prioritized = collectPrioritizedDishes(planOnly);
  const shouldUpload = !noUpload && hasSupabaseConfig();

  if (fromDirArg) {
    const sourceDir = path.resolve(fromDirArg.slice("--from-dir=".length));
    if (!fs.existsSync(sourceDir) || !fs.statSync(sourceDir).isDirectory()) {
      console.error(`Source directory not found: ${sourceDir}`);
      process.exit(1);
    }

    const files = fs
      .readdirSync(sourceDir)
      .filter((f) => /\.(png|jpe?g|webp|avif)$/i.test(f));

    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const filesByNorm = new Map<string, string>();
    for (const file of files) {
      const base = path.basename(file, path.extname(file));
      filesByNorm.set(norm(base), path.join(sourceDir, file));
    }

    if (shouldUpload) {
      await ensureDishImagesBucket();
    }

    let imported = 0;
    const unmatchedFiles = new Set(files);

    for (const dish of prioritized) {
      const matchedSource = filesByNorm.get(norm(dish.name));
      if (!matchedSource) continue;

      unmatchedFiles.delete(path.basename(matchedSource));
      const filename = getDishDiskFilename(dish.foodId);
      const outPath = path.join(config.dishImagesPath, filename);

      const rawBuffer = fs.readFileSync(matchedSource);
      const webpBuffer = await sharp(rawBuffer)
        .rotate()
        .resize(480, 480, { fit: "cover" })
        .webp({ quality: 82 })
        .toBuffer();
      fs.writeFileSync(outPath, webpBuffer);

      let storedUrl: string | undefined;
      if (shouldUpload) {
        storedUrl = await uploadDishImageToSupabase(filename, webpBuffer);
      }
      upsertDishImageManifest(dish.foodId, filename, "image/webp", storedUrl);
      imported++;
      console.log(`[IMPORTED ${imported}] ${dish.foodId} (${dish.name}) <- ${path.basename(matchedSource)} -> ${storedUrl || filename}`);
    }

    console.log(`Imported ${imported} dish images. Unmatched files in ${sourceDir}: ${unmatchedFiles.size}`);
    if (unmatchedFiles.size > 0) {
      console.log("Unmatched:", Array.from(unmatchedFiles));
    }
    return;
  }

  if (uploadExisting) {
    if (!shouldUpload) {
      console.error("Supabase Storage requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env");
      process.exit(1);
    }
    await ensureDishImagesBucket();
    let uploaded = 0;
    for (const dish of prioritized) {
      const filename = getDishDiskFilename(dish.foodId);
      const diskPath = path.join(config.dishImagesPath, filename);
      if (!fs.existsSync(diskPath)) continue;
      const bytes = fs.readFileSync(diskPath);
      const publicUrl = await uploadDishImageToSupabase(filename, bytes);
      upsertDishImageManifest(dish.foodId, filename, "image/webp", publicUrl);
      uploaded++;
      console.log(`[UPLOADED ${uploaded}] ${dish.foodId} -> ${publicUrl}`);
    }
    console.log(`Uploaded ${uploaded} existing WebP images to Supabase bucket "${DISH_BUCKET}".`);
    return;
  }

  const pending = prioritized.filter((d) => !hasExistingDishImage(d.foodId));
  const alreadyPresent = prioritized.length - pending.length;
  const batch = Number.isFinite(limit) ? pending.slice(0, limit) : pending;

  console.log(`Dish images directory: ${config.dishImagesPath}`);
  console.log(`Supabase Storage upload: ${shouldUpload ? `enabled (bucket: ${DISH_BUCKET})` : "disabled (local storage only)"}`);
  console.log(`Total eligible dishes (${planOnly ? "current plan only" : "full dataset"}): ${prioritized.length}`);
  console.log(`Already generated (skipped): ${alreadyPresent}`);
  console.log(`Remaining to generate: ${pending.length} (batch size: ${batch.length})`);

  if (dryRun) {
    console.log("Dry-run mode: first 15 queued dishes:");
    for (const d of batch.slice(0, 15)) {
      console.log(`  - [${d.foodId}] ${d.name} (${d.inCurrentPlans ? "in-plan" : "catalog"}) -> ${getDishDiskFilename(d.foodId)}`);
    }
    return;
  }

  if (batch.length === 0) {
    console.log("All target dishes already have WebP images.");
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    console.error("GEMINI_API_KEY is required in .env to generate dish photos.");
    process.exit(1);
  }

  if (shouldUpload) {
    await ensureDishImagesBucket();
  }

  const ai = new GoogleGenAI({ apiKey });
  let generatedCount = 0;
  let failedCount = 0;

  for (const dish of batch) {
    const filename = getDishDiskFilename(dish.foodId);
    const outPath = path.join(config.dishImagesPath, filename);
    if (fs.existsSync(outPath)) {
      continue;
    }
    try {
      const rawBuffer = await generateDishPngOrBytes(ai, dish, model);
      const webpBuffer = await sharp(rawBuffer)
        .resize(480, 480, { fit: "cover" })
        .webp({ quality: 82 })
        .toBuffer();
      fs.writeFileSync(outPath, webpBuffer);

      let storedUrl: string | undefined;
      if (shouldUpload) {
        storedUrl = await uploadDishImageToSupabase(filename, webpBuffer);
      }
      upsertDishImageManifest(dish.foodId, filename, "image/webp", storedUrl);
      generatedCount++;
      console.log(`[OK ${generatedCount}/${batch.length}] ${dish.foodId} (${dish.name}) -> ${storedUrl || filename}`);
    } catch (err) {
      failedCount++;
      const cleanErr = sanitizeGeminiError(err, apiKey);
      console.error(`[FAIL] ${dish.foodId} (${dish.name}): ${cleanErr.message}`);
    }
  }

  console.log(`Finished. Generated: ${generatedCount}, Failed: ${failedCount}, Skipped: ${alreadyPresent}.`);
}

if (import.meta.filename === path.resolve(process.argv[1] || "")) {
  main().catch((err) => {
    console.error("Dish image script error:", err);
    process.exit(1);
  });
}
