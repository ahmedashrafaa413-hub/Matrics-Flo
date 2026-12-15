// Approval PIN check. The PIN itself is never stored: Vercel holds only
// SNAPCHAT_APPROVAL_PIN_HASH = "pbkdf2:<iterations>:<salt b64>:<hash b64>"
// (PBKDF2-SHA256, 32 bytes), made in the browser on /snap-approvals/pin.
import { pbkdf2Sync, timingSafeEqual } from "node:crypto";
import { parsePinHash } from "./snapchatWritePolicy.mjs";

export function verifyApprovalPin(pin, stored = process.env.SNAPCHAT_APPROVAL_PIN_HASH) {
  const parsed = parsePinHash(stored);
  if (!parsed) return false;
  if (typeof pin !== "string" || pin.length < 6 || pin.length > 64) return false;
  const expected = Buffer.from(parsed.hash, "base64");
  if (expected.length !== 32) return false;
  const actual = pbkdf2Sync(pin, Buffer.from(parsed.salt, "base64"), parsed.iterations, 32, "sha256");
  return timingSafeEqual(actual, expected);
}
