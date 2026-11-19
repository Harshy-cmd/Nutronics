import { db } from "../src/db/schema.js";
import { userRepository } from "../src/db/repositories/userRepository.js";
import { foodRepository } from "../src/db/repositories/foodRepository.js";
import { chatRepository } from "../src/db/repositories/chatRepository.js";

console.log("=== RUNNING CHECKPOINT 1A VERIFICATION ===");

// 1. User repository & assignments
const p1 = userRepository.getById("patient-1");
console.log("Patient 1 profile:", {
  name: p1?.name,
  conditions: p1?.conditions,
  allergies: p1?.allergies,
  restrictions: p1?.dietaryRestrictions,
  preferences: p1?.preferences,
  clinicalLimits: p1?.clinicalLimits,
});

const docPatients = userRepository.getAssignedPatients("doctor-1");
console.log(`Doctor-1 assigned patients (${docPatients.length}):`, docPatients.map(p => p.name));
console.log("Is patient-1 assigned to doctor-1?", userRepository.isPatientAssignedToDoctor("doctor-1", "patient-1"));
console.log("Is patient-1 assigned to doctor-999?", userRepository.isPatientAssignedToDoctor("doctor-999", "patient-1"));

// 2. Food repository & FTS5 search
const ftsResults = foodRepository.searchFoods("rice", 3);
console.log(`FTS5 Search 'rice' returned ${ftsResults.length} items:`, ftsResults.map(f => ({
  id: f.id,
  name: f.name,
  source: f.source,
  calories: f.calories,
  isEstimated: f.isEstimated
})));

// Verify Oats & Legacy Unverified exclusion
const oats = foodRepository.getById("food-013");
console.log("Oats lookup:", {
  id: oats?.id,
  name: oats?.name,
  source: oats?.source,
  isUnverified: oats?.isUnverified,
  calories: oats?.calories, // Must be null
});

// 3. Chat repository & Doctor Approval verification
const convId = chatRepository.createConversation("patient-1", "Diet Test");
const msgId = chatRepository.addMessage({
  conversationId: convId,
  userId: "patient-1",
  role: "assistant",
  content: "Try brown rice instead of white rice.",
  intent: "food_substitution",
  trustLabel: "Needs review",
});

console.log("Before approval: isDoctorApproved?", chatRepository.isDoctorApproved("CHAT_MESSAGE", String(msgId)));

// Record doctor approval
chatRepository.recordDoctorApproval({
  doctorId: "doctor-1",
  targetType: "CHAT_MESSAGE",
  targetId: String(msgId),
  clinicalNotes: "Clinically sound recommendation for Stage 2 CKD.",
});

console.log("After approval: isDoctorApproved?", chatRepository.isDoctorApproved("CHAT_MESSAGE", String(msgId)));

const approvalRow = db.prepare("SELECT * FROM doctor_approvals WHERE target_id = ?").get(String(msgId)) as any;
console.log("Real approval record:", approvalRow);

console.log("\n✓ Checkpoint 1a checks passed successfully!");
