import { db } from "../db/schema.js";

type AssignmentLookup = (doctorId: string, patientId: string) => Promise<boolean> | boolean;

const lookupAssignment: AssignmentLookup = (doctorId, patientId) => {
  const row = db.prepare(
    "SELECT 1 FROM doctor_patient_assignments WHERE doctor_id=? AND patient_id=?",
  ).get(doctorId, patientId);
  return Boolean(row);
};

export function isAssignedDoctor(doctorId: string, patientId: string, lookup: AssignmentLookup = lookupAssignment): Promise<boolean> {
  if (!doctorId || !patientId) return Promise.resolve(false);
  return Promise.resolve(lookup(doctorId, patientId));
}
