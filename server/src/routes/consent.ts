import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { userRepository, CURRENT_CONSENT_VERSION } from "../db/repositories/userRepository.js";

export const consentRouter = Router();

const consentPostSchema = z.object({
  action: z.enum(["grant", "revoke"]),
}).strict();

consentRouter.get("/", (req: Request, res: Response) => {
  const userId = req.user!.id;
  const consent = userRepository.getConsent(userId);

  const status = consent?.isValid
    ? "GRANTED"
    : consent?.revokedAt
    ? "REVOKED"
    : "NOT_GRANTED";

  res.json({
    status,
    version: consent?.version || null,
    requiredVersion: CURRENT_CONSENT_VERSION,
    text: {
      en: "I consent to Nutronics processing my health conditions and dietary profile to provide personalized clinical nutrition guidance. I understand this does not replace professional medical advice.",
      hi: "मैं व्यक्तिगत नैदानिक पोषण मार्गदर्शन प्राप्त करने के लिए न्यूट्रॉनिक्स को अपनी स्वास्थ्य स्थितियों और आहार प्रोफ़ाइल को संसाधित करने की सहमति देता/देती हूँ। (Pending native-speaker clinical review)",
      kn: "ವೈಯಕ್ತಿಕಗೊಳಿಸಿದ ಕ್ಲಿನಿಕಲ್ ಪೌಷ್ಟಿಕಾಂಶ ಮಾರ್ಗದರ್ಶನವನ್ನು ಸ್ವೀಕರಿಸಲು ನ್ಯೂಟ್ರಾನಿಕ್ಸ್ ನನ್ನ ಆರೋಗ್ಯ ಪರಿಸ್ಥಿತಿಗಳು ಮತ್ತು ಆಹಾರದ ಪ್ರೊಫೈಲ್ ಅನ್ನು ಪ್ರಕ್ರಿಯೆಗೊಳಿಸಲು ನಾನು ಸಮ್ಮತಿಸುತ್ತೇನೆ. (Pending native-speaker clinical review)",
    },
  });
});

consentRouter.post("/", (req: Request, res: Response) => {
  const parsed = consentPostSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid request body", details: parsed.error.issues });
  }

  const userId = req.user!.id;
  const { action } = parsed.data;

  userRepository.setConsent(userId, action === "grant", CURRENT_CONSENT_VERSION);
  const updated = userRepository.getConsent(userId);

  res.json({
    success: true,
    status: updated?.isValid ? "GRANTED" : "REVOKED",
    version: updated?.version,
  });
});
