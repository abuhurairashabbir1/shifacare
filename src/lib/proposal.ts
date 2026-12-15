// Signed proposals. The AI can only PROPOSE a change; the patient's Confirm
// click sends {proposalId, token} and the backend verifies the HMAC before
// executing. A tampered, expired or replayed proposal is rejected.
import { createHmac, timingSafeEqual } from "node:crypto";

export const PROPOSAL_TTL_MS = 5 * 60 * 1000;

export type ProposalFields = {
  id: string;
  patientId: number;
  action: "BOOK" | "RESCHEDULE" | "CANCEL";
  appointmentId: number | null;
  doctorId: number;
  date: string;
  time: string;
  expiresAt: Date;
};

function payload(p: ProposalFields): string {
  return [p.id, p.patientId, p.action, p.appointmentId ?? "", p.doctorId, p.date, p.time, p.expiresAt.toISOString()].join("|");
}

export function signProposal(p: ProposalFields): string {
  return createHmac("sha256", process.env.PROPOSAL_SECRET!).update(payload(p)).digest("hex");
}

export function verifyProposal(p: ProposalFields, token: string): boolean {
  const expected = Buffer.from(signProposal(p), "hex");
  const given = Buffer.from(token, "hex");
  return expected.length === given.length && timingSafeEqual(expected, given);
}
