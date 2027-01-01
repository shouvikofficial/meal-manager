/* App version shown in More. To release a new version: bump
   APP_VERSION here, replace WHATS_NEW with that version's items
   (English keys + Bangla in lib/i18n.ts), and bump the service
   worker VERSION in public/sw.js. Existing users then see the
   What's new card once; new users never see it. */
export const APP_VERSION = "1.0";
export const WHATS_NEW: string[] = [
  "Pay more than the due — the extra stays as advance for next time.",
  "Write a comment when you pay, so the receiver knows how or when you paid.",
  "History now follows your language — Bangla or English, old entries too.",
];
export const WHATS_NEW_SEEN_KEY = "flat-manager-whats-new-seen";
/* Markers that this device already used the app before this version. */
export const EXISTING_USER_KEYS = [
  "flat-manager-tour-done-v1",
  "flat-manager-lang",
  "flat-manager-installed",
];
export type WhatsNewDecision = "show" | "hide" | "mark-seen";
export function whatsNewDecision(
  seenVersion: string | null, existingUser: boolean,
  version: string = APP_VERSION,
): WhatsNewDecision {
  if (seenVersion === version) return "hide";
  return existingUser ? "show" : "mark-seen";
}
