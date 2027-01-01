import assert from "node:assert";
import {
  seedState, applyAction as applyActionRaw, balances, whoWillPayWhom, calendarMonth,
  pruneHistory, memberForToken, accountForToken, publicView, AppError,
  applyOneTimeReset, RESET_EPOCH,
  buildBackupCsv as buildBackupCsvRaw, buildBackupJson as buildBackupJsonRaw,
  parseBackup,
  migrateToGroups, GROUPS_EPOCH, migrateAccounts, ACCOUNTS_EPOCH, membershipsOf,
  deliverDueReminder, deliverConfirmReminder, prepareRemind, memberTotalShareCents,
  money, roundTakaCents, splitShares, migrateWholeTaka, WHOLE_TAKA_EPOCH,
  dhakaDateKey, claimDailyReceipt, releaseDailyReceipt,
  receiptDailyLimitEnabled, AuthRateLimiter, checkPassword,
} from "../lib/core.ts";
import { APP_VERSION, WHATS_NEW, whatsNewDecision } from "../lib/version.ts";
import { historyInfo } from "../lib/history.ts";
import { smartItemSuggestions } from "../lib/suggestions.ts";
import { translate, translateServerMessage, toBanglaDigits, toEnglishDigits, localizeDigits } from "../lib/i18n.ts";
import {
  parseVoicePurchase, otherVoiceLang, voiceRecognizerLang,
  shouldRetryVoice, mergeVoiceParse,
  parseVoiceCommand, shouldRetryVoiceCommand, mergeVoiceCommand,
} from "../lib/voice-parse.ts";
import { parseReceiptText, cleanOcrRescue } from "../lib/receipt-parse.ts";
import {
  cleanTranscribeLang, audioFileProblem, buildGroqForm,
  transcribeWithGroq, TranscribeRateLimiter, GROQ_WHISPER_MODEL,
  MAX_AUDIO_BYTES,
} from "../lib/transcribe-server.ts";
import {
  imageFileProblem, imageMime, buildGroqVisionBody, parseVisionContent,
  groqVisionErrorCode,
  readReceiptWithGroq, GROQ_VISION_MODEL, MAX_IMAGE_BYTES,
  buildGeminiVisionBody, geminiVisionErrorCode, readReceiptWithGemini,
  readReceiptVision, GEMINI_VISION_MODEL,
} from "../lib/receipt-vision-server.ts";
import {
  VISION_MAX_PX, VISION_MAX_BYTES, VISION_TARGET_BYTES,
  VISION_QUALITY_LADDER, HEIC_CONVERT_QUALITY,
  exifOrientation, orientedSize,
  fitSize, keepOriginalPhoto, isHeicPhoto, visionOutcome, mergeVerifiedPrices,
  heicCodedSize, heicExifOrientation, heicIrotOrientation,
  heicEffectiveOrientation,
  mergeOcrPrices, ocrPriceCheck, priceCropBox,
  inkThreshold, writingBand, scanCropBox, scanLevelsLut,
  unsharpGray, mergeVisionItems, combineVisionData, visionRetryNeeded,
  visionReadingsAgree,
  dedupeGarbledDuplicates, assessPhotoQuality,
  receiptItemsGarbled, closerPhotoWarning,
} from "../lib/receipt-photo.ts";

const SETUP = { adminEmail: "main-admin@example.com" };
/* Existing checks run as a manager with Manager mode ON (the app
   sends managerMode from the More toggle). The Manager mode block
   below uses the raw functions to prove OFF blocks manager powers
   while own normal actions still work. */
/* Delete actions need the actor's login password again (server
   enforced). Most test accounts use "secret1", so the wrapper
   supplies it for deletes unless a test passes its own password
   (e.g. "" or a wrong one to prove the gate). */
const DELETE_ACTIONS = ["deleteExpense", "deletePayment", "removeMember", "leaveFlat"];
const applyAction = (state, actorId, action, args = {}, opts) =>
  applyActionRaw(state, actorId, action,
    { managerMode: true,
      ...(DELETE_ACTIONS.includes(action) && args.password === undefined
        ? { password: "secret1" } : {}),
      ...args }, opts);
const buildBackupCsv = (state, actorId, opts = { managerMode: true }) =>
  buildBackupCsvRaw(state, actorId, opts);
const buildBackupJson = (state, actorId, opts = { managerMode: true }) =>
  buildBackupJsonRaw(state, actorId, opts);
let passed = 0;
const ok = (name) => { passed++; console.log("✓", name); };
const throws = (fn, part) => {
  try { fn(); } catch (e) {
    assert(e instanceof AppError && e.message.includes(part), `expected "${part}", got "${e.message}"`);
    return;
  }
  assert.fail(`expected error containing "${part}"`);
};

// Privacy: logged-out visitors see no member names or flat data
{
  const p = seedState();
  const out = publicView(p, null);
  assert.equal(out.me, null);
  assert(!("members" in out) && !("expenses" in out) && !("dues" in out));
  for (const n of ["Shouvik", "Shihan", "Siam", "Kamal"])
    assert(!JSON.stringify(out).includes(n), `logged-out view leaks ${n}`);
  // Wrong invite code reveals nothing
  throws(() => applyAction(p, null, "checkInviteCode", { code: "WRONG" }, SETUP), "invite code");
  // Correct code shows only names still needing an account, never the main manager
  const res = applyAction(p, null, "checkInviteCode", { code: p.groups[0].inviteCode }, SETUP);
  assert.deepEqual(res.joinOptions.map((o) => o.name), ["Shihan", "Siam", "Kamal"]);
  // Main manager claim by email only, without exposing his name/id publicly
  throws(() => applyAction(p, null, "createAccount",
    { mainManager: true, email: "other@example.com", password: "secret1" }, SETUP), "main manager email");
  const mm = applyAction(p, null, "createAccount",
    { mainManager: true, email: "main-admin@example.com", password: "secret1" }, SETUP);
  assert.equal(memberForToken(p, mm.sessionToken)?.isMainAdmin, true);
  // Flatmate claim still works after the code
  const opt = res.joinOptions[0];
  applyAction(p, null, "createAccount",
    { memberId: opt.id, email: "f@example.com", password: "secret1", code: p.groups[0].inviteCode }, SETUP);
  const res2 = applyAction(p, null, "checkInviteCode", { code: p.groups[0].inviteCode }, SETUP);
  assert(!res2.joinOptions.some((o) => o.id === opt.id), "claimed name no longer listed");
  ok("privacy: no names logged out; names only after correct invite code; manager by email");
}

// One-time invite code: check does not burn it; one join burns it; new code auto-made
{
  const q = seedState();
  const code1 = q.groups[0].inviteCode;
  applyAction(q, null, "checkInviteCode", { code: code1 }, SETUP);
  applyAction(q, null, "checkInviteCode", { code: code1 }, SETUP);
  assert.equal(q.groups[0].inviteCode, code1, "checking the code must not burn it");
  const first = q.groups[0].members[1];
  applyAction(q, null, "createAccount",
    { memberId: first.id, email: "one@example.com", password: "secret1", code: code1 }, SETUP);
  assert.notEqual(q.groups[0].inviteCode, code1, "new code made automatically after one join");
  // Old code fails at both check and claim steps
  throws(() => applyAction(q, null, "checkInviteCode", { code: code1 }, SETUP), "not working");
  throws(() => applyAction(q, null, "createAccount",
    { memberId: q.groups[0].members[2].id, email: "two@example.com", password: "secret1", code: code1 }, SETUP), "not working");
  // New code works for the next flatmate, then burns too
  const code2 = q.groups[0].inviteCode;
  applyAction(q, null, "checkInviteCode", { code: code2 }, SETUP);
  applyAction(q, null, "createAccount",
    { memberId: q.groups[0].members[2].id, email: "two@example.com", password: "secret1", code: code2 }, SETUP);
  assert.notEqual(q.groups[0].inviteCode, code2);
  throws(() => applyAction(q, null, "checkInviteCode", { code: code2 }, SETUP), "not working");
  ok("one-time invite code: check keeps it, one join burns it, new code auto-made");
}

const s = seedState();
const [shouvik, shihan, siam, kamal] = s.groups[0].members;
assert.equal(shouvik.isAdmin, true);

// Main admin account needs the manager email (no code); others need invite code
throws(() => applyAction(s, null, "createAccount",
  { memberId: shouvik.id, email: "someone-else@example.com", password: "secret1" }, SETUP), "main manager email");
const admin = applyAction(s, null, "createAccount",
  { memberId: shouvik.id, email: "Main-Admin@example.com", password: "secret1" }, SETUP);
assert(memberForToken(s, admin.sessionToken)?.id === shouvik.id);
throws(() => applyAction(s, null, "createAccount",
  { memberId: shihan.id, email: "s@example.com", password: "secret1", code: "NOPE" }, SETUP), "invite code");
applyAction(s, null, "createAccount",
  { memberId: shihan.id, email: "shihan@example.com", password: "secret1", code: s.groups[0].inviteCode }, SETUP);
applyAction(s, null, "createAccount",
  { memberId: siam.id, email: "siam@example.com", password: "secret1", code: s.groups[0].inviteCode }, SETUP);
ok("accounts: manager email (no code) + invite code, hashed password login session");

// Equal split: Shihan buys Rice ৳900 for 4 -> each ৳225
applyAction(s, shihan.id, "addExpense", { product: "Rice", price: 900, date: "2026-12-29" }, SETUP);
let bal = balances(s.groups[0]);
assert.equal(bal.get(shihan.id), 67500);
assert.equal(bal.get(shouvik.id), -22500);
let dues = whoWillPayWhom(s.groups[0]);
assert.equal(dues.length, 3);
assert(dues.every((d) => d.toId === shihan.id && d.amountCents === 22500));
ok("equal split + who will pay whom");

// Normal member cannot choose another payer (forced to self)
applyAction(s, siam.id, "addExpense", { product: "Oil", price: 400, date: "2026-12-29", payerId: kamal.id }, SETUP);
assert.equal(s.groups[0].expenses[0].payerId, siam.id);
ok("normal member purchase is always paid by you");

// Own-entry rule
const rice = s.groups[0].expenses.find((e) => e.product === "Rice");
throws(() => applyAction(s, siam.id, "editExpense", { id: rice.id, product: "Rice", price: 1, date: "2026-12-29" }, SETUP), "only your own");
throws(() => applyAction(s, siam.id, "deleteExpense", { id: rice.id }, SETUP), "only your own");
// Admin can edit anyone, history shows old -> new
applyAction(s, shouvik.id, "editExpense", { id: rice.id, product: "Rice", price: 990, date: "2026-12-29", payerId: shihan.id }, SETUP);
assert(s.groups[0].history.some((h) => h.text.includes("Price: ৳900 → ৳990")));
ok("own-entry rule + admin edit with old → new in history");

// Partial payment + receiver confirmation
// Whole taka: Rice 990/4 = 248+248+247+247; Oil 400/4 = 100 each.
// Shouvik: -348, Shihan: 990-248-100=642, Siam: 400-100-247=53, Kamal: -347
bal = balances(s.groups[0]);
assert.equal(bal.get(shouvik.id), -34800);
assert.equal(bal.get(shihan.id), 64200);
throws(() => applyAction(s, shouvik.id, "recordPayment", { toId: kamal.id, amount: 10 }, SETUP), "no due");
applyAction(s, shouvik.id, "recordPayment", { toId: shihan.id, amount: 100, note: "bKash TrxID TEST1" }, SETUP);
const pay = s.groups[0].payments[0];
assert.equal(pay.status, "waiting");
assert.equal(balances(s.groups[0]).get(shouvik.id), -34800, "waiting payment must not clear due");
throws(() => applyAction(s, shouvik.id, "decidePayment", { id: pay.id, confirm: true }, SETUP), "own payment");
throws(() => applyAction(s, siam.id, "decidePayment", { id: pay.id, confirm: true }, SETUP), "Only the person");
applyAction(s, shihan.id, "decidePayment", { id: pay.id, confirm: true }, SETUP);
assert.equal(balances(s.groups[0]).get(shouvik.id), -24800, "partial payment leaves remaining due");
ok("partial payment waits, receiver confirms, remaining due stays");

// Confirmed payment is locked: cannot claim again, cannot delete by flatmate, cannot re-decide
throws(() => applyAction(s, shihan.id, "deletePayment", { id: pay.id }, SETUP), "cannot be deleted by flatmates");
throws(() => applyAction(s, shihan.id, "decidePayment", { id: pay.id, confirm: true }, SETUP), "already finished");
ok("confirmed payment locked for flatmates");

// Reject path: due stays
applyAction(s, kamal.id, "recordPayment", { toId: shihan.id, amount: 50 }, SETUP);
const pay2 = s.groups[0].payments[0];
applyAction(s, shihan.id, "decidePayment", { id: pay2.id, confirm: false }, SETUP);
assert.equal(balances(s.groups[0]).get(kamal.id), -34700);
ok("rejected payment keeps the due");

// Calendar totals for Dec 2026: Rice 990 + Oil 400 on 29th
const cal = calendarMonth(s.groups[0], 2026, 11);
assert.equal(cal.monthTotalCents, 139000);
assert.equal(cal.days[29].totalCents, 139000);
assert.equal(cal.days[29].expenses.length, 2);
ok("monthly calendar day + month totals");

// New flatmate joins with invite code; split adapts, old purchases keep old split
applyAction(s, null, "createAccount", { name: "Rahim", email: "r@example.com", password: "secret1", code: s.groups[0].inviteCode }, SETUP);
const rahim = s.groups[0].members.find((m) => m.name === "Rahim");
applyAction(s, rahim.id, "addExpense", { product: "Egg", price: 500, date: "2026-12-30" }, SETUP);
assert.equal(s.groups[0].expenses[0].shares.length, 5);
assert.equal(rice.shares.length, 4);
ok("new flatmate joins; split adapts; old split kept");

// Remove flatmate: ALL his information/calculations are deleted, rest re-split
throws(() => applyAction(s, shihan.id, "removeMember", { id: kamal.id }, SETUP), "Only a manager");
applyAction(s, null, "createAccount", { memberId: kamal.id, email: "k@example.com", password: "secret1", code: s.groups[0].inviteCode }, SETUP);
applyAction(s, shouvik.id, "removeMember", { id: kamal.id }, SETUP);
assert(!s.groups[0].members.some((m) => m.id === kamal.id), "member record deleted");
assert(!JSON.stringify(s.groups[0]).includes("Kamal"), "name absent from this flat/history");
assert(s.accounts.some((a) => a.email === "k@example.com"), "his account is NOT deleted");
assert(!s.groups[0].payments.some((p) => p.fromId === kamal.id || p.toId === kamal.id), "payments involving him deleted");
assert(!s.groups[0].expenses.some((e) => e.payerId === kamal.id || e.shares.some((x) => x.memberId === kamal.id)), "purchases/shares deleted");
const riceAfter = s.groups[0].expenses.find((e) => e.product === "Rice");
assert.equal(riceAfter.shares.length, 3);
assert.equal(riceAfter.shares.reduce((a, x) => a + x.shareCents, 0), 99000, "remaining purchase re-split");
// Rice 990/3, Oil 400/3, Egg 500/4 (Rahim not in Rice/Oil), Shouvik paid Shihan 100
bal = balances(s.groups[0]);
assert.equal(bal.get(shouvik.id), -48900);
assert.equal(bal.get(shihan.id), 30200);
assert.equal(bal.get(siam.id), -18800);
assert.equal(bal.get(rahim.id), 37500);
const kamalLogin = applyAction(s, null, "login", { email: "k@example.com", password: "secret1" }, SETUP);
assert.equal(accountForToken(s, kamalLogin.sessionToken)?.email, "k@example.com",
  "removed flatmate login still works, lands on create/join");
// Rejoining starts fresh as a new flatmate
applyAction(s, null, "createAccount", { name: "Kamal", email: "k@example.com", password: "secret1", code: s.groups[0].inviteCode }, SETUP);
const kamalNew = s.groups[0].members.find((m) => m.name === "Kamal");
assert(kamalNew && kamalNew.id !== kamal.id);
assert.equal(balances(s.groups[0]).get(kamalNew.id), 0);
applyAction(s, shihan.id, "addExpense", { product: "Milk", price: 300, date: "2026-12-30" }, SETUP);
assert(!s.groups[0].expenses[0].shares.some((x) => x.memberId === kamal.id));
ok("remove flatmate deletes all his info/calculations; rest re-split; rejoin fresh");

// No-history member fully deleted
applyAction(s, null, "createAccount", { name: "Temp", email: "t@example.com", password: "secret1", code: s.groups[0].inviteCode }, SETUP);
const temp = s.groups[0].members.find((m) => m.name === "Temp");
applyAction(s, shouvik.id, "removeMember", { id: temp.id }, SETUP);
assert(!s.groups[0].members.some((m) => m.id === temp.id));
ok("no-history flatmate also fully deleted");

// Admin roles: main admin Shouvik can make another admin; full access; demote; main admin protected
assert.equal(shouvik.isMainAdmin, true);
throws(() => applyAction(s, siam.id, "setAdminRole", { id: rahim.id, makeAdmin: true, password: "secret1" }, SETUP), "Only a manager");
// Making a manager needs the acting manager's own login password
throws(() => applyAction(s, shouvik.id, "setAdminRole", { id: shihan.id, makeAdmin: true }, SETUP), "Wrong password");
assert.equal(shihan.isAdmin, false);
throws(() => applyAction(s, shouvik.id, "setAdminRole", { id: shihan.id, makeAdmin: true, password: "wrong-pass" }, SETUP), "Wrong password");
assert.equal(shihan.isAdmin, false);
applyAction(s, shouvik.id, "setAdminRole", { id: shihan.id, makeAdmin: true, password: "secret1" }, SETUP);
assert.equal(shihan.isAdmin, true);
assert(s.groups[0].history.some((h) => h.text.includes("Shouvik made Shihan a manager.")));
// Promoted admin can do admin actions: edit someone else's entry + see/make invite code
const oil = s.groups[0].expenses.find((e) => e.product === "Oil");
applyAction(s, shihan.id, "editExpense", { id: oil.id, product: "Oil", price: 420, date: "2026-12-29", payerId: siam.id }, SETUP);
applyAction(s, shihan.id, "newInviteCode", {}, SETUP);
ok("admin makes another admin only with his own password; new admin has full admin access");
// Main admin cannot be demoted or removed, even by another admin
throws(() => applyAction(s, shihan.id, "setAdminRole", { id: shouvik.id, makeAdmin: false }, SETUP), "main manager");
throws(() => applyAction(s, shihan.id, "removeMember", { id: shouvik.id }, SETUP), "main manager");
throws(() => applyAction(s, shouvik.id, "setAdminRole", { id: shouvik.id, makeAdmin: false }, SETUP), "main manager");
// Admin demotes another admin back to normal member
applyAction(s, shouvik.id, "setAdminRole", { id: shihan.id, makeAdmin: false }, SETUP);
assert.equal(shihan.isAdmin, false);
assert(s.groups[0].history.some((h) => h.text.includes("Shouvik removed Shihan's manager role.")));
throws(() => applyAction(s, shihan.id, "newInviteCode", {}, SETUP), "Only a manager");
ok("admin removes another admin role; main admin Shouvik is protected");

// Logging in with the main admin email is the main admin
const relogin = applyAction(s, null, "login", { email: "main-admin@example.com", password: "secret1" }, SETUP);
assert.equal(memberForToken(s, relogin.sessionToken)?.isMainAdmin, true);
ok("login with manager email = manager");

// History pruning: older than 2 months removed, purchases/dues stay
s.groups[0].history.push({ id: "old", text: "Very old thing", actorId: null, createdAt: "2026-09-01T00:00:00Z" });
s.groups[0].history.push({ id: "recent", text: "Recent thing", actorId: null, createdAt: "2026-12-01T00:00:00Z" });
const totalBefore = s.groups[0].expenses.reduce((a, e) => a + e.priceCents, 0);
pruneHistory(s, new Date("2026-12-29T00:00:00Z"));
assert(!s.groups[0].history.some((h) => h.id === "old"));
assert(s.groups[0].history.some((h) => h.id === "recent"));
assert.equal(s.groups[0].expenses.reduce((a, e) => a + e.priceCents, 0), totalBefore);
ok("history older than 2 months removed; money data stays");

// Multiple waiting payment requests, one amount at a time:
// Shihan pays Shouvik, Shouvik buys more before confirming, Shihan pays again.
{
  const t = seedState();
  const [tShouvik, tShihan] = t.groups[0].members;
  applyAction(t, null, "createAccount",
    { memberId: tShouvik.id, email: "main-admin@example.com", password: "secret1" }, SETUP);
  applyAction(t, null, "createAccount",
    { memberId: tShihan.id, email: "shihan2@example.com", password: "secret1", code: t.groups[0].inviteCode }, SETUP);
  // Shouvik buys ৳772 for 4 -> each ৳193, so Shihan's due to Shouvik is ৳193
  applyAction(t, tShouvik.id, "addExpense", { product: "Chicken", price: 772, date: "2026-12-29" }, SETUP);
  let line = whoWillPayWhom(t.groups[0]).find((d) => d.fromId === tShihan.id && d.toId === tShouvik.id);
  assert.equal(line.amountCents, 19300);
  assert.equal(line.waitingCents, 0);
  assert.equal(line.payableCents, 19300);
  // First request: full ৳193, now waiting for Shouvik to confirm
  applyAction(t, tShihan.id, "recordPayment", { toId: tShouvik.id, amount: 193, note: "bKash 1" }, SETUP);
  const first = t.groups[0].payments[0];
  assert.equal(first.status, "waiting");
  line = whoWillPayWhom(t.groups[0]).find((d) => d.fromId === tShihan.id && d.toId === tShouvik.id);
  assert.equal(line.amountCents, 19300, "waiting does not clear the due");
  assert.equal(line.waitingCents, 19300);
  assert.equal(line.payableCents, 0);
  // Nothing more can be paid until the due grows
  throws(() => applyAction(t, tShihan.id, "recordPayment", { toId: tShouvik.id, amount: 1 }, SETUP),
    "All your due is waiting for Shouvik to confirm.");
  // Before Shouvik confirms, he buys ৳240 more -> each ৳60, due grows to ৳253
  applyAction(t, tShouvik.id, "addExpense", { product: "Rice", price: 240, date: "2026-12-29" }, SETUP);
  line = whoWillPayWhom(t.groups[0]).find((d) => d.fromId === tShihan.id && d.toId === tShouvik.id);
  assert.equal(line.amountCents, 25300);
  assert.equal(line.waitingCents, 19300);
  assert.equal(line.payableCents, 6000, "payable now = due 253 − waiting 193");
  // (Paying more than payable now is allowed as advance — covered
  // in the overpayment block below; here he pays exactly the ৳60.)
  // Second separate request for the new ৳60 is allowed while the first waits
  applyAction(t, tShihan.id, "recordPayment", { toId: tShouvik.id, amount: 60, note: "bKash 2" }, SETUP);
  const second = t.groups[0].payments[0];
  assert.notEqual(second.id, first.id);
  assert.equal(t.groups[0].payments.filter((p) => p.status === "waiting").length, 2);
  line = whoWillPayWhom(t.groups[0]).find((d) => d.fromId === tShihan.id && d.toId === tShouvik.id);
  assert.equal(line.waitingCents, 25300);
  assert.equal(line.payableCents, 0);
  throws(() => applyAction(t, tShihan.id, "recordPayment", { toId: tShouvik.id, amount: 1 }, SETUP),
    "All your due is waiting");
  // Receiver confirms the first, rejects the second: each decided separately
  applyAction(t, tShouvik.id, "decidePayment", { id: first.id, confirm: true }, SETUP);
  assert.equal(balances(t.groups[0]).get(tShihan.id), -6000, "only the confirmed 193 cleared");
  line = whoWillPayWhom(t.groups[0]).find((d) => d.fromId === tShihan.id && d.toId === tShouvik.id);
  assert.equal(line.amountCents, 6000);
  assert.equal(line.waitingCents, 6000, "second request still waiting on its own");
  assert.equal(line.payableCents, 0);
  // Confirmed payment stays locked: no re-decide, no flatmate delete, no re-claim
  throws(() => applyAction(t, tShouvik.id, "decidePayment", { id: first.id, confirm: true }, SETUP), "already finished");
  throws(() => applyAction(t, tShihan.id, "deletePayment", { id: first.id }, SETUP), "cannot be deleted by flatmates");
  applyAction(t, tShouvik.id, "decidePayment", { id: second.id, confirm: false }, SETUP);
  assert.equal(balances(t.groups[0]).get(tShihan.id), -6000, "rejected request keeps the 60 due");
  line = whoWillPayWhom(t.groups[0]).find((d) => d.fromId === tShihan.id && d.toId === tShouvik.id);
  assert.equal(line.amountCents, 6000);
  assert.equal(line.waitingCents, 0);
  assert.equal(line.payableCents, 6000, "after rejection he can pay the 60 again");
  // Pay it again and confirm: fully settled
  applyAction(t, tShihan.id, "recordPayment", { toId: tShouvik.id, amount: 60 }, SETUP);
  applyAction(t, tShouvik.id, "decidePayment", { id: t.groups[0].payments[0].id, confirm: true }, SETUP);
  assert.equal(balances(t.groups[0]).get(tShihan.id), 0);
  assert(!whoWillPayWhom(t.groups[0]).some((d) => d.fromId === tShihan.id && d.toId === tShouvik.id));
  // The browser view carries the same waiting/payable numbers
  const view = publicView(t, tShihan);
  assert(view.dues.every((d) => typeof d.waitingCents === "number" && typeof d.payableCents === "number"));
  ok("multiple waiting payments: due grows, second request allowed, confirm/reject separately");

// Overpayment / advance: due ৳350, paid ৳500. Extra ৳150 stays as
// advance after the receiver confirms (reverse due), future
// purchases cancel against it, waiting cannot be double-recorded.
{
  const a = seedState();
  const [aShouvik, aShihan, aSiam, aKamal] = a.groups[0].members;
  applyAction(a, null, "createAccount",
    { memberId: aShouvik.id, email: "main-admin@example.com", password: "secret1" }, SETUP);
  const flat = a.groups[0];
  const pair = (from, to) => whoWillPayWhom(flat)
    .find((d) => d.fromId === from.id && d.toId === to.id);
  // Siam paid ৳350 for Shouvik alone -> Shouvik will pay Siam ৳350
  applyAction(a, aShouvik.id, "addExpense",
    { product: "For Shouvik", price: 350, date: "2027-01-01",
      payerId: aSiam.id, participantIds: [aShouvik.id] }, SETUP);
  assert.equal(pair(aShouvik, aSiam).amountCents, 35000);
  // He pays ৳500 (more than the due): accepted, waits for Siam
  const res = applyAction(a, aShouvik.id, "recordPayment",
    { toId: aSiam.id, amount: 500 }, SETUP);
  assert(res.message.includes("৳150 extra will stay as advance"), res.message);
  const over = flat.payments[0];
  assert.equal(over.status, "waiting");
  assert(flat.history[0].text.includes("৳150 is extra advance after confirmation."));
  // Waiting changes nothing yet, and the same money cannot be
  // recorded again while it waits (no double count)
  let line = pair(aShouvik, aSiam);
  assert.deepEqual([line.amountCents, line.waitingCents, line.payableCents],
    [35000, 50000, 0]);
  assert.equal(balances(flat).get(aShouvik.id), -35000);
  throws(() => applyAction(a, aShouvik.id, "recordPayment",
    { toId: aSiam.id, amount: 1 }, SETUP), "extra advance are waiting");
  assert.equal(flat.payments.length, 1, "no second waiting claim was recorded");
  // Siam confirms: line flips — Siam will pay Shouvik the ৳150 advance
  applyAction(a, aSiam.id, "decidePayment", { id: over.id, confirm: true }, SETUP);
  assert(!pair(aShouvik, aSiam));
  line = pair(aSiam, aShouvik);
  assert.deepEqual([line.amountCents, line.waitingCents, line.payableCents],
    [15000, 0, 15000]);
  assert.equal(balances(flat).get(aShouvik.id), 15000);
  assert.equal(balances(flat).get(aSiam.id), -15000);
  // Future purchase nets against the advance: Siam buys ৳400 split
  // Shouvik+Siam, Shouvik's ৳200 share minus ৳150 advance = ৳50 due
  applyAction(a, aShouvik.id, "addExpense",
    { product: "Rice", price: 400, date: "2027-01-02",
      payerId: aSiam.id, participantIds: [aShouvik.id, aSiam.id] }, SETUP);
  assert(!pair(aSiam, aShouvik));
  assert.equal(pair(aShouvik, aSiam).amountCents, 5000,
    "advance cancels first: 200 share − 150 advance = 50 due");

  // Partial waiting + overpay in a second request: Kamal owes
  // Shihan ৳350, pays ৳200 waiting, then ৳300 more (total ৳500)
  applyAction(a, aShouvik.id, "addExpense",
    { product: "For Kamal", price: 350, date: "2027-01-02",
      payerId: aShihan.id, participantIds: [aKamal.id] }, SETUP);
  applyAction(a, aKamal.id, "recordPayment", { toId: aShihan.id, amount: 200 }, SETUP);
  const part1 = flat.payments[0];
  const res2 = applyAction(a, aKamal.id, "recordPayment",
    { toId: aShihan.id, amount: 300 }, SETUP);
  assert(res2.message.includes("৳150 extra will stay as advance"), res2.message);
  const part2 = flat.payments[0];
  line = pair(aKamal, aShihan);
  assert.deepEqual([line.amountCents, line.waitingCents, line.payableCents],
    [35000, 50000, 0], "two waiting requests together pass the due by the advance");
  throws(() => applyAction(a, aKamal.id, "recordPayment",
    { toId: aShihan.id, amount: 50 }, SETUP), "extra advance are waiting");
  // Confirming only the first leaves ৳150 due, ৳300 still waiting
  applyAction(a, aShihan.id, "decidePayment", { id: part1.id, confirm: true }, SETUP);
  line = pair(aKamal, aShihan);
  assert.deepEqual([line.amountCents, line.waitingCents, line.payableCents],
    [15000, 30000, 0]);
  // Confirming the second flips the extra ৳150 to advance
  applyAction(a, aShihan.id, "decidePayment", { id: part2.id, confirm: true }, SETUP);
  assert.equal(pair(aShihan, aKamal).amountCents, 15000);

  // Rejected overpayment: due stays whole, he can pay again.
  // Shouvik still will pay Siam ৳50 (above); he pays ৳80 over it.
  assert.equal(pair(aShouvik, aSiam).amountCents, 5000);
  applyAction(a, aShouvik.id, "recordPayment", { toId: aSiam.id, amount: 80 }, SETUP);
  const rej = flat.payments[0];
  applyAction(a, aSiam.id, "decidePayment", { id: rej.id, confirm: false }, SETUP);
  line = pair(aShouvik, aSiam);
  assert.deepEqual([line.amountCents, line.waitingCents, line.payableCents],
    [5000, 0, 5000], "rejected overpayment keeps the due, payable again");
  ok("overpayment advance: 350 due paid 500, waiting locked, confirm flips 150, future purchase nets, partial+over, reject restores");
}
}

// One-time fresh-start reset: clear records once, keep members/accounts/invite
{
  const r = seedState();
  const [rShouvik, rShihan] = r.groups[0].members;
  const adminRes = applyAction(r, null, "createAccount",
    { memberId: rShouvik.id, email: "main-admin@example.com", password: "secret1" }, SETUP);
  applyAction(r, null, "createAccount",
    { memberId: rShihan.id, email: "shihan3@example.com", password: "secret1", code: r.groups[0].inviteCode }, SETUP);
  // Records of every kind: purchase, waiting payment, confirmed payment, history
  applyAction(r, rShouvik.id, "addExpense", { product: "Rice", price: 800, date: "2026-12-29" }, SETUP);
  applyAction(r, rShihan.id, "recordPayment", { toId: rShouvik.id, amount: 100 }, SETUP);
  applyAction(r, rShouvik.id, "decidePayment", { id: r.groups[0].payments[0].id, confirm: true }, SETUP);
  applyAction(r, rShihan.id, "recordPayment", { toId: rShouvik.id, amount: 50 }, SETUP);
  assert(r.groups[0].expenses.length && r.groups[0].payments.some((p) => p.status === "confirmed")
    && r.groups[0].payments.some((p) => p.status === "waiting") && r.groups[0].history.length);
  assert([...balances(r.groups[0]).values()].some((v) => v !== 0));

  // Simulate old saved data from before the reset existed, then a state
  // load (JSON round-trip = what the database stores and returns).
  delete r.resetEpoch;
  const membersBefore = JSON.parse(JSON.stringify(r.groups[0].members));
  const sessionsBefore = JSON.parse(JSON.stringify(r.sessions));
  const inviteBefore = r.groups[0].inviteCode;
  const loaded = JSON.parse(JSON.stringify(r));
  assert.equal(applyOneTimeReset(loaded), true, "first load runs the reset");
  assert.deepEqual(loaded.groups[0].expenses, []);
  assert.deepEqual(loaded.groups[0].payments, []);
  assert.deepEqual(loaded.groups[0].history, []);
  assert.equal(loaded.resetEpoch, RESET_EPOCH);
  assert([...balances(loaded.groups[0]).values()].every((v) => v === 0), "all dues/balances zero");
  assert.deepEqual(whoWillPayWhom(loaded.groups[0]), []);
  // Members, accounts, roles, sessions and invite code are untouched
  assert.deepEqual(loaded.groups[0].members, membersBefore);
  assert.deepEqual(loaded.sessions, sessionsBefore);
  assert.equal(loaded.groups[0].inviteCode, inviteBefore);
  assert.equal(memberForToken(loaded, adminRes.sessionToken)?.id, rShouvik.id,
    "existing login session still works after reset");
  const view = publicView(loaded, loaded.groups[0].members[0]);
  assert.equal(view.myTotalSpentCents, 0);
  assert.equal(view.flatTotalSpentCents, 0);
  assert(view.members.every((m) => m.balanceCents === 0));

  // New records after the reset survive the next load (reset runs once only)
  applyAction(loaded, rShouvik.id, "addExpense", { product: "Egg", price: 400, date: "2026-12-30" }, SETUP);
  const reloaded = JSON.parse(JSON.stringify(loaded));
  assert.equal(applyOneTimeReset(reloaded), false, "second load must not reset again");
  assert.equal(reloaded.groups[0].expenses.length, 1);
  assert.equal(reloaded.groups[0].expenses[0].product, "Egg");
  assert(reloaded.groups[0].history.length > 0, "new history kept");
  assert([...balances(reloaded.groups[0]).values()].some((v) => v !== 0), "new dues kept");

  // A mismatched (older) epoch also resets; fresh seed data is already marked
  const stale = JSON.parse(JSON.stringify(reloaded));
  stale.resetEpoch = "some-older-epoch";
  assert.equal(applyOneTimeReset(stale), true);
  assert.deepEqual(stale.groups[0].expenses, []);
  assert.equal(applyOneTimeReset(seedState()), false, "fresh seed needs no reset");
  ok("one-time reset clears purchases/payments/history once; members/accounts/sessions/invite kept; new records survive");
}

// Backup download: manager-only CSV with records, never any secrets
{
  const b = seedState();
  const [bShouvik, bShihan, bSiam] = b.groups[0].members;
  applyAction(b, null, "createAccount",
    { memberId: bShouvik.id, email: "main-admin@example.com", password: "secret1" }, SETUP);
  applyAction(b, null, "createAccount",
    { memberId: bShihan.id, email: "shihan-backup@example.com", password: "secret1", code: b.groups[0].inviteCode }, SETUP);
  applyAction(b, bShouvik.id, "addExpense", { product: "Rice, basmati", price: 800, date: "2026-12-29" }, SETUP);
  applyAction(b, bShihan.id, "recordPayment", { toId: bShouvik.id, amount: 100, note: "bKash TrxID BK123" }, SETUP);
  applyAction(b, bShouvik.id, "decidePayment", { id: b.groups[0].payments[0].id, confirm: true }, SETUP);
  applyAction(b, bSiam.id, "recordPayment", { toId: bShouvik.id, amount: 50 }, SETUP);

  // Logged-out and normal member are refused on the server
  throws(() => buildBackupCsv(b, null), "log in");
  throws(() => buildBackupCsv(b, bShihan.id), "Only a manager");
  throws(() => buildBackupCsv(b, "no-such-id"), "log in");

  const csv = buildBackupCsv(b, bShouvik.id);
  assert(csv.startsWith("\uFEFF"), "UTF-8 BOM for Excel");
  // Sections and records present
  for (const part of ["Flat Manager backup", "Members", "Purchases", "Payments", "History",
    "Name,Role,Paid (৳),Share (৳),Balance",
    "Shouvik,Main manager,800,200,Will get back ৳500",
    "Shihan,Member,0,200,Has due ৳100",
    "Date,Item,Price (৳),Paid by,Split between",
    '2026-12-29,"Rice, basmati",800,Shouvik,Shouvik; Shihan; Siam; Kamal',
    "Date,From,To,Amount (৳),Method,Status,Comment",
    "Shihan,Shouvik,100,Cash,Confirmed,bKash TrxID BK123",
    "Siam,Shouvik,50,Cash,Waiting for confirmation,",
    "Date,Who,What",
    "Shouvik added Rice, basmati ৳800",
  ]) assert(csv.includes(part), `backup missing: ${part}`);
  // No secrets ever: passwords/hashes, sessions, invite code, emails
  for (const secret of [b.groups[0].inviteCode, "main-admin@example.com", "shihan-backup@example.com",
    "secret1", bShouvik.passwordHash, bShihan.passwordHash,
    ...b.sessions.map((x) => x.tokenHash)])
    assert(secret && !csv.includes(secret), `backup leaks a secret: ${secret}`);
  assert(!csv.includes("@example.com"), "backup leaks an email");
  // A promoted manager can also download; after demotion he cannot
  applyAction(b, bShouvik.id, "setAdminRole", { id: bShihan.id, makeAdmin: true, password: "secret1" }, SETUP);
  assert(buildBackupCsv(b, bShihan.id).includes("Purchases"));
  applyAction(b, bShouvik.id, "setAdminRole", { id: bShihan.id, makeAdmin: false }, SETUP);
  throws(() => buildBackupCsv(b, bShihan.id), "Only a manager");
  ok("backup CSV: manager gets members/purchases/payments/history, no secrets; member + logged-out refused");
}

// Split with some people: 2-of-4, default all, invalid/empty, edit, removal
{
  const p = seedState();
  const [pShouvik, pShihan, pSiam, pKamal] = p.groups[0].members;
  applyAction(p, null, "createAccount",
    { memberId: pShouvik.id, email: "main-admin@example.com", password: "secret1" }, SETUP);
  applyAction(p, null, "createAccount",
    { memberId: pShihan.id, email: "shihan-split@example.com", password: "secret1", code: p.groups[0].inviteCode }, SETUP);

  // Default (no list) = everyone, exactly as before
  applyAction(p, pShouvik.id, "addExpense", { product: "Rice", price: 400, date: "2026-12-30" }, SETUP);
  assert.equal(p.groups[0].expenses[0].shares.length, 4);
  assert.deepEqual(p.groups[0].expenses[0].participants, p.groups[0].members.map((m) => m.id));
  assert(!p.groups[0].history[0].text.includes("Split between"), "all-flatmates history unchanged");

  // 2 of 4: Shouvik + Siam split Chicken ৳600 -> each ৳300, others untouched
  applyAction(p, pShouvik.id, "addExpense",
    { product: "Chicken", price: 600, date: "2026-12-30", participantIds: [pSiam.id, pShouvik.id, pSiam.id] }, SETUP);
  const chicken = p.groups[0].expenses[0];
  assert.deepEqual(chicken.participants, [pShouvik.id, pSiam.id], "deduped, member order");
  assert.deepEqual(chicken.shares.map((x) => x.shareCents), [30000, 30000]);
  let pBal = balances(p.groups[0]);
  // Rice: Shouvik +300, others -100. Chicken: Shouvik +300, Siam -300.
  assert.equal(pBal.get(pShouvik.id), 60000);
  assert.equal(pBal.get(pShihan.id), -10000);
  assert.equal(pBal.get(pSiam.id), -40000);
  assert.equal(pBal.get(pKamal.id), -10000);
  assert(p.groups[0].history[0].text.includes("Split between Shouvik, Siam."));
  assert(p.groups[0].history[0].text.includes("Each person pays ৳300."));
  const pDues = whoWillPayWhom(p.groups[0]);
  assert.equal(pDues.reduce((a, d) => a + d.amountCents, 0), 60000);

  // Invalid / empty selections rejected, nothing added
  const countBefore = p.groups[0].expenses.length;
  throws(() => applyAction(p, pShouvik.id, "addExpense",
    { product: "Egg", price: 100, participantIds: [] }, SETUP), "at least one person");
  throws(() => applyAction(p, pShouvik.id, "addExpense",
    { product: "Egg", price: 100, participantIds: [pShouvik.id, "ghost-id"] }, SETUP), "not found");
  throws(() => applyAction(p, pShouvik.id, "addExpense",
    { product: "Egg", price: 100, participantIds: "everyone" }, SETUP), "choose who");
  assert.equal(p.groups[0].expenses.length, countBefore);

  // One person only: payer pays all, no due created
  applyAction(p, pShihan.id, "addExpense",
    { product: "Tea", price: 50, date: "2026-12-30", participantIds: [pShihan.id] }, SETUP);
  assert.equal(balances(p.groups[0]).get(pShihan.id), -10000, "solo split changes no balance");

  // Edit participants: Chicken now Shouvik + Shihan + Siam (600/3=200)
  applyAction(p, pShouvik.id, "editExpense",
    { id: chicken.id, product: "Chicken", price: 600, date: "2026-12-30",
      participantIds: [pShouvik.id, pShihan.id, pSiam.id] }, SETUP);
  assert.deepEqual(chicken.participants, [pShouvik.id, pShihan.id, pSiam.id]);
  assert(chicken.shares.every((x) => x.shareCents === 20000));
  assert(p.groups[0].history[0].text.includes("Split between: Shouvik, Siam → Shouvik, Shihan, Siam"));
  pBal = balances(p.groups[0]);
  assert.equal(pBal.get(pShouvik.id), 30000 + 40000);
  assert.equal(pBal.get(pShihan.id), -10000 - 20000);
  assert.equal(pBal.get(pSiam.id), -10000 - 20000);
  assert.equal(pBal.get(pKamal.id), -10000);
  // Edit without a list keeps participants; invalid edit list changes nothing
  applyAction(p, pShouvik.id, "editExpense",
    { id: chicken.id, product: "Chicken", price: 900, date: "2026-12-30" }, SETUP);
  assert.deepEqual(chicken.participants, [pShouvik.id, pShihan.id, pSiam.id]);
  assert(chicken.shares.every((x) => x.shareCents === 30000));
  throws(() => applyAction(p, pShouvik.id, "editExpense",
    { id: chicken.id, product: "Chicken", price: 1, date: "2026-12-30", participantIds: [] }, SETUP),
    "at least one person");
  assert.equal(chicken.priceCents, 90000, "failed edit changed nothing");

  // Old expense without participants keeps its shares on edit
  const rice = p.groups[0].expenses.find((e) => e.product === "Rice");
  delete rice.participants;
  applyAction(p, pShouvik.id, "editExpense",
    { id: rice.id, product: "Rice", price: 800, date: "2026-12-30" }, SETUP);
  assert.equal(rice.shares.length, 4);
  assert(rice.shares.every((x) => x.shareCents === 20000));

  // Removing a participant: gone from participants, rest re-split
  applyAction(p, pShouvik.id, "removeMember", { id: pSiam.id }, SETUP);
  const chickenAfter = p.groups[0].expenses.find((e) => e.product === "Chicken");
  assert.deepEqual(chickenAfter.participants, [pShouvik.id, pShihan.id]);
  assert(chickenAfter.shares.every((x) => x.shareCents === 45000));
  assert(!JSON.stringify(p.groups[0].expenses).includes(pSiam.id), "removed flatmate in no expense");
  ok("split with some people: 2-of-4 balances, default all, invalid/empty refused, edit + removal re-split");
}

// Separate flat groups: migration preserves Group 1; flats never mix
{
  // Old saved data (one flat at top level), like the live database today
  const oldSeed = seedState();
  const g1 = oldSeed.groups[0];
  const old = {
    members: g1.members, expenses: [], payments: [], history: [],
    sessions: [], inviteCode: g1.inviteCode, resetEpoch: RESET_EPOCH,
  };
  const [oShouvik, oShihan] = old.members;
  // Accounts + a live session created in the old shape, via a grouped copy
  const before = JSON.parse(JSON.stringify(oldSeed));
  const loginRes = applyAction(before, null, "createAccount",
    { memberId: oShouvik.id, email: "main-admin@example.com", password: "secret1" }, SETUP);
  applyAction(before, null, "createAccount",
    { memberId: oShihan.id, email: "shihan-groups@example.com", password: "secret1", code: before.groups[0].inviteCode }, SETUP);
  const liveOld = {
    members: before.groups[0].members, expenses: [], payments: [], history: [],
    sessions: before.sessions, inviteCode: before.groups[0].inviteCode,
    resetEpoch: RESET_EPOCH,
  };
  const membersBefore = JSON.parse(JSON.stringify(liveOld.members));
  const inviteBefore = liveOld.inviteCode;
  assert.equal(migrateToGroups(liveOld), true, "first load migrates");
  assert.equal(liveOld.groups.length, 1);
  assert.equal(liveOld.groups[0].name, "Shouvik's flat");
  assert.equal(liveOld.groups[0].original, true);
  assert.deepEqual(liveOld.groups[0].members, membersBefore, "members/accounts/roles preserved");
  assert.equal(liveOld.groups[0].inviteCode, inviteBefore, "invite code preserved");
  assert.equal(liveOld.groupsEpoch, GROUPS_EPOCH);
  assert(!("members" in liveOld) && !("inviteCode" in liveOld), "old shape removed");
  assert.equal(memberForToken(liveOld, loginRes.sessionToken)?.id, oShouvik.id,
    "existing session still works after migration");
  const migratedOnce = JSON.stringify(liveOld);
  assert.equal(migrateToGroups(liveOld), false, "migration is exactly once");
  assert.equal(JSON.stringify(liveOld), migratedOnce, "second load changes nothing");
  // Accounts migration runs once inside applyOneTimeReset, then never again
  applyOneTimeReset(liveOld);
  const accountsOnce = JSON.stringify(liveOld);
  assert.equal(applyOneTimeReset(liveOld), false, "migrations do not rerun");
  assert.equal(JSON.stringify(liveOld), accountsOnce, "second load changes nothing");
  assert.equal(memberForToken(liveOld, loginRes.sessionToken)?.id, oShouvik.id,
    "old session still works in its flat after accounts migration");
  // Existing login lands in his group
  const relogin = applyAction(liveOld, null, "login",
    { email: "main-admin@example.com", password: "secret1" }, SETUP);
  const homeView = publicView(liveOld, memberForToken(liveOld, relogin.sessionToken));
  assert.equal(homeView.flatName, "Shouvik's flat");
  assert.deepEqual(homeView.members.map((m) => m.name), ["Shouvik", "Shihan", "Siam", "Kamal"]);

  // A new team creates its own separate flat
  const root = liveOld;
  const flatA = root.groups[0];
  const created = applyAction(root, null, "createFlat",
    { flatName: "Sunrise Mess", name: "Arif", email: "arif@example.com", password: "secret1" }, SETUP);
  assert.equal(root.groups.length, 2);
  const flatB = root.groups[1];
  const arif = flatB.members[0];
  assert.equal(arif.isMainAdmin, true, "creator is main manager of his own flat");
  assert.notEqual(flatB.inviteCode, flatA.inviteCode, "own invite code");
  assert.equal(memberForToken(root, created.sessionToken)?.id, arif.id);
  // Same email + wrong password cannot create or join anything
  throws(() => applyAction(root, null, "createFlat",
    { flatName: "Copy Flat", name: "Arif2", email: "arif@example.com", password: "wrong-pass" }, SETUP),
    "password is not correct");
  assert.equal(root.groups.length, 2, "wrong password creates no flat");
  const bCodeBefore = flatB.inviteCode;
  throws(() => applyAction(root, null, "createAccount",
    { name: "Copy", email: "main-admin@example.com", password: "wrong-pass", code: flatB.inviteCode }, SETUP),
    "password is not correct");
  assert.equal(flatB.inviteCode, bCodeBefore, "wrong password does not burn the code");
  assert(!flatB.members.some((m) => m.name === "Copy"), "wrong password joins nothing");

  // Join flat B with B's code; B's code shows only B's names
  const checkB = applyAction(root, null, "checkInviteCode", { code: flatB.inviteCode }, SETUP);
  assert.equal(checkB.flatName, "Sunrise Mess");
  assert.deepEqual(checkB.joinOptions, [], "no B names need an account yet");
  const bCode = flatB.inviteCode;
  applyAction(root, null, "createAccount",
    { name: "Nabil", email: "nabil@example.com", password: "secret1", code: bCode }, SETUP);
  const nabil = flatB.members.find((m) => m.name === "Nabil");
  assert.notEqual(flatB.inviteCode, bCode, "B code one-time, regenerated");
  assert.equal(flatA.inviteCode, inviteBefore, "A code untouched by B join");
  // B's old code cannot join anything; A's names cannot be claimed with B's code
  throws(() => applyAction(root, null, "checkInviteCode", { code: bCode }, SETUP), "not working");
  const siamA = flatA.members.find((m) => m.name === "Siam");
  throws(() => applyAction(root, null, "createAccount",
    { memberId: siamA.id, email: "sneak@example.com", password: "secret1", code: flatB.inviteCode }, SETUP),
    "not found");
  assert(!siamA.passwordHash, "A member not claimed through B");

  // Purchases/dues stay inside each flat
  applyAction(root, oShouvik.id, "addExpense", { product: "Rice A", price: 400, date: "2026-12-30" }, SETUP);
  applyAction(root, arif.id, "addExpense", { product: "Rice B", price: 200, date: "2026-12-30" }, SETUP);
  assert.deepEqual(flatA.expenses.map((e) => e.product), ["Rice A"]);
  assert.deepEqual(flatB.expenses.map((e) => e.product), ["Rice B"]);
  assert.equal(flatB.expenses[0].shares.length, 2, "split only between B flatmates");
  const viewA = publicView(root, oShouvik);
  const viewB = publicView(root, arif);
  assert.equal(viewA.flatName, "Shouvik's flat");
  assert.equal(viewB.flatName, "Sunrise Mess");
  assert(!JSON.stringify(viewA).includes("Arif") && !JSON.stringify(viewA).includes("Rice B"));
  assert(!JSON.stringify(viewB).includes("Shouvik") && !JSON.stringify(viewB).includes("Rice A"));
  assert.equal(viewB.dues.length, 1);
  assert.equal(viewB.dues[0].fromId, nabil.id);
  // Logged-out still sees nothing
  const outView = publicView(root, null);
  assert(!JSON.stringify(outView).includes("Sunrise") && !JSON.stringify(outView).includes("Shouvik"));

  // Cross-group action attempts are rejected / find nothing
  const expenseB = flatB.expenses[0];
  throws(() => applyAction(root, oShouvik.id, "editExpense",
    { id: expenseB.id, product: "Hacked", price: 1, date: "2026-12-30" }, SETUP), "not found");
  throws(() => applyAction(root, oShouvik.id, "deleteExpense", { id: expenseB.id }, SETUP), "not found");
  throws(() => applyAction(root, oShouvik.id, "removeMember", { id: nabil.id }, SETUP), "not found");
  throws(() => applyAction(root, oShouvik.id, "setAdminRole",
    { id: nabil.id, makeAdmin: true, password: "secret1" }, SETUP), "not found");
  // Split participants only from own flat
  throws(() => applyAction(root, arif.id, "addExpense",
    { product: "Tea", price: 100, participantIds: [arif.id, oShouvik.id] }, SETUP), "not found");
  // Payment to another flat's member: no such due
  throws(() => applyAction(root, nabil.id, "recordPayment", { toId: oShouvik.id, amount: 10 }, SETUP), "no due");
  // Backup contains only own flat
  const backupB = buildBackupCsv(root, arif.id);
  assert(backupB.includes("Sunrise Mess") && backupB.includes("Rice B"));
  assert(!backupB.includes("Shouvik") && !backupB.includes("Rice A"));
  const backupA = buildBackupCsv(root, oShouvik.id);
  assert(backupA.includes("Rice A") && !backupA.includes("Arif"));

  // Rename flat: main manager only, own flat only
  throws(() => applyAction(root, nabil.id, "renameFlat", { name: "Hacked Flat" }, SETUP), "main manager");
  applyAction(root, arif.id, "renameFlat", { name: "Sunrise Flat" }, SETUP);
  assert.equal(flatB.name, "Sunrise Flat");
  assert.equal(flatA.name, "Shouvik's flat");
  assert(flatB.history[0].text.includes("Sunrise Mess → Sunrise Flat"));
  // ADMIN_EMAIL rule does not touch new flats: Arif logging in stays B main manager,
  // and the admin email cannot claim B's main manager name
  const arifLogin = applyAction(root, null, "login",
    { email: "arif@example.com", password: "secret1" }, SETUP);
  assert.equal(publicView(root, memberForToken(root, arifLogin.sessionToken)).flatName, "Sunrise Flat");
  ok("flat groups: migration preserves Group 1 once; new flat isolated; codes/names/actions/backup never cross");
}

// Forgot password: manager one-time code, forced new password, protections
{
  const f = seedState();
  const [fShouvik, fShihan, fSiam] = f.groups[0].members;
  applyAction(f, null, "createAccount",
    { memberId: fShouvik.id, email: "main-admin@example.com", password: "secret1" }, SETUP);
  applyAction(f, null, "createAccount",
    { memberId: fShihan.id, email: "shihan-pw@example.com", password: "oldpass1", code: f.groups[0].inviteCode }, SETUP);
  const shihanSession = applyAction(f, null, "login",
    { email: "shihan-pw@example.com", password: "oldpass1" }, SETUP);

  // Normal member cannot reset anyone; manager cannot reset main manager
  throws(() => applyAction(f, fShihan.id, "resetPassword", { id: fSiam.id }, SETUP), "Only a manager");
  throws(() => applyAction(f, fShihan.id, "resetPassword", { id: fShouvik.id }, SETUP), "Only a manager");
  // Promote Shihan to manager: still cannot reset the main manager
  applyAction(f, fShouvik.id, "setAdminRole", { id: fShihan.id, makeAdmin: true, password: "secret1" }, SETUP);
  throws(() => applyAction(f, fShihan.id, "resetPassword", { id: fShouvik.id }, SETUP), "main manager");
  applyAction(f, fShouvik.id, "setAdminRole", { id: fShihan.id, makeAdmin: false }, SETUP);
  // No account yet / cross-group target
  throws(() => applyAction(f, fShouvik.id, "resetPassword", { id: fSiam.id }, SETUP), "no account yet");
  applyAction(f, null, "createFlat",
    { flatName: "Other Flat", name: "Arif", email: "arif-pw@example.com", password: "secret1" }, SETUP);
  const arifPw = f.groups[1].members[0];
  throws(() => applyAction(f, fShouvik.id, "resetPassword", { id: arifPw.id }, SETUP), "not found");

  // Manager makes a code: hashed at rest, sessions killed, history has no code
  const made = applyAction(f, fShouvik.id, "resetPassword", { id: fShihan.id }, SETUP);
  assert(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(made.resetCode));
  assert(fShihan.resetCodeHash && fShihan.resetCodeHash !== made.resetCode);
  assert(!JSON.stringify(f).includes(made.resetCode), "code never stored in plain text");
  assert(!f.groups[0].history[0].text.includes(made.resetCode), "history has no code");
  assert(f.groups[0].history[0].text.includes("one-time code for Shihan"));
  assert.equal(memberForToken(f, shihanSession.sessionToken), null, "old sessions invalidated");
  const expiryMs = new Date(fShihan.resetCodeExpiresAt) - Date.now();
  assert(expiryMs > 23 * 3600 * 1000 && expiryMs <= 24 * 3600 * 1000, "expires in 24h");

  // Wrong code fails; right code logs in once and forces new password
  throws(() => applyAction(f, null, "login",
    { email: "shihan-pw@example.com", password: "AAAA-AAAA" }, SETUP), "not correct");
  const codeLogin = applyAction(f, null, "login",
    { email: "shihan-pw@example.com", password: made.resetCode.toLowerCase() }, SETUP);
  assert.equal(memberForToken(f, codeLogin.sessionToken)?.id, fShihan.id);
  assert.equal(publicView(f, fShihan).me.mustChangePassword, true);
  // Nothing else works until the new password is set
  throws(() => applyAction(f, fShihan.id, "addExpense", { product: "Rice", price: 10 }, SETUP),
    "set a new password first");
  throws(() => applyAction(f, fShihan.id, "setNewPassword",
    { password: "newpass1", confirm: "different1" }, SETUP), "not the same");
  applyAction(f, fShihan.id, "setNewPassword", { password: "newpass1", confirm: "newpass1" }, SETUP);
  assert.equal(fShihan.mustChangePassword, false);
  // Code cannot be reused; old password dead; new password works
  throws(() => applyAction(f, null, "login",
    { email: "shihan-pw@example.com", password: made.resetCode }, SETUP), "not correct");
  throws(() => applyAction(f, null, "login",
    { email: "shihan-pw@example.com", password: "oldpass1" }, SETUP), "not correct");
  assert(applyAction(f, null, "login",
    { email: "shihan-pw@example.com", password: "newpass1" }, SETUP).sessionToken);

  // Expired code fails with easy words; the old password is already
  // dead from when the code was made, so a fresh code is the way back
  const made2 = applyAction(f, fShouvik.id, "resetPassword", { id: fShihan.id }, SETUP);
  throws(() => applyAction(f, null, "login",
    { email: "shihan-pw@example.com", password: "newpass1" }, SETUP), "not correct");
  fShihan.resetCodeExpiresAt = new Date(Date.now() - 1000).toISOString();
  f.accounts.find((x) => x.email === "shihan-pw@example.com").resetCodeExpiresAt =
    fShihan.resetCodeExpiresAt;
  throws(() => applyAction(f, null, "login",
    { email: "shihan-pw@example.com", password: made2.resetCode }, SETUP), "code is finished");
  const made3 = applyAction(f, fShouvik.id, "resetPassword", { id: fShihan.id }, SETUP);
  applyAction(f, null, "login",
    { email: "shihan-pw@example.com", password: made3.resetCode }, SETUP);
  applyAction(f, fShihan.id, "setNewPassword",
    { password: "newpass1", confirm: "newpass1" }, SETUP);

  // Change password: wrong current fails, right current works
  throws(() => applyAction(f, fShihan.id, "changePassword",
    { currentPassword: "wrong", newPassword: "finalpass1", confirm: "finalpass1" }, SETUP),
    "current password is not correct");
  applyAction(f, fShihan.id, "changePassword",
    { currentPassword: "newpass1", newPassword: "finalpass1", confirm: "finalpass1" }, SETUP);
  throws(() => applyAction(f, null, "login",
    { email: "shihan-pw@example.com", password: "newpass1" }, SETUP), "not correct");
  assert(applyAction(f, null, "login",
    { email: "shihan-pw@example.com", password: "finalpass1" }, SETUP).sessionToken);
  assert(!JSON.stringify(f.groups[0].history).includes("finalpass1"), "history has no password");
  ok("forgot password: code once + forced set, reuse/expired fail, main manager protected, change password");
}


// Restore backup: JSON round-trip, split kept, protections, missing member
{
  const r = seedState();
  const [rShouvik, rShihan, rSiam, rKamal] = r.groups[0].members;
  applyAction(r, null, "createAccount",
    { memberId: rShouvik.id, email: "main-admin@example.com", password: "secret1" }, SETUP);
  applyAction(r, null, "createAccount",
    { memberId: rShihan.id, email: "shihan-restore@example.com", password: "secret1", code: r.groups[0].inviteCode }, SETUP);
  // Split with some people + a confirmed payment
  applyAction(r, rShouvik.id, "addExpense",
    { product: "Chicken", price: 600, date: "2026-12-30", participantIds: [rShouvik.id, rSiam.id] }, SETUP);
  applyAction(r, rShihan.id, "addExpense", { product: "Rice", price: 400, date: "2026-12-30" }, SETUP);
  applyAction(r, rSiam.id, "recordPayment", { toId: rShouvik.id, amount: 100, note: "bKash" }, SETUP);
  applyAction(r, rShouvik.id, "decidePayment", { id: r.groups[0].payments[0].id, confirm: true }, SETUP);

  // JSON backup: manager only, signature/version, no secrets
  throws(() => buildBackupJson(r, null), "log in");
  throws(() => buildBackupJson(r, rShihan.id), "Only a manager");
  const json = buildBackupJson(r, rShouvik.id);
  const parsed = JSON.parse(json);
  assert.equal(parsed.signature, "flat-manager-backup");
  assert.equal(parsed.version, 1);
  assert.equal(parsed.flatName, "Shouvik's flat");
  assert.deepEqual(parsed.members.map((m) => m.name), ["Shouvik", "Shihan", "Siam", "Kamal"]);
  assert.deepEqual(Object.keys(parsed.members[0]).sort(), ["name", "role"]);
  for (const secret of [r.groups[0].inviteCode, "main-admin@example.com",
    "shihan-restore@example.com", "secret1", rShouvik.passwordHash,
    ...r.sessions.map((x) => x.tokenHash)])
    assert(secret && !json.includes(secret), `JSON backup leaks: ${secret}`);
  assert(!json.includes("@example.com") && !json.includes("passwordHash"));

  // Preview on the server
  const preview = applyAction(r, rShouvik.id, "checkBackup", { backup: json }, SETUP);
  assert.equal(preview.backupPreview.purchases, 2);
  assert.equal(preview.backupPreview.payments, 1);
  throws(() => applyAction(r, rShihan.id, "checkBackup", { backup: json }, SETUP), "Only a manager");

  const balBefore = [...balances(r.groups[0]).entries()]
    .map(([id, v]) => [r.groups[0].members.find((m) => m.id === id).name, v]).sort();
  const duesBefore = whoWillPayWhom(r.groups[0]).map((d) => d.amountCents).sort();
  const accountsBefore = r.groups[0].members.map((m) => [m.name, m.email, m.passwordHash, m.isAdmin, m.isMainAdmin]);
  const inviteBefore = r.groups[0].inviteCode;
  const sessionsBefore = JSON.stringify(r.sessions);

  // Clear records, then wrong file / wrong password / member: nothing changes
  r.groups[0].expenses = []; r.groups[0].payments = []; r.groups[0].history = [];
  throws(() => applyAction(r, rShouvik.id, "restoreBackup",
    { backup: "{not json", password: "secret1" }, SETUP), "not a correct");
  throws(() => applyAction(r, rShouvik.id, "restoreBackup",
    { backup: JSON.stringify({ app: "Other", signature: "x", version: 9 }), password: "secret1" }, SETUP),
    "not a correct");
  const corrupt = JSON.parse(json); corrupt.purchases[0].shares[0].shareCents += 1;
  throws(() => applyAction(r, rShouvik.id, "restoreBackup",
    { backup: JSON.stringify(corrupt), password: "secret1" }, SETUP), "not a correct");
  throws(() => applyAction(r, rShouvik.id, "restoreBackup",
    { backup: json, password: "wrong-password" }, SETUP), "Wrong password");
  throws(() => applyAction(r, rShihan.id, "restoreBackup",
    { backup: json, password: "secret1" }, SETUP), "Only a manager");
  throws(() => applyAction(r, null, "restoreBackup",
    { backup: json, password: "secret1" }, SETUP), "log in");
  assert.equal(r.groups[0].expenses.length, 0, "failed restore changes nothing");

  // Remove Kamal first: restore recreates him as Member with no account
  r.groups[0].members = r.groups[0].members.filter((m) => m.name !== "Kamal");
  applyAction(r, rShouvik.id, "restoreBackup", { backup: json, password: "secret1" }, SETUP);
  const kamalBack = r.groups[0].members.find((m) => m.name === "Kamal");
  assert(kamalBack && !kamalBack.isAdmin && !kamalBack.passwordHash && !kamalBack.email);
  const balAfter = [...balances(r.groups[0]).entries()]
    .map(([id, v]) => [r.groups[0].members.find((m) => m.id === id).name, v]).sort();
  assert.deepEqual(balAfter, balBefore, "balances identical after round-trip");
  assert.deepEqual(whoWillPayWhom(r.groups[0]).map((d) => d.amountCents).sort(), duesBefore);
  const chicken = r.groups[0].expenses.find((e) => e.product === "Chicken");
  assert.deepEqual(chicken.participants.map((id) =>
    r.groups[0].members.find((m) => m.id === id).name).sort(), ["Shouvik", "Siam"],
    "split participants preserved");
  assert(r.groups[0].history[0].text.includes("restored a backup"));
  // Accounts, roles, invite code, sessions untouched
  for (const [name, email, hash, isAdmin, isMain] of accountsBefore) {
    if (name === "Kamal") continue;
    const m = r.groups[0].members.find((x) => x.name === name);
    assert.deepEqual([m.email, m.passwordHash, m.isAdmin, m.isMainAdmin], [email, hash, isAdmin, isMain]);
  }
  assert.equal(r.groups[0].inviteCode, inviteBefore);
  assert.equal(JSON.stringify(r.sessions), sessionsBefore);
  ok("restore backup: JSON round-trip balances/dues/split identical; wrong file/password/member refused; missing member recreated; accounts kept");
}

// Restore from backup in Create account: new isolated flat, creator main manager
{
  const r = seedState();
  const [rShouvik, rShihan, rSiam] = r.groups[0].members;
  applyAction(r, null, "createAccount",
    { memberId: rShouvik.id, email: "main-admin@example.com", password: "secret1" }, SETUP);
  applyAction(r, rShouvik.id, "addExpense",
    { product: "Chicken", price: 600, date: "2026-12-30", participantIds: [rShouvik.id, rSiam.id] }, SETUP);
  applyAction(r, rShihan.id, "addExpense", { product: "Rice", price: 400, date: "2026-12-30" }, SETUP);
  const json = buildBackupJson(r, rShouvik.id);
  const flatABefore = JSON.stringify(r.groups[0]);

  // Logged-out preview shows only the chosen file
  const pv = applyAction(r, null, "checkBackupFile", { backup: json }, SETUP);
  assert.equal(pv.backupPreview.flatName, "Shouvik's flat");
  assert.deepEqual(pv.backupPreview.memberNames, ["Shouvik", "Shihan", "Siam", "Kamal"]);
  throws(() => applyAction(r, null, "checkBackupFile", { backup: "hello" }, SETUP), "not a correct");
  throws(() => applyAction(r, null, "restoreAsNewFlat",
    { backup: "hello", name: "Shihan", email: "new@example.com", password: "secret1" }, SETUP),
    "not a correct");
  assert.equal(r.groups.length, 1, "wrong file creates no flat");
  // Existing email + wrong password cannot restore
  throws(() => applyAction(r, null, "restoreAsNewFlat",
    { backup: json, name: "Shihan", email: "main-admin@example.com", password: "wrong-pass" }, SETUP),
    "password is not correct");
  assert.equal(r.groups.length, 1, "wrong password restores nothing");

  // Creator name matches a backup member (case-insensitive): he is main manager
  const made = applyAction(r, null, "restoreAsNewFlat",
    { backup: json, name: "shihan", email: "shihan-new@example.com", password: "newpass1" }, SETUP);
  assert.equal(r.groups.length, 2);
  const flatB = r.groups[1];
  assert.equal(flatB.name, "Shouvik's flat");
  assert.notEqual(flatB.inviteCode, r.groups[0].inviteCode, "own invite code");
  const creator = memberForToken(r, made.sessionToken);
  assert.equal(creator.name, "Shihan");
  assert.equal(creator.isMainAdmin, true);
  assert.equal(creator.isAdmin, true);
  assert.equal(flatB.members.length, 4, "no duplicate creator");
  for (const m of flatB.members.filter((x) => x.id !== creator.id))
    assert(!m.passwordHash && !m.email && !m.isAdmin, "others: no account, normal member");
  // Records and balances correct in the new flat
  assert.equal(flatB.expenses.length, 2);
  const balB = balances(flatB);
  const byName = (n) => balB.get(flatB.members.find((m) => m.name === n).id);
  assert.equal(byName("Shouvik"), 60000 - 30000 - 10000);
  assert.equal(byName("Shihan"), 40000 - 10000);
  assert.equal(byName("Siam"), -30000 - 10000);
  assert.equal(byName("Kamal"), -10000);
  const chickenB = flatB.expenses.find((e) => e.product === "Chicken");
  assert.deepEqual(chickenB.participants.map((id) =>
    flatB.members.find((m) => m.id === id).name).sort(), ["Shouvik", "Siam"]);
  assert(flatB.history.some((h) => h.text.includes("restored this flat from a backup")));
  // Existing flat untouched; login lands in new flat
  assert.equal(JSON.stringify(r.groups[0]), flatABefore, "existing flat untouched");
  const login = applyAction(r, null, "login",
    { email: "shihan-new@example.com", password: "newpass1" }, SETUP);
  assert.equal(publicView(r, memberForToken(r, login.sessionToken)).flatName, "Shouvik's flat");
  assert.equal(publicView(r, creator).members.length, 4);

  // Creator name not in backup: added as main manager, members kept
  const made2 = applyAction(r, null, "restoreAsNewFlat",
    { backup: json, name: "Arif", email: "arif-restore@example.com", password: "secret1" }, SETUP);
  const flatC = r.groups[2];
  assert.equal(flatC.members.length, 5);
  const arif = memberForToken(r, made2.sessionToken);
  assert.equal(arif.name, "Arif");
  assert.equal(arif.isMainAdmin, true);
  assert.equal(balances(flatC).get(arif.id), 0);
  ok("restore as new flat: isolated, creator main manager (matched or added), records/balances correct, wrong file rejected");
}


// Smart item suggestions: name only, most bought first, recent breaks ties
{
  const buy = (product, priceCents, date, createdAt) =>
    ({ product, priceCents, date, createdAt: createdAt ?? date + "T10:00:00.000Z" });
  // No purchases: common items, name only (no price anywhere)
  const empty = smartItemSuggestions([]);
  assert.deepEqual(empty.map((x) => x.name),
    ["Rice", "Chicken", "Oil", "Egg", "Vegetables", "Gas", "Water", "Internet"]);
  assert(empty.every((x) => x.count === 0 && !("lastPriceCents" in x)));

  const history = [
    buy("Milk", 9000, "2026-12-20"),
    buy("rice", 55000, "2026-12-01"),
    buy("Chicken", 45000, "2026-12-10"),
    buy("Rice", 60000, "2026-12-05"),
    buy("chicken", 48000, "2026-12-15"),
    buy("RICE", 62000, "2026-12-18"),
    buy("Egg", 14000, "2026-12-19"),
    buy("  Egg  ", 15000, "2026-12-12"),
  ];
  const top = smartItemSuggestions(history);
  // Rice 3x, then Egg/Chicken 2x (Egg bought more recently), then Milk 1x,
  // then common items that were not bought (Oil first) fill to 8.
  assert.deepEqual(top.map((x) => x.name),
    ["Rice", "Egg", "Chicken", "Milk", "Oil", "Vegetables", "Gas", "Water"]);
  assert.equal(top[0].count, 3);
  assert.equal(top[2].name, "Chicken", "most-used spelling kept");
  assert.equal(top[4].count, 0);
  assert(top.every((x) => !("lastPriceCents" in x)), "suggestions carry no price");
  // Limit respected, blank products ignored
  assert.equal(smartItemSuggestions(history, 3).length, 3);
  assert.equal(smartItemSuggestions([buy("  ", 100, "2026-12-20")])[0].name, "Rice");
  ok("smart suggestions: name only, frequency order, recent tie-break, spelling, defaults fill");
}

// One account, many flats: same email joins/creates, switch, isolation, removal
{
  const w = seedState();
  const [wShouvik, wShihan, wSiam] = w.groups[0].members;
  applyAction(w, null, "createAccount",
    { memberId: wShouvik.id, email: "main-admin@example.com", password: "secret1" }, SETUP);
  const shihanLogin = applyAction(w, null, "createAccount",
    { memberId: wShihan.id, email: "shihan-many@example.com", password: "secret1", code: w.groups[0].inviteCode }, SETUP);
  applyAction(w, wShihan.id, "addExpense", { product: "Rice A", price: 400, date: "2026-12-30" }, SETUP);

  // Another team flat; Shihan joins it with the SAME email + password
  applyAction(w, null, "createFlat",
    { flatName: "Sunrise Mess", name: "Arif", email: "arif-many@example.com", password: "secret1" }, SETUP);
  const flatB = w.groups[1];
  const arif = flatB.members[0];
  const codeB = flatB.inviteCode;
  throws(() => applyAction(w, null, "createAccount",
    { name: "Shihan", email: "shihan-many@example.com", password: "wrong-pass", code: codeB }, SETUP),
    "password is not correct");
  assert.equal(flatB.inviteCode, codeB, "wrong password does not burn B code");
  assert.equal(flatB.members.length, 1, "wrong password joins nothing");
  const joined = applyAction(w, null, "createAccount",
    { name: "Shihan", email: "shihan-many@example.com", password: "secret1", code: codeB }, SETUP);
  const shihanB = flatB.members.find((m) => m.name === "Shihan");
  assert(shihanB && shihanB.id !== wShihan.id, "own member record in flat B");
  assert.equal(shihanB.accountId, wShihan.accountId, "same account in both flats");
  assert.equal(w.accounts.filter((a) => a.email === "shihan-many@example.com").length, 1);
  assert.equal(memberForToken(w, joined.sessionToken)?.id, shihanB.id, "lands in joined flat");
  assert.notEqual(flatB.inviteCode, codeB, "B code one-time after join");
  // Roles are per flat: member in A and B; Arif main in B only
  assert(!shihanB.isAdmin && !wShihan.isAdmin);
  // Already in the flat: cannot join again, code not burned
  const codeB2 = flatB.inviteCode;
  throws(() => applyAction(w, shihanB.id, "joinAnotherFlat",
    { name: "Shihan", code: codeB2 }, SETUP), "already in this flat");
  assert.equal(flatB.inviteCode, codeB2);

  // Records/balances isolated per flat
  applyAction(w, shihanB.id, "addExpense", { product: "Fish B", price: 200, date: "2026-12-30" }, SETUP);
  assert.deepEqual(w.groups[0].expenses.map((e) => e.product), ["Rice A"]);
  assert.deepEqual(flatB.expenses.map((e) => e.product), ["Fish B"]);
  assert.equal(balances(w.groups[0]).get(wShihan.id), 40000 - 10000);
  assert.equal(balances(flatB).get(shihanB.id), 20000 - 10000);

  // Login once sees both flats, lands in last used (B); switch to A
  const login = applyAction(w, null, "login",
    { email: "shihan-many@example.com", password: "secret1" }, SETUP);
  let view = publicView(w, memberForToken(w, login.sessionToken));
  assert.equal(view.flatName, "Sunrise Mess", "login lands in last used flat");
  assert.deepEqual(view.myFlats.map((f) => [f.name, f.role, f.current]),
    [["Shouvik's flat", "Member", false], ["Sunrise Mess", "Member", true]]);
  const switched = applyAction(w, shihanB.id, "switchFlat",
    { flatId: w.groups[0].id }, { ...SETUP, sessionToken: login.sessionToken });
  assert.equal(memberForToken(w, switched.sessionToken)?.id, wShihan.id);
  assert.equal(memberForToken(w, login.sessionToken), null, "old session replaced on switch");
  view = publicView(w, memberForToken(w, switched.sessionToken));
  assert.equal(view.flatName, "Shouvik's flat");
  assert.deepEqual(view.expenses.map((e) => e.product), ["Rice A"], "only A records after switch");
  assert(!JSON.stringify(view.expenses).includes("Fish B"));
  // Cross-flat switch denied: Arif is not in A; Shihan cannot switch to a fake flat
  throws(() => applyAction(w, arif.id, "switchFlat", { flatId: w.groups[0].id }, SETUP),
    "not in that flat");
  throws(() => applyAction(w, wShihan.id, "switchFlat", { flatId: "nope" }, SETUP),
    "not in that flat");
  // Login now lands in A (last used)
  const login2 = applyAction(w, null, "login",
    { email: "shihan-many@example.com", password: "secret1" }, SETUP);
  assert.equal(publicView(w, memberForToken(w, login2.sessionToken)).flatName, "Shouvik's flat");

  // While logged in: create a new flat, no second password; main manager there
  const createdC = applyAction(w, wShihan.id, "createFlat",
    { flatName: "Shihan Flat" }, { ...SETUP, sessionToken: login2.sessionToken });
  const flatC = w.groups[2];
  const shihanC = flatC.members[0];
  assert.equal(shihanC.name, "Shihan");
  assert.equal(shihanC.isMainAdmin, true, "creator main manager in new flat");
  assert.equal(shihanC.accountId, wShihan.accountId);
  assert.equal(memberForToken(w, createdC.sessionToken)?.id, shihanC.id);
  assert.equal(membershipsOf(w, wShihan.accountId).length, 3);
  // While logged in: join another flat by code, claim a waiting name
  applyAction(w, null, "createFlat",
    { flatName: "Delta Mess", name: "Rahim", email: "rahim-many@example.com", password: "secret1" }, SETUP);
  const flatD = w.groups[3];
  flatD.members.push({ id: "waiting-d", name: "Shihan D", isAdmin: false, active: true,
    email: null, passwordHash: null, createdAt: new Date().toISOString() });
  const checkD = applyAction(w, shihanC.id, "checkInviteCode", { code: flatD.inviteCode }, SETUP);
  assert.deepEqual(checkD.joinOptions.map((o) => o.name), ["Shihan D"]);
  const joinedD = applyAction(w, shihanC.id, "joinAnotherFlat",
    { code: flatD.inviteCode, memberId: "waiting-d" }, { ...SETUP, sessionToken: createdC.sessionToken });
  const shihanD = flatD.members.find((m) => m.id === "waiting-d");
  assert.equal(shihanD.accountId, wShihan.accountId, "claimed name linked to same account");
  assert.equal(memberForToken(w, joinedD.sessionToken)?.id, shihanD.id);
  assert.equal(membershipsOf(w, wShihan.accountId).length, 4);

  // Restore as new flat with existing email + correct password = same account
  const backupJson = buildBackupJson(w, wShouvik.id);
  const restored = applyAction(w, null, "restoreAsNewFlat",
    { backup: backupJson, name: "Shihan", email: "shihan-many@example.com", password: "secret1" }, SETUP);
  const flatE = w.groups[4];
  const shihanE = memberForToken(w, restored.sessionToken);
  assert.equal(shihanE.accountId, wShihan.accountId);
  assert.equal(shihanE.isMainAdmin, true);
  assert.equal(membershipsOf(w, wShihan.accountId).length, 5);

  // Change password once: works for every flat, old password dead
  applyAction(w, shihanE.id, "changePassword",
    { currentPassword: "secret1", newPassword: "newpass9", confirm: "newpass9" }, SETUP);
  throws(() => applyAction(w, null, "login",
    { email: "shihan-many@example.com", password: "secret1" }, SETUP), "not correct");
  const login3 = applyAction(w, null, "login",
    { email: "shihan-many@example.com", password: "newpass9" }, SETUP);
  assert.equal(publicView(w, memberForToken(w, login3.sessionToken)).myFlats.length, 5);

  // Manager reset: Shihan is main manager in C/E, so no manager can reset him.
  // Siam (member only) can be reset, and the code logs into his one account.
  throws(() => applyAction(w, wShouvik.id, "resetPassword", { id: wShihan.id }, SETUP),
    "main manager");
  applyAction(w, null, "createAccount",
    { memberId: wSiam.id, email: "siam-many@example.com", password: "secret1", code: w.groups[0].inviteCode }, SETUP);
  const reset = applyAction(w, wShouvik.id, "resetPassword", { id: wSiam.id }, SETUP);
  const codeLogin = applyAction(w, null, "login",
    { email: "siam-many@example.com", password: reset.resetCode }, SETUP);
  assert.equal(memberForToken(w, codeLogin.sessionToken)?.id, wSiam.id);
  applyAction(w, wSiam.id, "setNewPassword", { password: "siampass1", confirm: "siampass1" }, SETUP);
  assert(applyAction(w, null, "login",
    { email: "siam-many@example.com", password: "siampass1" }, SETUP).sessionToken);

  // Remove Shihan from flat B only: other flats + login stay, session moves
  const shihanSessionB = applyAction(w, shihanE.id, "switchFlat",
    { flatId: flatB.id }, SETUP);
  assert.equal(memberForToken(w, shihanSessionB.sessionToken)?.id, shihanB.id);
  applyAction(w, arif.id, "removeMember", { id: shihanB.id }, SETUP);
  assert(!flatB.members.some((m) => m.id === shihanB.id), "gone from B");
  assert.equal(flatB.expenses.length, 0, "his B purchase deleted with him");
  assert.equal(membershipsOf(w, wShihan.accountId).length, 4, "other flats stay");
  const moved = memberForToken(w, shihanSessionB.sessionToken);
  assert(moved && moved.id !== shihanB.id, "open session moved to another flat");
  assert(publicView(w, moved).flatName !== "Sunrise Mess");
  const login4 = applyAction(w, null, "login",
    { email: "shihan-many@example.com", password: "newpass9" }, SETUP);
  assert.equal(publicView(w, memberForToken(w, login4.sessionToken)).myFlats.length, 4);
  // Backup of A still only A, even though Shihan is in many flats
  const backupA = buildBackupCsv(w, wShouvik.id);
  assert(backupA.includes("Rice A") && !backupA.includes("Fish B"));
  // Logged-out leaks nothing about flats
  const out = publicView(w, null);
  assert(!JSON.stringify(out).includes("Sunrise") && !("myFlats" in out));
  ok("one account many flats: join/create/restore same email, switch isolation, wrong password refused, removal keeps other flats");
}

// Accounts migration: old grouped data, sessions keep working, exactly once
{
  const old = seedState();
  const [oShouvik, oShihan] = old.groups[0].members;
  applyAction(old, null, "createAccount",
    { memberId: oShouvik.id, email: "main-admin@example.com", password: "secret1" }, SETUP);
  const sess = applyAction(old, null, "createAccount",
    { memberId: oShihan.id, email: "shihan-mig@example.com", password: "secret1", code: old.groups[0].inviteCode }, SETUP);
  applyAction(old, oShihan.id, "addExpense", { product: "Oil", price: 400, date: "2026-12-30" }, SETUP);
  // Simulate pre-accounts live data: strip account fields
  const live = JSON.parse(JSON.stringify(old));
  delete live.accounts; delete live.accountsEpoch;
  for (const g of live.groups) for (const m of g.members) delete m.accountId;
  for (const x of live.sessions) { delete x.accountId; delete x.activeFlatId; }
  const membersBefore = JSON.stringify(live.groups[0].members.map(
    (m) => [m.id, m.name, m.email, m.passwordHash, m.isAdmin, m.isMainAdmin]));
  assert.equal(migrateAccounts(live), true, "first load migrates accounts");
  assert.equal(live.accountsEpoch, ACCOUNTS_EPOCH);
  assert.equal(live.accounts.length, 2);
  assert.equal(JSON.stringify(live.groups[0].members.map(
    (m) => [m.id, m.name, m.email, m.passwordHash, m.isAdmin, m.isMainAdmin])), membersBefore,
    "members/roles/passwords preserved");
  assert.equal(live.groups[0].expenses.length, 1, "records preserved");
  const me = memberForToken(live, sess.sessionToken);
  assert.equal(me?.id, oShihan.id, "old session works in its flat");
  assert.equal(publicView(live, me).flatName, "Shouvik's flat");
  assert.equal(publicView(live, me).myFlats.length, 1);
  const once = JSON.stringify(live);
  assert.equal(migrateAccounts(live), false, "accounts migration exactly once");
  assert.equal(JSON.stringify(live), once, "second load changes nothing");
  assert(applyAction(live, null, "login",
    { email: "shihan-mig@example.com", password: "secret1" }, SETUP).sessionToken);
  ok("accounts migration: preserved, old session in same flat, idempotent");
}

// bKash / Nagad numbers: own account, same-flat visibility only, method on payment
{
  const q = seedState();
  const [qShouvik, qShihan, qSiam] = q.groups[0].members;
  applyAction(q, null, "createAccount",
    { memberId: qShouvik.id, email: "main-admin@example.com", password: "secret1" }, SETUP);
  applyAction(q, null, "createAccount",
    { memberId: qShihan.id, email: "shihan-pay@example.com", password: "secret1", code: q.groups[0].inviteCode }, SETUP);
  // Adding/editing numbers needs the login password, checked server-side
  throws(() => applyAction(q, qShihan.id, "verifyOwnPassword",
    { password: "wrong1" }, SETUP), "Wrong password");
  assert(applyAction(q, qShihan.id, "verifyOwnPassword",
    { password: "secret1" }, SETUP).message.includes("Password correct"));
  throws(() => applyAction(q, qShihan.id, "savePaymentNumbers",
    { bkashNumber: "01712345678", nagadNumber: "" }, SETUP), "Wrong password");
  throws(() => applyAction(q, qShihan.id, "savePaymentNumbers",
    { bkashNumber: "01712345678", nagadNumber: "", password: "wrong1" }, SETUP), "Wrong password");
  assert.equal(publicView(q, qShihan).me.bkashNumber, null, "wrong password saves nothing");
  // Save with +880 / spaces: cleaned to 01XXXXXXXXX. Empty Nagad stays empty.
  applyAction(q, qShihan.id, "savePaymentNumbers",
    { bkashNumber: "+880 1712-345678", nagadNumber: "", password: "secret1" }, SETUP);
  let view = publicView(q, qShouvik);
  const shihanView = view.members.find((m) => m.id === qShihan.id);
  assert.equal(shihanView.bkashNumber, "01712345678", "same-flat member sees receiver bKash number");
  assert.equal(shihanView.nagadNumber, null, "empty number stays empty");
  assert.equal(publicView(q, qShihan).me.bkashNumber, "01712345678");
  // Validation: bad numbers refused, nothing saved
  throws(() => applyAction(q, qShihan.id, "savePaymentNumbers",
    { bkashNumber: "12345", nagadNumber: "", password: "secret1" }, SETUP), "correct bKash number");
  throws(() => applyAction(q, qShihan.id, "savePaymentNumbers",
    { bkashNumber: "01712345678", nagadNumber: "02712345678", password: "secret1" }, SETUP), "correct Nagad number");
  assert.equal(publicView(q, qShouvik).members.find((m) => m.id === qShihan.id).bkashNumber,
    "01712345678", "failed save changes nothing");
  // Logged out: no numbers anywhere
  assert(!JSON.stringify(publicView(q, null)).includes("01712345678"), "logged-out sees no number");
  // Another flat: its members never see this flat's numbers
  const other = applyAction(q, null, "createFlat",
    { flatName: "Other Mess", name: "Rahim", email: "rahim-pay@example.com", password: "secret1" }, SETUP);
  const rahim = memberForToken(q, other.sessionToken);
  assert(!JSON.stringify(publicView(q, rahim)).includes("01712345678"),
    "other flat sees no number");
  // Method recorded on the payment + history; bad method refused
  applyAction(q, qShihan.id, "addExpense", { product: "Rice", price: 400, date: "2026-12-30" }, SETUP);
  throws(() => applyAction(q, qShouvik.id, "recordPayment",
    { toId: qShihan.id, amount: 50, method: "rocket" }, SETUP), "Cash, bKash or Nagad");
  applyAction(q, qShouvik.id, "recordPayment",
    { toId: qShihan.id, amount: 50, method: "bkash", note: "TrxID 9HX7" }, SETUP);
  view = publicView(q, qShouvik);
  assert.equal(view.payments[0].method, "bkash", "payment record shows method");
  assert(view.history[0].text.includes("by bKash"), "history shows method");
  // Comment: how/when + TrxID stored, shown to receiver, in history/backup
  assert.equal(view.payments[0].note, "TrxID 9HX7", "comment kept on payment");
  assert(view.history[0].text.includes("Comment: TrxID 9HX7"), "history labels the comment");
  assert.equal(publicView(q, qShihan).payments[0].note, "TrxID 9HX7",
    "receiver sees comment while confirming");
  // Backup carries the method, never the numbers
  const backupJson = buildBackupJson(q, qShouvik.id);
  assert(backupJson.includes('"method": "bkash"'), "backup keeps method");
  assert(!backupJson.includes("01712345678"), "backup never includes numbers");
  assert(buildBackupCsv(q, qShouvik.id).includes("bKash"), "Excel backup shows method");
  assert(!buildBackupCsv(q, qShouvik.id).includes("01712345678"), "Excel backup has no numbers");
  // Clearing both numbers works
  applyAction(q, qShihan.id, "savePaymentNumbers", { bkashNumber: "", nagadNumber: "", password: "secret1" }, SETUP);
  assert.equal(publicView(q, qShouvik).members.find((m) => m.id === qShihan.id).bkashNumber, null);
  ok("bKash/Nagad: password-gated add/edit, save+clean, validation, same-flat only visibility, method on payment/history/backup, numbers never in backup");

// Payment comment: long how/when text kept up to 160 chars, empty stays empty
{
  const c = seedState();
  const [cShouvik, cShihan] = c.groups[0].members;
  applyAction(c, cShihan.id, "addExpense", { product: "Rice", price: 400, date: "2027-01-01" }, SETUP);
  const longComment = "Paid by bKash at night after dinner. " + "x".repeat(200);
  applyAction(c, cShouvik.id, "recordPayment",
    { toId: cShihan.id, amount: 500, method: "bkash", note: longComment }, SETUP);
  assert.equal(c.groups[0].payments[0].note.length, 160, "comment capped at 160");
  assert(c.groups[0].history[0].text.includes("Comment: Paid by bKash at night"),
    "history shows how/when comment");
  assert(buildBackupCsv(c, cShouvik.id).includes("Comment"), "Excel header says Comment");
  ok("payment comment: how/when + TrxID, receiver/history/backup, 160 cap");
}
}

// Bangla digits: shown everywhere in bn, English in en; typing either works
{
  assert.equal(toBanglaDigits("৳1,230.50"), "৳১,২৩০.৫০");
  assert.equal(toEnglishDigits("০১৭১২৩৪৫৬৭৮"), "01712345678");
  assert.equal(localizeDigits("en", 1230), "1230");
  assert.equal(translate("bn", "{count} purchases", { count: 12 }), "১২টি কেনাকাটা");
  assert.equal(translate("en", "{count} purchases", { count: 12 }), "12 purchases");
  assert(translate("bn", "Give this code to {name}. It works one time only, for 24 hours. He logs in with his email and this code instead of his password.", { name: "Siam" }).includes("২৪ ঘণ্টা"));
  assert.equal(translateServerMessage(
    "Waiting for Siam to confirm he got the money. ৳150 extra will stay as advance.", "bn"),
    "Siam-এর নিশ্চিত করার অপেক্ষায়। ৳১৫০ অতিরিক্ত অগ্রিম থাকবে।");
  assert.equal(translateServerMessage(
    "Your due and ৳150 extra advance are waiting for Siam to confirm. Please wait for the confirmation.", "bn"),
    "আপনার বাকি আর ৳১৫০ অতিরিক্ত অগ্রিম Siam-এর নিশ্চিত করার অপেক্ষায় আছে। অনুগ্রহ করে নিশ্চিত করা পর্যন্ত অপেক্ষা করুন।");
  assert.equal(translateServerMessage("Purchase saved.", "en"), "Purchase saved.");

  const b = seedState();
  const [bShouvik, bShihan, bSiam] = b.groups[0].members;
  b.groups[0].inviteCode = "AB12CD34";
  // Invite code typed with Bangla digits (as shown in Bangla mode) works
  applyAction(b, null, "checkInviteCode", { code: "AB১২CD৩৪" }, SETUP);
  applyAction(b, null, "createAccount",
    { memberId: bShouvik.id, email: "main-admin@example.com", password: "secret1" }, SETUP);
  applyAction(b, null, "createAccount",
    { memberId: bShihan.id, email: "bn@example.com", password: "secret1", code: "ab১২cd৩৪" }, SETUP);
  // Price and payment amount typed with Bangla digits + comma
  applyAction(b, bShihan.id, "addExpense",
    { product: "Rice", price: "১,২৩০.৫০", date: "2026-12-30" }, SETUP);
  assert.equal(b.groups[0].expenses[0].priceCents, 123100, "1230.50 rounds up to whole 1231");
  applyAction(b, bSiam.id, "recordPayment",
    { toId: bShihan.id, amount: "১০০", method: "bkash" }, SETUP);
  assert.equal(b.groups[0].payments[0].amountCents, 10000);
  // Phone number typed with Bangla digits is stored in English digits
  applyAction(b, bShihan.id, "savePaymentNumbers",
    { bkashNumber: "০১৭১২৩৪৫৬৭৮", nagadNumber: "", password: "secret1" }, SETUP);
  assert.equal(publicView(b, bShihan).me.bkashNumber, "01712345678");
  // One-time reset code typed with Bangla digits logs in
  const madeBn = applyAction(b, bShouvik.id, "resetPassword", { id: bShihan.id }, SETUP);
  const loginBn = applyAction(b, null, "login",
    { email: "bn@example.com", password: toBanglaDigits(madeBn.resetCode) }, SETUP);
  assert(loginBn.sessionToken, "reset code with Bangla digits works");
  ok("Bangla digits: amounts/counts/server messages in bn, en unchanged; price, payment, phone, invite and reset codes accept Bangla digits and store English digits");
}

// Manual due-reminder push: only the receiver can remind, only about a
// real current due, at most once an hour per pair. Sender is a mock.
{
  const n = seedState();
  const [nShouvik, nShihan, nSiam] = n.groups[0].members;
  applyAction(n, null, "createAccount",
    { memberId: nShouvik.id, email: "main-admin@example.com", password: "secret1" }, SETUP);
  applyAction(n, null, "createAccount",
    { memberId: nShihan.id, email: "shihan@example.com", password: "secret1", code: n.groups[0].inviteCode }, SETUP);
  applyAction(n, null, "createAccount",
    { memberId: nSiam.id, email: "siam@example.com", password: "secret1", code: n.groups[0].inviteCode }, SETUP);
  const sub = (id) => ({
    endpoint: `https://push.example.com/${id}`,
    keys: {
      p256dh: Buffer.alloc(65, 7).toString("base64url"),
      auth: Buffer.alloc(16, 3).toString("base64url"),
    },
  });
  const sent = [];
  const mockSender = async (subs, payload) => {
    sent.push({ subs, payload });
    return { sent: subs.length, goneEndpoints: [] };
  };
  const throwsAsync = async (fn, part) => {
    try { await fn(); } catch (e) {
      assert(e instanceof AppError && e.message.includes(part),
        `expected "${part}", got "${e.message}"`);
      return;
    }
    assert.fail(`expected error containing "${part}"`);
  };

  // No due yet: even the future receiver cannot remind.
  await throwsAsync(
    () => deliverDueReminder(n, nShouvik.id, nShihan.id, mockSender, { pushAvailable: true }),
    "has no due to you");
  // Shouvik buys ৳400 split by 4: Shihan/Siam/Kamal each owe him ৳100.
  applyAction(n, nShouvik.id, "addExpense",
    { product: "Rice", price: 400, date: "2026-12-30" }, SETUP);
  // Non-receiver cannot remind (Siam is owed nothing by Shihan).
  await throwsAsync(
    () => deliverDueReminder(n, nSiam.id, nShihan.id, mockSender, { pushAvailable: true }),
    "has no due to you");
  // Debtor cannot remind the receiver back; nobody reminds himself.
  await throwsAsync(
    () => deliverDueReminder(n, nShihan.id, nShouvik.id, mockSender, { pushAvailable: true }),
    "has no due to you");
  await throwsAsync(
    () => deliverDueReminder(n, nShouvik.id, nShouvik.id, mockSender, { pushAvailable: true }),
    "only a flatmate who has due money to you");
  // Logged out cannot remind; push not configured is graceful.
  await throwsAsync(
    () => deliverDueReminder(n, null, nShihan.id, mockSender, { pushAvailable: true }),
    "Please log in first");
  await throwsAsync(
    () => deliverDueReminder(n, nShouvik.id, nShihan.id, mockSender, { pushAvailable: false }),
    "not ready yet");
  // Debtor has no device with notifications on: clear message, and
  // the failed try must NOT start the one-hour wait.
  await throwsAsync(
    () => deliverDueReminder(n, nShouvik.id, nShihan.id, mockSender, { pushAvailable: true }),
    "has not turned on notifications yet");
  assert.equal(sent.length, 0, "nothing sent without a subscription");

  // Subscription save: own account only, deduped, validated.
  throws(() => applyAction(n, null, "savePushSubscription", { subscription: sub("x") }, SETUP),
    "Please log in first");
  throws(() => applyAction(n, nShihan.id, "savePushSubscription",
    { subscription: { endpoint: "http://insecure.example.com/x", keys: sub("x").keys } }, SETUP),
    "could not be turned on");
  applyAction(n, nShihan.id, "savePushSubscription", { subscription: sub("shihan-phone") }, SETUP);
  applyAction(n, nShihan.id, "savePushSubscription", { subscription: sub("shihan-phone") }, SETUP);
  const shihanAccount = n.accounts.find((a) => a.email === "shihan@example.com");
  assert.equal(shihanAccount.pushSubscriptions.length, 1, "same device deduped");
  // Another account cannot remove Shihan's subscription.
  applyAction(n, nSiam.id, "removePushSubscription",
    { endpoint: sub("shihan-phone").endpoint }, SETUP);
  assert.equal(shihanAccount.pushSubscriptions.length, 1,
    "remove by another account removes nothing");
  // Subscriptions never leak into the public view or a backup.
  assert(!JSON.stringify(publicView(n, nShouvik)).includes("push.example.com"));
  assert(!buildBackupJson(n, nShouvik.id).includes("push.example.com"));
  assert.equal(publicView(n, nShouvik, { vapidPublicKey: "PUBKEY" }).pushPublicKey, "PUBKEY");
  assert.equal(publicView(n, nShouvik).pushPublicKey, null);
  assert(!("pushPublicKey" in publicView(n, null)), "logged-out view stays minimal");

  // Happy path: receiver reminds, mock sender gets debtor's device
  // and an easy Bangla body with the current due + flat name.
  const t0 = new Date("2026-12-30T10:00:00Z");
  const res = await deliverDueReminder(n, nShouvik.id, nShihan.id, mockSender,
    { pushAvailable: true, now: t0 });
  assert.equal(res.message, "Reminder sent to Shihan.");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].subs.length, 1);
  assert.equal(sent[0].subs[0].endpoint, sub("shihan-phone").endpoint);
  assert.equal(sent[0].payload.title, "বাকি টাকা · Flat Manager");
  assert(sent[0].payload.body.includes("Shouvik তোমার কাছে ৳১০০ পাবে"),
    `Bangla body with due: ${sent[0].payload.body}`);
  assert(sent[0].payload.body.includes("ট্যাপ করে বাকি পেজে দেখো"),
    "body says tap to open Due");
  assert(sent[0].payload.body.includes(n.groups[0].name), "flat name in body");
  assert.equal(sent[0].payload.url, "/?section=due");
  // Rate limit: same pair again within the hour is refused...
  await throwsAsync(
    () => deliverDueReminder(n, nShouvik.id, nShihan.id, mockSender,
      { pushAvailable: true, now: new Date(t0.getTime() + 30 * 60000) }),
    "Please wait");
  assert.equal(sent.length, 1, "rate-limited remind sends nothing");
  // ...but a different debtor pair is fine, and after an hour so is this pair.
  applyAction(n, nSiam.id, "savePushSubscription", { subscription: sub("siam-phone") }, SETUP);
  await deliverDueReminder(n, nShouvik.id, nSiam.id, mockSender,
    { pushAvailable: true, now: new Date(t0.getTime() + 30 * 60000) });
  await deliverDueReminder(n, nShouvik.id, nShihan.id, mockSender,
    { pushAvailable: true, now: new Date(t0.getTime() + 61 * 60000) });
  assert.equal(sent.length, 3);

  // Dead device (404/410): subscription pruned, wait undone.
  const goneSender = async (subs) => ({ sent: 0, goneEndpoints: subs.map((s) => s.endpoint) });
  await throwsAsync(
    () => deliverDueReminder(n, nShouvik.id, nShihan.id, goneSender,
      { pushAvailable: true, now: new Date(t0.getTime() + 122 * 60000) }),
    "could not be sent");
  assert.equal(shihanAccount.pushSubscriptions.length, 0, "dead subscription pruned");
  await throwsAsync(
    () => deliverDueReminder(n, nShouvik.id, nShihan.id, mockSender,
      { pushAvailable: true, now: new Date(t0.getTime() + 123 * 60000) }),
    "has not turned on notifications yet");

  // Countdown: server exposes MY cooldown per pair in the view, so
  // refresh / another device shows the same live countdown.
  applyAction(n, nSiam.id, "savePushSubscription", { subscription: sub("siam-phone2") }, SETUP);
  const sentAt = Date.now();
  await deliverDueReminder(n, nShouvik.id, nSiam.id, mockSender,
    { pushAvailable: true, now: new Date(sentAt) });
  const myView = publicView(n, nShouvik, { vapidPublicKey: "PUBKEY" });
  const cd = myView.remindCooldowns.find((r) => r.debtorMemberId === nSiam.id);
  assert(cd, "cooldown exposed to receiver");
  assert(Math.abs(new Date(cd.until).getTime() - (sentAt + 3600000)) < 1000,
    "cooldown ends exactly 1 hour after sending");
  assert(myView.serverNow, "serverNow exposed for clock correction");
  assert.equal(publicView(n, nSiam).remindCooldowns.length, 0,
    "debtor does not see receiver cooldown");
  assert(!("remindCooldowns" in publicView(n, null)), "logged-out view has no cooldowns");

  // Own remove works; same endpoint saved by another account moves.
  applyAction(n, nShihan.id, "savePushSubscription", { subscription: sub("shared") }, SETUP);
  applyAction(n, nSiam.id, "savePushSubscription", { subscription: sub("shared") }, SETUP);
  assert(!shihanAccount.pushSubscriptions.some((s) => s.endpoint === sub("shared").endpoint),
    "shared device endpoint moves to the new account");
  const siamAccount = n.accounts.find((a) => a.email === "siam@example.com");
  applyAction(n, nSiam.id, "removePushSubscription",
    { endpoint: sub("shared").endpoint }, SETUP);
  assert(!siamAccount.pushSubscriptions.some((s) => s.endpoint === sub("shared").endpoint),
    "own remove works");
  // prepareRemind alone also enforces everything (route path).
  throws(() => prepareRemind(n, nSiam.id, nShihan.id, { pushAvailable: true }),
    "has no due to you");
  // Server messages translate to Bangla.
  assert.equal(translateServerMessage("Reminder sent to Shihan.", "bn"),
    "Shihan-কে মনে করিয়ে দেওয়া হয়েছে।");
  assert(translateServerMessage(
    "Shihan has not turned on notifications yet. Ask Shihan to turn it on in More → Your account.", "bn")
    .includes("নোটিফিকেশন চালু করেনি"));
  assert(translateServerMessage(
    "Please wait. You reminded Shihan a short time ago. You can remind again in 30 minutes.", "bn")
    .includes("৩০ মিনিট"));
  // Payment-confirm reminder: payer of a waiting payment reminds
  // the receiver to confirm. Shihan pays Shouvik ৳60 (waiting).
  applyAction(n, nShouvik.id, "savePushSubscription", { subscription: sub("shouvik-phone") }, SETUP);
  applyAction(n, nShihan.id, "recordPayment", { toId: nShouvik.id, amount: 60 }, SETUP);
  const waitingPay = n.groups[0].payments.find((x) => x.status === "waiting");
  assert(waitingPay, "waiting payment exists");
  // Receiver / third person / logged out cannot confirm-remind.
  await throwsAsync(
    () => deliverConfirmReminder(n, nShouvik.id, waitingPay.id, mockSender, { pushAvailable: true }),
    "your own waiting payment");
  await throwsAsync(
    () => deliverConfirmReminder(n, nSiam.id, waitingPay.id, mockSender, { pushAvailable: true }),
    "your own waiting payment");
  await throwsAsync(
    () => deliverConfirmReminder(n, null, waitingPay.id, mockSender, { pushAvailable: true }),
    "log in");
  await throwsAsync(
    () => deliverConfirmReminder(n, nShihan.id, "nope", mockSender, { pushAvailable: true }),
    "your own waiting payment");
  const beforeConfirm = sent.length;
  const cres = await deliverConfirmReminder(n, nShihan.id, waitingPay.id, mockSender,
    { pushAvailable: true, now: new Date() });
  assert.equal(cres.message, "Reminder sent to Shouvik.");
  assert.equal(sent.length, beforeConfirm + 1);
  assert.equal(sent[sent.length - 1].payload.title, "পেমেন্ট নিশ্চিত করুন · Flat Manager");
  assert(sent[sent.length - 1].payload.body.includes("Shihan ৳৬০ দিয়েছে। ট্যাপ করে confirm করুন।"),
    `confirm body: ${sent[sent.length - 1].payload.body}`);
  assert.equal(sent[sent.length - 1].payload.url, "/?section=due");
  // Cooldown: same payment again within the hour refused; view shows it.
  await throwsAsync(
    () => deliverConfirmReminder(n, nShihan.id, waitingPay.id, mockSender, { pushAvailable: true }),
    "Please wait");
  const payerView = publicView(n, nShihan, { vapidPublicKey: "PUBKEY" });
  assert(payerView.confirmCooldowns.some((r) => r.paymentId === waitingPay.id),
    "confirm cooldown exposed to payer");
  assert.equal(publicView(n, nShouvik).confirmCooldowns.length, 0,
    "receiver does not see payer confirm cooldown");
  // Once confirmed, no more confirm reminders for that payment.
  applyAction(n, nShouvik.id, "decidePayment", { id: waitingPay.id, confirm: true }, SETUP);
  await throwsAsync(
    () => deliverConfirmReminder(n, nShihan.id, waitingPay.id, mockSender,
      { pushAvailable: true, now: new Date(Date.now() + 2 * 3600000) }),
    "your own waiting payment");
  ok("due reminder push: receiver-only, real due, 1/hour per pair, own-account subscriptions, dead-device pruning, Bangla body/toasts");
  ok("confirm reminder push: payer-only waiting payment, Bangla body, 1/hour per payment, countdown in view");
}


// Manager mode: OFF = simple member view for managers too. Manager
// powers need managerMode:true in the request; own actions still work.
{
  const m = seedState();
  const flat = m.groups[0];
  const byName = (n) => flat.members.find((x) => x.name === n);
  const shouvik = byName("Shouvik"), shihan = byName("Shihan"), siam = byName("Siam");
  applyAction(m, null, "createAccount",
    { mainManager: true, email: "main-admin@example.com", password: "secret1" }, SETUP);
  const off = (actor, action, args = {}) =>
    applyActionRaw(m, actor.id, action, args, SETUP); // no managerMode = OFF
  const on = (actor, action, args = {}) =>
    applyActionRaw(m, actor.id, action, { ...args, managerMode: true }, SETUP);

  // Shihan buys; Shouvik (main manager) with mode OFF cannot touch it.
  const exp = on(shihan, "addExpense",
    { product: "Rice", price: "300", payerId: shihan.id });
  const rice = flat.expenses[0];
  throws(() => off(shouvik, "editExpense",
    { id: rice.id, product: "Rice", price: "310" }), "Manager mode is off");
  throws(() => off(shouvik, "deleteExpense", { id: rice.id }),
    "Manager mode is off");
  // Payer selector blocked OFF, works ON.
  throws(() => off(shouvik, "addExpense",
    { product: "Oil", price: "100", payerId: siam.id }), "Manager mode is off");
  on(shouvik, "addExpense", { product: "Oil", price: "100", payerId: siam.id });
  // Own purchase edit/delete still work OFF.
  on(shouvik, "addExpense", { product: "Egg", price: "60" });
  const egg = flat.expenses.find((e) => e.product === "Egg");
  off(shouvik, "editExpense", { id: egg.id, product: "Egg", price: "70" });
  off(shouvik, "deleteExpense", { id: egg.id, password: "secret1" });
  // Member management, invite code, rename, reset code: OFF blocked.
  throws(() => off(shouvik, "setAdminRole",
    { id: shihan.id, makeAdmin: true, password: "secret1" }), "Manager mode is off");
  throws(() => off(shouvik, "removeMember", { id: siam.id }), "Manager mode is off");
  throws(() => off(shouvik, "newInviteCode"), "Manager mode is off");
  throws(() => off(shouvik, "renameFlat", { name: "New Flat" }), "Manager mode is off");
  throws(() => off(shouvik, "resetPassword", { id: shihan.id }), "Manager mode is off");
  // Backup download/restore check: OFF blocked, ON works.
  throws(() => buildBackupJsonRaw(m, shouvik.id), "Manager mode is off");
  throws(() => buildBackupCsvRaw(m, shouvik.id, { managerMode: false }),
    "Manager mode is off");
  assert(buildBackupJsonRaw(m, shouvik.id, { managerMode: true })
    .includes("Flat Manager"));
  throws(() => off(shouvik, "checkBackup", { backup: "{}" }), "Manager mode is off");
  // ON: manager powers work.
  on(shouvik, "renameFlat", { name: "Shouvik's flat" });
  on(shouvik, "editExpense", { id: rice.id, product: "Rice", price: "300" });
  on(shouvik, "setAdminRole",
    { id: shihan.id, makeAdmin: true, password: "secret1" });
  // A normal manager with mode OFF is also just a member.
  throws(() => off(shihan, "newInviteCode"), "Manager mode is off");
  on(shihan, "newInviteCode");
  // Bangla wording for the toggle + server message.
  assert.equal(translate("bn", "Manager mode"), "ম্যানেজার মোড");
  assert(translateServerMessage(
    "Manager mode is off. Turn on Manager mode in More first.", "bn")
    .includes("ম্যানেজার মোড বন্ধ"));
  ok("manager mode: OFF blocks manager powers server-side, own actions work, ON restores powers");
}


// Personal total expense: only own shares count
{
  const q = seedState();
  const [a, b, c, d] = q.groups[0].members;
  applyAction(q, null, "createAccount",
    { memberId: a.id, email: "main-admin@example.com", password: "secret1" }, SETUP);
  applyAction(q, a.id, "removeMember", { id: d.id }, SETUP); // now exactly 3 members
  const flat = q.groups[0];
  assert.equal(flat.members.filter((m) => m.active).length, 3);

  // Confirmed example: 1000 split between 2 of 3 -> +500, +500, +0
  applyAction(q, a.id, "addExpense",
    { product: "Chicken", price: 1000, date: "2026-12-30", participantIds: [a.id, b.id] }, SETUP);
  assert.equal(memberTotalShareCents(flat, a.id), 50000);
  assert.equal(memberTotalShareCents(flat, b.id), 50000);
  assert.equal(memberTotalShareCents(flat, c.id), 0, "third member total unchanged");
  let view = publicView(q, c);
  assert.equal(view.myTotalSpentCents, 0, "viewer outside split sees 0 personal total");
  assert.equal(view.flatTotalSpentCents, 0,
    "viewer outside split: flat total excludes it too");
  assert.deepEqual(view.members.filter((m) => m.active).map((m) => m.totalShareCents),
    [50000, 50000, 0]);
  // Balances/dues unchanged, already participant-based
  let bal = balances(flat);
  assert.equal(bal.get(a.id), 50000); assert.equal(bal.get(b.id), -50000);
  assert.equal(bal.get(c.id), 0);
  assert.deepEqual(whoWillPayWhom(flat).map((x) => [x.fromId, x.toId, x.amountCents]),
    [[b.id, a.id, 50000]]);

  // All-split: 900 between all 3 -> +300 each
  applyAction(q, c.id, "addExpense", { product: "Rice", price: 900, date: "2026-12-30" }, SETUP);
  assert.deepEqual([a, b, c].map((m) => memberTotalShareCents(flat, m.id)),
    [80000, 80000, 30000]);
  view = publicView(q, a);
  assert.equal(view.myTotalSpentCents, 80000, "own = 500 + 300 shares");
  assert.equal(view.flatTotalSpentCents, 190000,
    "flat total = full 1000 + 900 he is part of");
  // Extra 500 purchase he is NOT in changes neither total
  applyAction(q, b.id, "addExpense",
    { product: "Snacks", price: 500, date: "2026-12-30", participantIds: [b.id, c.id] }, SETUP);
  view = publicView(q, a);
  assert.equal(view.myTotalSpentCents, 80000, "not-in purchase: own unchanged");
  assert.equal(view.flatTotalSpentCents, 190000, "not-in purchase: flat total unchanged");
  const viewB = publicView(q, b);
  assert.equal(viewB.myTotalSpentCents, 105000);
  assert.equal(viewB.flatTotalSpentCents, 240000, "participant sees its full amount");
  applyAction(q, a.id, "deleteExpense",
    { id: flat.expenses.find((e) => e.product === "Snacks").id }, SETUP);

  // Payer not a participant: c pays 400 split a+b -> a,b +200; c total unchanged
  applyAction(q, a.id, "addExpense",
    { product: "Oil", price: 400, date: "2026-12-30", payerId: c.id, participantIds: [a.id, b.id] }, SETUP);
  assert.deepEqual([a, b, c].map((m) => memberTotalShareCents(flat, m.id)),
    [100000, 100000, 30000], "payer outside split adds nothing to own total");
  bal = balances(flat);
  assert.equal(bal.get(a.id), 0); assert.equal(bal.get(b.id), -100000);
  assert.equal(bal.get(c.id), 100000);
  // Dues are direct pair-by-pair debts (never rerouted through a
  // third person), so a's net 0 still shows as receive 500 from b
  // and pay 500 to c; b pays 500 to a and 500 to c.
  assert.deepEqual(whoWillPayWhom(flat).map((x) => [x.fromId, x.toId, x.amountCents]),
    [[a.id, c.id, 50000], [b.id, a.id, 50000], [b.id, c.id, 50000]]);
  // Bangla labels for the personal total
  assert.equal(translate("bn", "Flat total spent (all time)"), "ফ্ল্যাটের মোট খরচ (সব সময়)");
  assert.equal(translate("bn", "Your share {amount}", { amount: "৳৫০০" }), "আপনার ভাগ ৳৫০০");
  assert.equal(
    translate("bn", "Your total spent {amount}. Only purchases you are part of.", { amount: "৳৮০০" }),
    "আপনার মোট খরচ ৳৮০০। শুধু যেসব কেনাকাটায় আপনি আছেন।");
  assert.equal(translate("bn", "Flat total this month"), "এই মাসে ফ্ল্যাটের মোট");
  ok("personal total: 2-of-3 split +500/+500/+0, all-split, payer-not-participant, dues unchanged");
}

// Whole taka money: .50 up, below down, everywhere
{
  assert.equal(roundTakaCents(77238), 77200);
  assert.equal(roundTakaCents(77250), 77300);
  assert.equal(roundTakaCents(77249), 77200);
  assert.equal(money(77238), "৳772");
  assert.equal(money(77250), "৳773");
  assert.equal(money(123456), "৳1,235");
  // Shares are whole taka and add up to the price exactly
  assert.deepEqual(splitShares(10000, ["a", "b", "c"]).map((x) => x.shareCents),
    [3400, 3300, 3300]);
  assert.deepEqual(splitShares(99000, ["a", "b", "c", "d"]).map((x) => x.shareCents),
    [24800, 24800, 24700, 24700]);

  const q = seedState();
  const [a, b, c, d] = q.groups[0].members;
  applyAction(q, null, "createAccount",
    { memberId: a.id, email: "main-admin@example.com", password: "secret1" }, SETUP);
  applyAction(q, null, "createAccount",
    { memberId: b.id, email: "whole@example.com", password: "secret1", code: q.groups[0].inviteCode }, SETUP);
  // New purchase price rounds; history shows whole taka + share range
  applyAction(q, a.id, "addExpense",
    { product: "Chicken", price: "772.38", date: "2026-12-30", participantIds: [a.id, b.id, c.id] }, SETUP);
  let flat = q.groups[0];
  assert.equal(flat.expenses[0].priceCents, 77200, "772.38 saved as 772");
  assert.deepEqual(flat.expenses[0].shares.map((x) => x.shareCents), [25800, 25700, 25700]);
  assert(flat.history[0].text.includes("৳772"), flat.history[0].text);
  assert(flat.history[0].text.includes("Each person pays ৳257–৳258."), flat.history[0].text);
  assert(!/৳[0-9,]+\.[0-9]/.test(flat.history[0].text), "no poisha in history");
  // Edit price .50 rounds up
  applyAction(q, a.id, "editExpense",
    { id: flat.expenses[0].id, product: "Chicken", price: "772.50", date: "2026-12-30", participantIds: [a.id, b.id, c.id] }, SETUP);
  assert.equal(flat.expenses[0].priceCents, 77300, "772.50 saved as 773");
  assert.equal(flat.expenses[0].shares.reduce((x, y) => x + y.shareCents, 0), 77300);
  // Payment amount rounds too, and paying the shown due clears it fully
  const dueLine = whoWillPayWhom(flat).find((x) => x.fromId === b.id && x.toId === a.id);
  assert.equal(dueLine.amountCents % 100, 0, "due is whole taka");
  applyAction(q, b.id, "recordPayment",
    { toId: a.id, amount: String(dueLine.payableCents / 100), method: "cash" }, SETUP);
  applyAction(q, a.id, "decidePayment", { id: flat.payments[0].id, confirm: true }, SETUP);
  assert.equal(balances(flat).get(b.id), 0, "paying shown due leaves no tiny leftover");
  assert(!whoWillPayWhom(flat).some((x) => x.fromId === b.id), "no leftover due line");

  // Old fractional data migrates once: price/shares/payment/history whole,
  // and the rounded due payment then clears it with nothing left over.
  const old = seedState();
  const [oa, ob] = old.groups[0].members;
  delete old.wholeTakaEpoch;
  old.groups[0].expenses.push({
    id: "old1", product: "Rice", priceCents: 154476, payerId: oa.id,
    shares: [{ memberId: oa.id, shareCents: 77238 }, { memberId: ob.id, shareCents: 77238 }],
    participants: [oa.id, ob.id], date: "2026-12-29", addedBy: oa.id,
    createdAt: "2026-12-29T10:00:00.000Z", updatedAt: "2026-12-29T10:00:00.000Z",
  });
  old.groups[0].history.push({ id: "oh1", actorId: oa.id, createdAt: "2026-12-29T10:00:00.000Z",
    text: "Shouvik added Rice ৳1,544.76 (paid by Shouvik). Each person pays ৳772.38." });
  assert.equal(migrateWholeTaka(old), true);
  assert.equal(old.wholeTakaEpoch, WHOLE_TAKA_EPOCH);
  const oflat = old.groups[0];
  assert.equal(oflat.expenses[0].priceCents, 154500, "1544.76 -> 1545");
  assert.deepEqual(oflat.expenses[0].shares.map((x) => x.shareCents), [77300, 77200]);
  assert(oflat.history[0].text.includes("৳1,545"), oflat.history[0].text);
  assert(oflat.history[0].text.includes("৳772"), oflat.history[0].text);
  assert.equal(migrateWholeTaka(old), false, "migration runs once only");
  const odue = whoWillPayWhom(oflat).find((x) => x.fromId === ob.id);
  assert.equal(odue.amountCents, 77200, "old 772.38 due is now whole 772");
  // Reminder body shows whole taka in Bangla digits
  applyAction(old, null, "createAccount",
    { memberId: oa.id, email: "main-admin@example.com", password: "secret1" }, SETUP);
  applyAction(old, null, "createAccount",
    { memberId: ob.id, email: "oldb@example.com", password: "secret1", code: old.groups[0].inviteCode }, SETUP);
  applyAction(old, ob.id, "savePushSubscription", { subscription: {
    endpoint: "https://push.example.com/whole",
    keys: { p256dh: Buffer.alloc(65, 4).toString("base64url"),
            auth: Buffer.alloc(16, 5).toString("base64url") },
  } }, SETUP);
  const job = prepareRemind(old, oa.id, ob.id, { pushAvailable: true });
  assert(job.payload.body.includes("৳৭৭২"), job.payload.body);
  assert(!job.payload.body.includes("."), "no decimal in notification: " + job.payload.body);
  ok("whole taka: .50 up/below down, whole shares sum to price, old fractional due migrates and clears fully, history/notification whole");
}

// Leave a flat / delete a flat (dots menu in More -> Your flats).
// The flat he is entered in now can never be removed; only other
// flats can, after switching away from them.
{
  const s = seedState();
  const [main, shihan, siam, kamal] = s.groups[0].members;
  const flatA = s.groups[0];
  applyAction(s, null, "createAccount",
    { memberId: main.id, email: "main-admin@example.com", password: "secret1" }, SETUP);
  const shihanLogin = applyAction(s, null, "createAccount",
    { memberId: shihan.id, email: "leave-shihan@example.com", password: "secret1", code: flatA.inviteCode }, SETUP);
  applyAction(s, null, "createAccount",
    { memberId: siam.id, email: "leave-siam@example.com", password: "secret1", code: flatA.inviteCode }, SETUP);
  // Shihan also joins a second flat with the same account
  applyAction(s, null, "createFlat",
    { flatName: "Second Mess", name: "Arif", email: "leave-arif@example.com", password: "secret1" }, SETUP);
  const flatB = s.groups[1];
  const arif = flatB.members[0];
  applyAction(s, shihan.id, "joinAnotherFlat", { code: flatB.inviteCode }, SETUP);
  const shihanB = flatB.members.find((m) => m.name === "Shihan");
  applyAction(s, shihan.id, "addExpense", { product: "Rice A", price: 400, date: "2026-12-30" }, SETUP);
  applyAction(s, main.id, "addExpense", { product: "Oil A", price: 300, date: "2026-12-30" }, SETUP);

  // The flat he is in now cannot be left/deleted (server-enforced)
  throws(() => applyAction(s, main.id, "leaveFlat", {}, SETUP),
    "Switch to another flat first");
  throws(() => applyAction(s, shihan.id, "leaveFlat", { flatId: flatA.id }, SETUP),
    "Switch to another flat first");
  throws(() => applyAction(s, arif.id, "deleteFlat",
    { flatId: flatB.id, password: "secret1" }, SETUP), "Switch to another flat first");
  // Not in that flat: cannot leave/delete it
  throws(() => applyAction(s, siam.id, "leaveFlat", { flatId: flatB.id }, SETUP),
    "not in that flat");
  throws(() => applyAction(s, siam.id, "deleteFlat", { flatId: flatB.id, password: "secret1" }, SETUP),
    "not in that flat");

  // Manager removes another flat, even with Manager mode OFF (own
  // action): switch to flat B first, then remove flat A; he stays
  // entered in flat B and his account stays.
  applyAction(s, main.id, "setAdminRole", { id: siam.id, makeAdmin: true, password: "secret1" }, SETUP);
  applyAction(s, siam.id, "joinAnotherFlat", { code: flatB.inviteCode }, SETUP);
  const siamB = flatB.members.find((m) => m.name === "Siam");
  const siamSwitch = applyAction(s, siam.id, "switchFlat", { flatId: flatB.id }, SETUP);
  const siamLeft = applyActionRaw(s, siamB.id, "leaveFlat",
    { flatId: flatA.id, managerMode: false, password: "secret1" },
    { ...SETUP, sessionToken: siamSwitch.sessionToken });
  assert(!flatA.members.some((m) => m.id === siam.id), "manager removed flat A");
  assert.equal(memberForToken(s, siamLeft.sessionToken)?.id, siamB.id,
    "session stays in the flat he is in now");
  assert.equal(publicView(s, memberForToken(s, siamLeft.sessionToken)).flatName, "Second Mess");
  assert(s.accounts.some((a) => a.email === "leave-siam@example.com"), "account stays");

  // Member removes one of two flats: switch to B, remove A. Data
  // there deleted, other flat stays, session stays in B. A member
  // still cannot delete a flat he is not main manager of.
  const shihanSwitch = applyAction(s, shihan.id, "switchFlat", { flatId: flatB.id },
    { ...SETUP, sessionToken: shihanLogin.sessionToken });
  throws(() => applyAction(s, shihanB.id, "deleteFlat",
    { flatId: flatA.id, password: "secret1" }, SETUP),
    "Only the main manager can delete");
  const shihanLeft = applyAction(s, shihanB.id, "leaveFlat", { flatId: flatA.id },
    { ...SETUP, sessionToken: shihanSwitch.sessionToken });
  assert(!flatA.members.some((m) => m.name === "Shihan"), "gone from flat A");
  assert.deepEqual(flatA.expenses.map((e) => e.product), ["Oil A"],
    "his purchase deleted, remaining purchase re-split");
  assert.equal(flatA.expenses[0].shares.reduce((a, x) => a + x.shareCents, 0), 30000);
  assert(flatB.members.some((m) => m.id === shihanB.id), "other flat stays");
  assert.equal(memberForToken(s, shihanLeft.sessionToken)?.id, shihanB.id,
    "session stays in flat B");
  assert(s.accounts.some((a) => a.email === "leave-shihan@example.com"), "account stays");

  // Main manager cannot leave his own flat even from another flat;
  // delete gates: Manager mode OFF blocks, wrong password blocks.
  // Arif makes a third flat and switches into it first.
  const arifFlatC = applyAction(s, arif.id, "createFlat", { flatName: "Arif Flat" }, SETUP);
  const flatC = s.groups.find((g) => g.name === "Arif Flat");
  const arifC = flatC.members[0];
  throws(() => applyAction(s, arifC.id, "leaveFlat", { flatId: flatB.id }, SETUP),
    "main manager");
  throws(() => applyActionRaw(s, arifC.id, "deleteFlat",
    { flatId: flatB.id, managerMode: false, password: "secret1" }, SETUP),
    "Manager mode is off");
  throws(() => applyAction(s, arifC.id, "deleteFlat",
    { flatId: flatB.id, password: "wrong-pass" }, SETUP), "Wrong password");
  assert(s.groups.some((g) => g.id === flatB.id), "flat not deleted by blocked tries");
  // Main manager + Manager mode + password deletes the other flat
  // for everyone; accounts stay, Arif stays in flat C, Shihan and
  // Siam (in flat B, no other flat) land on create/join.
  const deleted = applyAction(s, arifC.id, "deleteFlat",
    { flatId: flatB.id, password: "secret1" },
    { ...SETUP, sessionToken: arifFlatC.sessionToken });
  assert(!s.groups.some((g) => g.id === flatB.id), "flat deleted");
  assert.equal(memberForToken(s, deleted.sessionToken)?.id, arifC.id,
    "session stays in the flat he is in now");
  assert.equal(accountForToken(s, shihanLeft.sessionToken)?.email, "leave-shihan@example.com",
    "flatmate session becomes no-flat, account stays");
  assert.equal(publicView(s, null,
    { account: accountForToken(s, shihanLeft.sessionToken) }).noFlat, true);
  assert(s.accounts.some((a) => a.email === "leave-shihan@example.com"));
  // Join another flat from no-flat with invite code, same account
  const rejoined = applyAction(s, null, "joinAnotherFlat",
    { code: flatA.inviteCode },
    { ...SETUP, accountId: accountForToken(s, shihanLeft.sessionToken).id,
      sessionToken: shihanLeft.sessionToken });
  assert.equal(publicView(s, memberForToken(s, rejoined.sessionToken)).flatName, "Shouvik's flat");
  ok("leave/delete flat: current flat cannot be removed (switch first, server-enforced), other flats removed via dots menu, member+manager leave (Manager mode off ok), main cannot leave, delete needs main+Manager mode+password, session stays in current flat, account/other flats stay");
}

// Invite link: same one-time code in ?invite=CODE. Checking the
// link does not burn it; joining through it burns it and a new
// code/link is made; a used or wrong link gets the easy link error.
{
  const q = seedState();
  const linkCode = q.groups[0].inviteCode;
  throws(() => applyAction(q, null, "checkInviteCode",
    { code: "WRONG", viaLink: true }, SETUP), "invite link is not working");
  const checked = applyAction(q, null, "checkInviteCode",
    { code: linkCode, viaLink: true }, SETUP);
  assert.deepEqual(checked.joinOptions.map((o) => o.name),
    ["Shihan", "Siam", "Kamal"], "names only after a correct link");
  assert.equal(q.groups[0].inviteCode, linkCode, "checking the link must not burn it");
  // Logged-out join through the link (create account, pick name)
  const joined = applyAction(q, null, "createAccount",
    { memberId: checked.joinOptions[0].id, email: "link@example.com",
      password: "secret1", code: linkCode, viaLink: true }, SETUP);
  assert(memberForToken(q, joined.sessionToken)?.name === "Shihan");
  assert.notEqual(q.groups[0].inviteCode, linkCode,
    "new code/link made after joining through the link");
  // The used link now fails with the link error at check and join
  throws(() => applyAction(q, null, "checkInviteCode",
    { code: linkCode, viaLink: true }, SETUP), "invite link is not working");
  throws(() => applyAction(q, null, "createAccount",
    { memberId: q.groups[0].members[2].id, email: "late@example.com",
      password: "secret1", code: linkCode, viaLink: true }, SETUP),
    "invite link is not working");
  // Logged-in join through a link: an account in another flat
  // opens the link, picks his name and confirms; already-in and
  // the burned link are blocked after that.
  const own = applyAction(q, null, "createFlat",
    { flatName: "Link Flat", name: "Siam", email: "siam-link@example.com",
      password: "secret1" }, SETUP);
  const ownId = memberForToken(q, own.sessionToken).id;
  const freshLink = q.groups[0].inviteCode;
  const loggedCheck = applyAction(q, ownId, "checkInviteCode",
    { code: freshLink, viaLink: true }, SETUP);
  const siamOption = loggedCheck.joinOptions.find((o) => o.name === "Siam");
  assert(siamOption, "his name is offered after a correct link");
  const loggedJoin = applyAction(q, ownId, "joinAnotherFlat",
    { code: freshLink, viaLink: true, memberId: siamOption.id }, SETUP);
  assert.equal(memberForToken(q, loggedJoin.sessionToken)?.name, "Siam");
  assert.notEqual(q.groups[0].inviteCode, freshLink,
    "logged-in join through the link burns it too");
  throws(() => applyAction(q, siamOption.id, "checkInviteCode",
    { code: q.groups[0].inviteCode, viaLink: true }, SETUP),
    "already in this flat");
  ok("invite link: check keeps code, join burns it + new code/link, used/wrong link easy error, already-in blocked");
}

// Reported settlement confusion: Shouvik will pay Siam ৳500
// (waiting for confirmation), Shihan will pay Siam ৳389, then
// Shouvik adds a ৳3,000 purchase split by all flatmates. Siam's
// share must visibly offset Shouvik's due to Siam first — never
// rerouted through Shihan/Kamal by global netting.
for (const memberCount of [3, 4]) {
  const q = seedState();
  const [shouvik, shihan, siam, kamal] = q.groups[0].members;
  applyAction(q, null, "createAccount",
    { memberId: shouvik.id, email: "main-admin@example.com", password: "secret1" }, SETUP);
  if (memberCount === 3)
    applyAction(q, shouvik.id, "removeMember", { id: kamal.id }, SETUP);
  const flat = q.groups[0];
  const lineMap = () => Object.fromEntries(whoWillPayWhom(flat).map((d) =>
    [`${flat.members.find((m) => m.id === d.fromId).name}->${flat.members.find((m) => m.id === d.toId).name}`,
      [d.amountCents / 100, d.waitingCents / 100, d.payableCents / 100]]));
  // Siam paid for Shouvik alone (500) and Shihan alone (389)
  applyAction(q, shouvik.id, "addExpense",
    { product: "For Shouvik", price: 500, date: "2026-12-30", payerId: siam.id, participantIds: [shouvik.id] }, SETUP);
  applyAction(q, shouvik.id, "addExpense",
    { product: "For Shihan", price: 389, date: "2026-12-30", payerId: siam.id, participantIds: [shihan.id] }, SETUP);
  applyAction(q, shouvik.id, "recordPayment", { toId: siam.id, amount: 500 }, SETUP);
  assert.deepEqual(lineMap(), {
    "Shouvik->Siam": [500, 500, 0], // all waiting for confirmation
    "Shihan->Siam": [389, 0, 389],
  }, `${memberCount} members: before lines`);

  applyAction(q, shouvik.id, "addExpense",
    { product: "Demo", price: 3000, date: "2026-12-30" }, SETUP);
  const share = 3000 / memberCount;
  const expected = {
    "Shihan->Shouvik": [share, 0, share],
    "Shihan->Siam": [389, 0, 389], // his own due to Siam untouched
    // Siam's share minus Shouvik's 500 due to him: he now pays
    // Shouvik directly instead of still receiving from others.
    "Siam->Shouvik": [share - 500, 0, share - 500],
  };
  if (memberCount === 4) expected["Kamal->Shouvik"] = [750, 0, 750];
  assert.deepEqual(lineMap(), expected, `${memberCount} members: after lines`);
  assert(!("Shouvik->Siam" in lineMap()), "old due fully offset by Siam's share");
  assert.equal(flat.payments[0].status, "waiting",
    "waiting payment itself is untouched by the new purchase");
  // Pairwise lines still add up to each person's net balance
  const bal = balances(flat);
  for (const m of flat.members) {
    const net = whoWillPayWhom(flat).reduce((sum, d) =>
      sum + (d.toId === m.id ? d.amountCents : 0) - (d.fromId === m.id ? d.amountCents : 0), 0);
    assert.equal(net, bal.get(m.id), `${m.name}: lines net = balance`);
  }
  if (memberCount === 4) {
    // If Siam confirms the waiting ৳500 cash, he has received it,
    // so his full ৳750 share is due to Shouvik again.
    applyAction(q, siam.id, "decidePayment", { id: flat.payments[0].id, confirm: true }, SETUP);
    assert.deepEqual(lineMap()["Siam->Shouvik"], [750, 0, 750],
      "confirmed waiting cash restores Siam's full share due");
  }
}
ok("settlement: 500 waiting + 389 to Siam, then 3000 split all — Siam's share offsets Shouvik's due first (3 and 4 members), no rerouting");

// Voice purchase parsing: Bangla + English + mixed, either UI language
{
  const cases = [
    ["চাল ৫০০ টাকা", "চাল", 500],
    ["চাল পাঁচশো টাকা", "চাল", 500],
    ["rice 500 taka", "Rice", 500],
    ["rice five hundred taka", "Rice", 500],
    ["মুরগি এক হাজার দুইশো পঞ্চাশ টাকা", "মুরগি", 1250],
    ["৫০০ টাকার চাল", "চাল", 500],
    ["তেল সাড়ে তিনশো", "তেল", 350],
    ["ডিম দেড়শো টাকা", "ডিম", 150],
    ["chicken two thousand five hundred", "Chicken", 2500],
    ["আলু পঁচাত্তর টাকা", "আলু", 75],
    ["oil আড়াইশো টাকা", "Oil", 250],
    ["চাল কিনেছি পাঁচ শো টাকা দিয়ে", "চাল", 500],
    ["চাল", "চাল", null],
  ];
  for (const [said, product, price] of cases) {
    const got = parseVoicePurchase(said);
    assert.equal(got.product, product, `voice "${said}" product`);
    assert.equal(got.price, price, `voice "${said}" price`);
  }
}
ok("voice parse: Bangla/English/mixed item+price, number words, fill-only");

// Voice language retry: English UI + Bangla speech (and reverse)
{
  assert.equal(otherVoiceLang("en"), "bn");
  assert.equal(otherVoiceLang("bn"), "en");
  assert.equal(voiceRecognizerLang("bn"), "bn-BD");
  assert.equal(voiceRecognizerLang("en"), "en-US");
  const gibberish = parseVoicePurchase("blah blah blah"); // no price heard
  assert.equal(shouldRetryVoice({ parsed: gibberish, attempt: 0, stopped: false, micBlocked: false }), true,
    "incomplete first listen retries in other language");
  assert.equal(shouldRetryVoice({ parsed: null, attempt: 0, stopped: false, micBlocked: false }), true);
  assert.equal(shouldRetryVoice({ parsed: parseVoicePurchase("rice 500"), attempt: 0, stopped: false, micBlocked: false }), false,
    "complete parse does not retry");
  assert.equal(shouldRetryVoice({ parsed: gibberish, attempt: 1, stopped: false, micBlocked: false }), false,
    "never a third listen");
  assert.equal(shouldRetryVoice({ parsed: gibberish, attempt: 0, stopped: true, micBlocked: false }), false,
    "Stop means no retry");
  assert.equal(shouldRetryVoice({ parsed: gibberish, attempt: 0, stopped: false, micBlocked: true }), false,
    "blocked mic does not retry");
  // retry in Bangla then parses and wins; partial fields merge
  assert.deepEqual(
    mergeVoiceParse(gibberish, parseVoicePurchase("চাল পাঁচশো টাকা")),
    { product: "চাল", price: 500 });
  assert.deepEqual(
    mergeVoiceParse(parseVoicePurchase("চাল"), parseVoicePurchase("five hundred")),
    { product: "চাল", price: 500 });
  assert.deepEqual(
    mergeVoiceParse(parseVoicePurchase("rice 500"), parseVoicePurchase("junk")),
    { product: "Rice", price: 500 });
}
ok("voice language: BN/EN retry once, merge best parse, no retry on stop/blocked");

// Advanced voice: many items one sentence (product + price only)
{
  const items = (said) => parseVoiceCommand(said).items
    .map((it) => [it.product, it.price]);
  assert.deepEqual(items("চাল ৫০০, তেল ২০০, ডিম ১৫০ টাকা"),
    [["চাল", 500], ["তেল", 200], ["ডিম", 150]], "BN multi digits");
  assert.deepEqual(items("চাল পাঁচশো তেল দুইশো ডিম একশো পঞ্চাশ"),
    [["চাল", 500], ["তেল", 200], ["ডিম", 150]], "BN multi words, no commas");
  assert.deepEqual(items("rice 500, oil 200, eggs 150 taka"),
    [["Rice", 500], ["Oil", 200], ["Eggs", 150]], "EN multi");
  assert.deepEqual(items("rice five hundred, oil two hundred"),
    [["Rice", 500], ["Oil", 200]], "EN multi words");
  assert.deepEqual(items("oil আড়াইশো, ডিম দেড়শো"),
    [["Oil", 250], ["ডিম", 150]], "mixed multi");
  assert.deepEqual(items("৫০০ টাকার চাল, ২০০ টাকার তেল"),
    [["চাল", 500], ["তেল", 200]], "price-first multi");
  assert.deepEqual(items("চাল পাঁচশো টাকা"), [["চাল", 500]],
    "single item unchanged");

  // Spoken names never change the split: product + price only.
  assert.deepEqual(items("চাল ৫০০ শুধু আমি আর Siam"),
    [["চাল", 500]], "names after price ignored, item kept");
  assert.deepEqual(items("চাল ৫০০, তেল ২০০ শুধু আমি আর সিয়াম"),
    [["চাল", 500], ["তেল", 200]], "multi items, names ignored");
  assert.deepEqual(items("rice 500 only me and Shihan"),
    [["Rice", 500]], "EN names ignored, item kept");
  assert.equal("splitNames" in parseVoiceCommand("চাল ৫০০ Siam"), false,
    "no split fields on voice command");

  // Retry/merge with commands: complete multi-item, no retry
  const gib = parseVoiceCommand("blah blah");
  assert.equal(shouldRetryVoiceCommand(
    { parsed: gib, attempt: 0, stopped: false, micBlocked: false }), true);
  assert.equal(shouldRetryVoiceCommand(
    { parsed: parseVoiceCommand("চাল ৫০০, তেল ২০০"),
      attempt: 0, stopped: false, micBlocked: false }), false);
  assert.equal(shouldRetryVoiceCommand(
    { parsed: parseVoiceCommand("only me and Shihan"),
      attempt: 0, stopped: false, micBlocked: false }), true,
    "names alone are not a complete command");
  assert.deepEqual(
    mergeVoiceCommand(gib, parseVoiceCommand("চাল ৫০০ শুধু আমি আর Siam"))
      .items.map((it) => [it.product, it.price]), [["চাল", 500]],
    "retry parse wins, names ignored");
}
ok("voice advanced: multi-item sentence BN/EN/mixed, names never set split");


// Regression: manager removal never deletes the account
{
  const s = seedState();
  const mm = applyAction(s, null, "createAccount",
    { mainManager: true, email: "main-admin@example.com", password: "secret1" }, SETUP);
  const boss = memberForToken(s, mm.sessionToken);
  // New user joins by invite link (code + own name), only flat he is in
  const joined = applyAction(s, null, "createAccount",
    { name: "Nabil", email: "nabil@example.com", password: "secret1",
      code: s.groups[0].inviteCode, viaLink: true }, SETUP);
  const nabil = memberForToken(s, joined.sessionToken);
  assert(nabil && nabil.name === "Nabil");
  applyAction(s, boss.id, "removeMember", { id: nabil.id }, SETUP);
  assert(!s.groups[0].members.some((m) => m.id === nabil.id), "membership gone");
  assert(s.accounts.some((a) => a.email === "nabil@example.com"),
    "account preserved after removal from his only flat");
  // Open session becomes no-flat (create/join screen), not logged out
  assert.equal(memberForToken(s, joined.sessionToken), null);
  assert.equal(accountForToken(s, joined.sessionToken)?.email, "nabil@example.com");
  assert.equal(publicView(s, null,
    { account: accountForToken(s, joined.sessionToken) }).noFlat, true);
  // Email + password login still works, lands no-flat, can join again
  const relogin = applyAction(s, null, "login",
    { email: "nabil@example.com", password: "secret1" }, SETUP);
  assert.equal(accountForToken(s, relogin.sessionToken)?.email, "nabil@example.com");
  const rejoined = applyAction(s, null, "joinAnotherFlat",
    { code: s.groups[0].inviteCode, email: "nabil@example.com", password: "secret1" },
    { ...SETUP, sessionToken: relogin.sessionToken });
  const nabil2 = memberForToken(s, rejoined.sessionToken);
  assert(nabil2 && nabil2.name === "Nabil", "removed user can join again with same account");
  // Multi-flat: he creates a second flat, manager removes him from first
  const second = applyAction(s, nabil2.id, "createFlat",
    { flatName: "Nabil Flat" }, { ...SETUP, sessionToken: rejoined.sessionToken });
  const inSecond = memberForToken(s, second.sessionToken);
  const backFirst = applyAction(s, inSecond.id, "switchFlat",
    { flatId: s.groups[0].id }, { ...SETUP, sessionToken: second.sessionToken });
  assert.equal(memberForToken(s, backFirst.sessionToken)?.id, nabil2.id);
  applyAction(s, boss.id, "removeMember", { id: nabil2.id }, SETUP);
  assert(s.accounts.some((a) => a.email === "nabil@example.com"), "account still there");
  const moved = memberForToken(s, backFirst.sessionToken);
  assert(moved && moved.id === inSecond.id, "session moved to his other flat");
  const login2 = applyAction(s, null, "login",
    { email: "nabil@example.com", password: "secret1" }, SETUP);
  assert.equal(publicView(s, memberForToken(s, login2.sessionToken)).flatName, "Nabil Flat");
}
ok("removal keeps account: invite join -> remove -> login works -> no-flat -> rejoin; multi-flat keeps other flat");

// Receipt OCR text -> items + total (sample printed receipts)
{
  const en = parseReceiptText([
    "RAHIM SUPER SHOP", "Uttara, Dhaka", "Phone: 01712345678",
    "Date: 30/12/2026", "----------------",
    "Rice 5kg          550.00",
    "Chicken 1kg x 320   320",
    "Soybean Oil 2L    380.50",
    "Egg 12 pcs @ 12.5   150",
    "----------------",
    "Subtotal         1400.50",
    "VAT 0%               0",
    "Discount            50",
    "Grand Total      1,351.00",
    "Cash             1400",
    "Change             49",
    "Thank you",
  ].join("\n"));
  assert.deepEqual(en.items.map((it) => [it.product, it.price]),
    [["Rice", 550], ["Chicken", 320], ["Soybean Oil", 381], ["Egg", 150]],
    "EN receipt items, qty/unit stripped, decimals rounded");
  assert.equal(en.total, 1351, "grand total kept, cash/change skipped");

  const bn = parseReceiptText([
    "করিম স্টোর", "চাল ৫ কেজি   ৫৫০", "ডিম ১২ পিস   ১৫০",
    "তেল ২০০", "মোট   ৯০০", "নগদ   ১০০০",
  ].join("\n"));
  assert.deepEqual(bn.items.map((it) => [it.product, it.price]),
    [["চাল", 550], ["ডিম", 150], ["তেল", 200]], "BN receipt items");
  assert.equal(bn.total, 900, "BN মোট is the total");

  const totalOnly = parseReceiptText("SOME SHOP\nTotal Tk 750.00\n");
  assert.deepEqual(totalOnly.items, [], "no items parsed");
  assert.equal(totalOnly.total, 750, "total-only receipt");

  const junk = parseReceiptText("hello world\n01712345678\n30/12/2026\n");
  assert.deepEqual(junk, { items: [], total: null }, "junk gives nothing");
}
ok("receipt parse: EN/BN items+total, VAT/cash/header skipped, junk empty");

// Handwritten Bangla note (user's photo, 2026-12-30):
// "পেঁয়াজ, আলু = ১০০#" / "ডিম - ৫০#" plus real OCR misreads of it.
{
  const note = parseReceiptText("পেঁয়াজ, আলু = ১০০#\nডিম - ৫০#");
  assert.deepEqual(note.items.map((it) => [it.product, it.price]),
    [["পেঁয়াজ, আলু", 100], ["ডিম", 50]], "handwritten note = and - separators, # taka");
  const misread = parseReceiptText("পেয়াঙ্, আনু - ১০০/\nডিম - ত০");
  assert.deepEqual(misread.items.map((it) => [it.product, it.price]),
    [["পেঁয়াজ, আলু", 100], ["ডিম", 50]], "OCR misreads fuzzy-fixed, ত০ -> ৫০");
  const misread2 = parseReceiptText("প্যয়োড্‌ আবু | ১০০/\nভ্ম - ড০");
  assert.deepEqual(misread2.items.map((it) => [it.product, it.price]),
    [["পেঁয়াজ আলু", 100], ["ডিম", 50]], "second OCR pass misreads fixed");
}
ok("receipt parse: handwritten Bangla note, separators, fuzzy names");

// Strict gate: non-receipt photos (certificate etc.) create nothing.
{
  const cert = parseReceiptText([
    "Daffodil International University",
    "Certificate of Achievement",
    "This is to certify that Shouvik Dhali has successfully",
    "completed the Bachelor of Science in Computer Science",
    "Awarded on 30 December 2026",
    "CGPA 3.25",
    "Roll No 123456",
    "Department of Computer Science and Engineering 2022",
    "Session 2022-2026",
  ].join("\n"));
  assert.deepEqual(cert, { items: [], total: null }, "certificate creates no items");
  const certBn = parseReceiptText(
    "ঢাকা বিশ্ববিদ্যালয়\nসনদপত্র\nপরীক্ষায় উত্তীর্ণ ২০২৬\nমোট নম্বর ৮৫০");
  assert.deepEqual(certBn.items, [], "Bangla certificate creates no items");
  const sentence = parseReceiptText(
    "The quick brown fox jumps over the lazy dog 500\nMeeting at Dhaka 2026\nPage 42");
  assert.deepEqual(sentence.items, [], "long sentences / years / pages rejected");
  // Real items still pass: unknown short name, year-sized price with Tk.
  const real = parseReceiptText("Detergent Powder 250\nচাল Tk 2026\nডিম - ৫০#");
  assert.deepEqual(real.items.map((it) => [it.product, it.price]),
    [["Detergent Powder", 250], ["চাল", 2026], ["ডিম", 50]],
    "short items and clear year-sized price still pass");
}
ok("receipt gate: certificate/sentence/year rejected, real items pass");

// Handwritten English note (user's CamScanner photo, 2026-12-31):
// "Peyaj = 50tk / Alu = 20tk" plus the real OCR misreads of it
// (digits read as letters: sok=50tk, 2oF=20tk; names gay/Au).
{
  const cases = [
    "Peyaj = 50tk\nAlu = 20tk",
    "gay = sok\nAu = 20",
    "egy = sok\nAw = Jo",
    "Fe yas = Sof\nAw = Jot",
    "Regay=sok\nAu=2oF",
    "Alu = ok\nPeyaj = 50t",
    "Piayaj = 50F\nA1u = 2Otk",
  ];
  for (const c of cases) {
    const p = parseReceiptText(c);
    assert.deepEqual(
      p.items.map((it) => [it.product, it.price]).sort(),
      [["Alu", 20], ["Peyaj", 50]],
      `handwritten English recovered: ${JSON.stringify(c)}`);
  }
  // Printed English names stay English, not Roman-Bangla.
  const printed = parseReceiptText("Rice 5kg 550.00\nChicken 320\nEgg 150");
  assert.deepEqual(printed.items.map((it) => it.product),
    ["Rice", "Chicken", "Egg"], "printed English names kept");
}
ok("receipt parse: handwritten English Peyaj/Alu, tk misreads, fuzzy Roman names");

// Receipt vision (Groq) primary reader + OCR fallback strings.
// No network: fetch is faked. The user's exact notes must come
// back as both items; a certificate must come back empty.
{
  // Fallback OCR raw strings from his Bangla photo (2026-12-31):
  // "#" misread as / or %, "=" as "5.", ৫ as ও/ত.
  for (const raw of [
    "প্য়োও আবু 5 ১০০/\nভিম - ও০/",
    "সপ্য়োঙ্ আবু 5. ১০০/%\nভতিম - ত০)/ .,",
  ]) {
    assert.deepEqual(parseReceiptText(raw).items.map((it) => [it.product, it.price]),
      [["পেঁয়াজ আলু", 100], ["ডিম", 50]],
      `fallback OCR recovers both lines: ${JSON.stringify(raw)}`);
  }

  assert.equal(imageFileProblem(null), "missing");
  assert.equal(imageFileProblem({ size: 100, type: "image/jpeg", name: "r.jpg" }),
    "too_small");
  assert.equal(imageFileProblem(
    { size: MAX_IMAGE_BYTES + 1, type: "image/jpeg", name: "r.jpg" }), "too_big");
  assert.equal(imageFileProblem({ size: 50000, type: "application/pdf", name: "r.pdf" }),
    "bad_type");
  assert.equal(imageFileProblem({ size: 50000, type: "", name: "r.jpg" }), null,
    "empty type + jpg name accepted");
  assert.equal(imageMime("image/png", "r.jpg"), "image/png");
  assert.equal(imageMime("", "r.png"), "image/png");
  assert.equal(imageMime("", "r"), "image/jpeg");

  const body = buildGroqVisionBody("data:image/jpeg;base64,AAAA");
  assert.equal(body.model, GROQ_VISION_MODEL);
  assert.equal(body.response_format.type, "json_object");
  assert.equal(body.messages[0].content[1].image_url.url,
    "data:image/jpeg;base64,AAAA");
  assert.match(body.messages[0].content[0].text, /isList/);
  assert.match(body.messages[0].content[0].text, /certificate/);

  // His Bangla note as the model should answer it.
  assert.deepEqual(parseVisionContent(JSON.stringify({
    isList: true,
    items: [{ name: "পেঁয়াজ, আলু", price: 100 }, { name: "ডিম", price: 50 }],
  })).items.map((it) => [it.product, it.price]),
    [["পেঁয়াজ, আলু", 100], ["ডিম", 50]], "vision Bangla note both items");
  // His English note, prices as strings with Bangla digits too.
  assert.deepEqual(parseVisionContent(
    '```json\n{"isList":true,"items":[{"name":"Peyaj","price":"50"},'
    + '{"name":"Alu","price":"২০"}]}\n```')
    .items.map((it) => [it.product, it.price]),
    [["Peyaj", 50], ["Alu", 20]], "vision English note, fenced JSON");
  // Certificate: isList false wins even if items are invented.
  assert.deepEqual(parseVisionContent(JSON.stringify({
    isList: false,
    items: [{ name: "Certificate", price: 2026 }],
  })), { isList: false, items: [], priceChecked: true },
    "certificate -> no items");
  // Gate re-check: certificate wording / sentences / junk prices
  // cannot slip in even with isList true.
  assert.deepEqual(parseVisionContent(JSON.stringify({
    isList: true,
    items: [
      { name: "Daffodil International University", price: 2026 },
      { name: "This is to certify that he completed the course", price: 500 },
      { name: "ডিম", price: 50 },
      { name: "চাল", price: 2 },
      { name: "", price: 100 },
    ],
  })).items.map((it) => [it.product, it.price]),
    [["ডিম", 50]], "vision items re-gated, junk dropped");
  assert.equal(parseVisionContent("not json"), null);
  assert.equal(parseVisionContent('{"items":[]}'), null, "isList required");
  assert.equal(parseVisionContent(""), null);

  const img = new Blob([new Uint8Array(2048)], { type: "image/jpeg" });
  const noKey = await readReceiptWithGroq({
    apiKey: "", image: img, mime: "image/jpeg",
    fetchFn: async () => { throw new Error("must not call"); },
  });
  assert.deepEqual(noKey, { ok: false, code: "not_configured" });

  let seen = null;
  const okRes = await readReceiptWithGroq({
    apiKey: "test-key", image: img, mime: "image/jpeg",
    fetchFn: async (url, init) => {
      seen = { url, init };
      return new Response(JSON.stringify({ choices: [{ message: {
        content: JSON.stringify({ isList: true, items: [
          { name: "পেঁয়াজ, আলু", price: 100 }, { name: "ডিম", price: 50 }] }),
      } }] }), { status: 200, headers: { "Content-Type": "application/json" } });
    },
  });
  assert.equal(okRes.ok, true);
  assert.deepEqual(okRes.items.map((it) => [it.product, it.price]),
    [["পেঁয়াজ, আলু", 100], ["ডিম", 50]], "mocked Groq vision both items");
  assert.match(seen.url, /api\.groq\.com/);
  assert.equal(seen.init.headers.Authorization, "Bearer test-key");
  const sent = JSON.parse(seen.init.body);
  assert.equal(sent.model, GROQ_VISION_MODEL);
  assert.match(sent.messages[0].content[1].image_url.url,
    /^data:image\/jpeg;base64,/);
  assert.ok(!seen.init.body.includes("test-key"),
    "key never in request body");

  const limited = await readReceiptWithGroq({
    apiKey: "k", image: img, mime: "image/jpeg",
    fetchFn: async () => new Response("{}", { status: 429 }),
  });
  assert.deepEqual(limited, { ok: false, code: "rate_limited" });
  // Distinct Groq error codes: quota vs key vs model.
  assert.equal(groqVisionErrorCode(429, ""), "rate_limited");
  assert.equal(groqVisionErrorCode(401, ""), "auth");
  assert.equal(groqVisionErrorCode(403, ""), "auth");
  assert.equal(groqVisionErrorCode(404, "model not found"), "model");
  assert.equal(groqVisionErrorCode(400, "invalid model"), "model");
  assert.equal(groqVisionErrorCode(400, "bad image"), "failed");
  assert.equal(groqVisionErrorCode(500, ""), "failed");
  const authRes = await readReceiptWithGroq({
    apiKey: "test-key", image: img, mime: "image/jpeg",
    fetchFn: async () => new Response("{}", { status: 401 }),
  });
  assert.deepEqual(authRes, { ok: false, code: "auth" });
  const modelRes = await readReceiptWithGroq({
    apiKey: "test-key", image: img, mime: "image/jpeg",
    fetchFn: async () => new Response(
      JSON.stringify({ error: { message: "model decommissioned" } }),
      { status: 400 }),
  });
  assert.deepEqual(modelRes, { ok: false, code: "model" });

  // OCR rescue gate: garble never fills the form.
  assert.equal(cleanOcrRescue(
    { items: [{ product: "Ari X", price: 84 }], total: null, conf: 60 }),
    null, "garbled single OCR line rejected even at conf 60");
  assert.equal(cleanOcrRescue(
    { items: [{ product: "Peyaj", price: 50 }], total: null, conf: 20 }),
    null, "low-confidence rescue rejected");
  assert.deepEqual(cleanOcrRescue(
    { items: [{ product: "Peyaj", price: 50 },
      { product: "Alu", price: 20 }], total: null, conf: 45 })
    .items.map((it) => [it.product, it.price]),
    [["Peyaj", 50], ["Alu", 20]], "clean known rescue kept");
  assert.deepEqual(cleanOcrRescue(
    { items: [{ product: "পেঁয়াজ আলু", price: 100 },
      { product: "ডিম", price: 50 }], total: null, conf: 37 })
    .items.map((it) => [it.product, it.price]),
    [["পেঁয়াজ আলু", 100], ["ডিম", 50]], "Bangla handwriting rescue kept");
  assert.equal(cleanOcrRescue(
    { items: [{ product: "Detergent", price: 250 }], total: null, conf: 80 }),
    null, "single unknown item not rescued");
  assert.deepEqual(cleanOcrRescue(
    { items: [{ product: "Detergent", price: 250 },
      { product: "Shampoo", price: 180 }], total: null, conf: 80 })
    .items.length, 2, "two clean printed lines rescued");
  assert.equal(cleanOcrRescue(
    { items: [], total: 750, conf: 40 }), null,
    "weak total-only rescue rejected");
  assert.deepEqual(cleanOcrRescue(
    { items: [], total: 750, conf: 70 }),
    { items: [], total: 750, conf: 70 }, "strong total rescue kept");

  const badJson = await readReceiptWithGroq({
    apiKey: "k", image: img, mime: "image/jpeg",
    fetchFn: async () => new Response(JSON.stringify(
      { choices: [{ message: { content: "sorry" } }] }), { status: 200 }),
  });
  assert.deepEqual(badJson, { ok: false, code: "failed" },
    "unusable model reply -> failed (client falls back to OCR)");
}
ok("receipt vision: Bangla/English notes, certificate gate, mocked Groq, fallback OCR strings");
// Gemini primary + Groq fallback (2026-12-31). Mocked fetch only.
{
  const img = new Blob([new Uint8Array(2048)], { type: "image/jpeg" });
  const geminiOk = (items) => async () => new Response(JSON.stringify({
    candidates: [{ content: { parts: [{ text: JSON.stringify(
      { isList: true, items }) }] } }],
  }), { status: 200, headers: { "Content-Type": "application/json" } });
  const groqOk = async () => new Response(JSON.stringify({
    choices: [{ message: { content: JSON.stringify({ isList: true,
      items: [{ name: "ডিম", price: 50 }] }) } }],
  }), { status: 200, headers: { "Content-Type": "application/json" } });

  const gb = buildGeminiVisionBody("AAAA", "image/jpeg");
  assert.equal(gb.generationConfig.responseMimeType, "application/json");
  assert.equal(gb.contents[0].parts[1].inlineData.mimeType, "image/jpeg");
  assert.match(gb.contents[0].parts[0].text, /certificate/);
  assert.equal(geminiVisionErrorCode(429, ""), "rate_limited");
  assert.equal(geminiVisionErrorCode(400, "API_KEY_INVALID"), "auth");
  assert.equal(geminiVisionErrorCode(404, "model not found"), "model");

  // Gemini success: Groq never called, key only in header.
  let calls = [];
  const primary = await readReceiptVision({
    geminiKey: " g-key\n", groqKey: "q-key", image: img,
    mime: "image/jpeg",
    fetchFn: async (url, init) => {
      calls.push(url);
      assert.equal(init.headers["x-goog-api-key"], "g-key");
      assert.ok(!init.body.includes("g-key"));
      return geminiOk([{ name: "পেঁয়াজ, আলু", priceText: "১০০", price: 200 },
        { name: "ডিম", price: 50 }])();
    },
  });
  assert.equal(primary.ok, true);
  assert.deepEqual(primary.items.map((it) => [it.product, it.price]),
    [["পেঁয়াজ, আলু", 100], ["ডিম", 50]], "Gemini primary, priceText wins");
  assert.equal(calls.length, 1);
  assert.match(calls[0], new RegExp(GEMINI_VISION_MODEL));

  // Gemini rate-limited -> Groq fallback reads it.
  calls = [];
  const fallback = await readReceiptVision({
    geminiKey: "g", groqKey: "q", image: img, mime: "image/jpeg",
    fetchFn: async (url) => {
      calls.push(url);
      return url.includes("generativelanguage")
        ? new Response("{}", { status: 429 }) : groqOk();
    },
  });
  assert.equal(fallback.ok, true);
  assert.equal(calls.length, 2, "Groq called only after Gemini 429");

  // Gemini certificate (isList false): authoritative, no Groq.
  calls = [];
  const cert = await readReceiptVision({
    geminiKey: "g", groqKey: "q", image: img, mime: "image/jpeg",
    fetchFn: async (url) => {
      calls.push(url);
      return new Response(JSON.stringify({ candidates: [{ content:
        { parts: [{ text: '{"isList":false,"items":[]}' }] } }] }),
        { status: 200 });
    },
  });
  assert.deepEqual([cert.ok, cert.isList, cert.items], [true, false, []]);
  assert.equal(calls.length, 1, "certificate never reaches Groq");

  // No Gemini key -> Groq; neither key -> not_configured.
  const groqOnly = await readReceiptVision({
    groqKey: "q", image: img, mime: "image/jpeg",
    fetchFn: async (url) => {
      assert.match(url, /api\.groq\.com/); return groqOk();
    },
  });
  assert.equal(groqOnly.ok, true);
  assert.deepEqual(await readReceiptVision({
    image: img, mime: "image/jpeg",
    fetchFn: async () => { throw new Error("must not call"); },
  }), { ok: false, code: "not_configured" });
  // Both rate-limited -> rate_limited (route gives the day back).
  assert.deepEqual(await readReceiptVision({
    geminiKey: "g", groqKey: "q", image: img, mime: "image/jpeg",
    fetchFn: async () => new Response("{}", { status: 429 }),
  }), { ok: false, code: "rate_limited" });
  assert.deepEqual(await readReceiptWithGemini({
    image: img, mime: "image/jpeg",
    fetchFn: async () => { throw new Error("must not call"); },
  }), { ok: false, code: "not_configured" });
}
ok("receipt vision: Gemini primary, Groq fallback, certificate gate");


// Raw camera photo preparation: EXIF orientation, 1800px q0.9
// vision image, enhanced retry decision (2026-12-31: CamScanner
// image read fine, raw camera photo did not).
{
  // Synthetic JPEG header with an EXIF orientation tag.
  const jpegWithOrientation = (orientation, littleEndian = true) => {
    const tiff = [];
    const u16 = (v) => littleEndian ? [v & 255, v >> 8] : [v >> 8, v & 255];
    const u32 = (v) => littleEndian
      ? [v & 255, (v >> 8) & 255, (v >> 16) & 255, v >> 24]
      : [v >> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255];
    tiff.push(...(littleEndian ? [0x49, 0x49] : [0x4d, 0x4d]));
    tiff.push(...u16(42), ...u32(8)); // magic, IFD0 at offset 8
    tiff.push(...u16(1)); // one entry
    tiff.push(...u16(0x0112), ...u16(3), ...u32(1),
      ...u16(orientation), 0, 0); // tag, SHORT, count, value
    tiff.push(...u32(0)); // no next IFD
    const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff]; // "Exif\0\0"
    const len = app1.length + 2;
    return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, len >> 8, len & 255,
      ...app1, 0xff, 0xd9]);
  };
  assert.equal(exifOrientation(jpegWithOrientation(6)), 6, "EXIF 6 (sideways)");
  assert.equal(exifOrientation(jpegWithOrientation(8, false)), 8, "EXIF 8 big-endian");
  assert.equal(exifOrientation(jpegWithOrientation(3)), 3, "EXIF 3 (upside down)");
  assert.equal(exifOrientation(jpegWithOrientation(1)), 1);
  assert.equal(exifOrientation(jpegWithOrientation(9)), 1, "bad orientation -> 1");
  assert.equal(exifOrientation(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), 1,
    "PNG has no EXIF orientation");
  assert.equal(exifOrientation(new Uint8Array([])), 1);
  assert.equal(exifOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, 4])), 1,
    "truncated header -> 1");

  assert.deepEqual(orientedSize(4000, 3000, 6), { w: 3000, h: 4000 },
    "sideways photo swaps dims");
  assert.deepEqual(orientedSize(4000, 3000, 1), { w: 4000, h: 3000 });
  assert.deepEqual(orientedSize(4000, 3000, 3), { w: 4000, h: 3000 });
  assert.equal(VISION_MAX_PX, 1600);
  assert.ok(VISION_TARGET_BYTES <= 600 * 1024, "CamScanner-sized target");
  assert.equal(VISION_QUALITY_LADDER[0], 0.9);
  assert.equal(HEIC_CONVERT_QUALITY, 0.95,
    "HEIC converts near-lossless before the shrink re-encode");
  assert.equal(MAX_IMAGE_BYTES, VISION_MAX_BYTES, "client/server cap agree");
  assert.deepEqual(fitSize(3000, 4000, VISION_MAX_PX), { w: 1200, h: 1600 });
  assert.deepEqual(fitSize(1200, 900, VISION_MAX_PX), { w: 1200, h: 900 },
    "never upscale");

  // CamScanner / PNG note untouched; raw camera photo re-encoded.
  assert.equal(keepOriginalPhoto({ w: 1240, h: 1754, size: 400000,
    type: "image/jpeg", orientation: 1 }), true, "scan kept as-is");
  assert.equal(keepOriginalPhoto({ w: 1000, h: 800, size: 300000,
    type: "image/png", orientation: 1 }), true, "PNG note kept as-is");
  assert.equal(keepOriginalPhoto({ w: 4000, h: 3000, size: 2500000,
    type: "image/jpeg", orientation: 6 }), false, "sideways camera photo fixed");
  assert.equal(keepOriginalPhoto({ w: 1600, h: 1200, size: 900000,
    type: "image/jpeg", orientation: 6 }), false,
    "small but rotated still fixed");
  assert.equal(keepOriginalPhoto({ w: 4000, h: 3000, size: 900000,
    type: "image/jpeg", orientation: 1 }), false, "big photo shrunk to 1600");
  assert.equal(keepOriginalPhoto({ w: 1600, h: 1200, size: 2400000,
    type: "image/jpeg", orientation: 1 }), false, "over cap re-encoded");
  assert.equal(keepOriginalPhoto({ w: 1600, h: 1200, size: 900000,
    type: "image/heic", orientation: 1 }), false, "HEIC re-encoded to JPEG");

  // HEIC orientation recovery: converted JPEG has no EXIF, so the
  // rotation must come from the original HEIC bytes.
  const heicBytes = ({ orientation = 6, irot = null,
    coded = [4000, 3000], thumb = [320, 240] } = {}) => {
    const u32be = (v) => [v >> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255]
      .map((x) => x & 255);
    const box = (type, payload) => [...u32be(payload.length + 8),
      ...[...type].map((c) => c.charCodeAt(0)), ...payload];
    const ispe = (w, h) => box("ispe", [0, 0, 0, 0, ...u32be(w), ...u32be(h)]);
    // Exif item: 4-byte offset, "Exif\0\0", little-endian TIFF.
    const tiff = [0x49, 0x49, 42, 0, 8, 0, 0, 0, 1, 0,
      0x12, 0x01, 3, 0, 1, 0, 0, 0, orientation, 0, 0, 0, 0, 0, 0, 0];
    const exif = box("infe", [0, 0, 0, 0, ...u32be(0),
      0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff]);
    return new Uint8Array([
      ...box("ftyp", [..."heic"].map((c) => c.charCodeAt(0))),
      ...ispe(...thumb), ...ispe(...coded),
      ...(irot == null ? [] : box("irot", [irot])),
      ...exif,
    ]);
  };
  assert.deepEqual(heicCodedSize(heicBytes()), { w: 4000, h: 3000 },
    "largest ispe wins over thumbnail");
  assert.equal(heicCodedSize(new Uint8Array([1, 2, 3])), null);
  assert.equal(heicExifOrientation(heicBytes({ orientation: 6 })), 6,
    "Android HEIF EXIF orientation recovered");
  assert.equal(heicExifOrientation(heicBytes({ orientation: 1 })), 1);
  assert.equal(heicIrotOrientation(heicBytes({ irot: 1 })), 8,
    "irot 1 = turn 90 CCW = EXIF 8");
  assert.equal(heicIrotOrientation(heicBytes({ irot: 3 })), 6,
    "irot 3 = turn 90 CW = EXIF 6");
  assert.equal(heicIrotOrientation(heicBytes()), 1, "no irot -> 1");
  // Decoder did not rotate: converted aspect = coded aspect.
  assert.equal(heicEffectiveOrientation({ exif: 6, irot: 8,
    coded: { w: 4000, h: 3000 }, converted: { w: 4000, h: 3000 } }), 6,
    "sideways HEIC still needs rotation baked in");
  // Decoder already rotated: aspect swapped, do not rotate again.
  assert.equal(heicEffectiveOrientation({ exif: 6, irot: 8,
    coded: { w: 4000, h: 3000 }, converted: { w: 3000, h: 4000 } }), 1,
    "already-upright conversion is not double-rotated");
  assert.equal(heicEffectiveOrientation({ exif: 1, irot: 6,
    coded: { w: 4000, h: 3000 }, converted: { w: 4000, h: 3000 } }), 6,
    "irot used when EXIF says upright (iPhone style)");
  assert.equal(heicEffectiveOrientation({ exif: 3, irot: 1,
    coded: null, converted: null }), 1,
    "180-degree case skipped, aspect cannot verify it");
  assert.equal(heicEffectiveOrientation({ exif: 8, irot: 8,
    coded: null, converted: null }), 8,
    "unknown sizes trust the EXIF value");

  // Retry decision: enhanced retry only when it can help.
  assert.equal(visionOutcome({ ok: true, isList: true,
    items: [{ product: "ডিম", price: 50 }] }), "items");
  assert.equal(visionOutcome({ ok: true, isList: false, items: [] }),
    "not-list", "certificate: authoritative, no retry/fallback");
  assert.equal(visionOutcome({ ok: true, isList: true, items: [] }),
    "retry", "list seen but empty -> enhanced retry");
  assert.equal(visionOutcome({ ok: false, code: "failed" }), "retry");
  assert.equal(visionOutcome({ ok: false, code: "not_configured" }), "fallback");
  assert.equal(visionOutcome({ ok: false, code: "rate_limited" }), "fallback");
  assert.equal(visionOutcome({ ok: false, code: "signed_out" }), "fallback");
  assert.equal(visionOutcome(null), "fallback", "network error -> OCR");

  // OCR cross-check: vision names, OCR price when clearly agreed
  // (vision read ১০০ as 200 on the phone; OCR passes read 100).
  const visionItems = [{ product: "পেঁয়াজ, আলু", price: 200 },
    { product: "ডিম", price: 50 }];
  assert.deepEqual(mergeOcrPrices(visionItems, [
    { conf: 70, items: [{ product: "পেঁয়াজ আলু", price: 100 },
      { product: "ডিম", price: 50 }] },
    { conf: 60, items: [{ product: "পেঁয়াজ, আলু", price: 100 }] },
  ]), [{ product: "পেঁয়াজ, আলু", price: 100 },
    { product: "ডিম", price: 50 }], "two OCR passes fix 200 -> 100");
  assert.equal(mergeOcrPrices(visionItems, [
    { conf: 80, items: [{ product: "পেঁয়াজ", price: 100 }] },
  ])[0].price, 100, "one confident partial-name pass also fixes");
  assert.equal(mergeOcrPrices(visionItems, [
    { conf: 30, items: [{ product: "পেঁয়াজ, আলু", price: 100 }] },
  ])[0].price, 200, "one weak OCR pass does not override vision");
  assert.equal(mergeOcrPrices(visionItems, [
    { conf: 90, items: [{ product: "চাল", price: 100 }] },
  ])[0].price, 200, "unrelated OCR item never changes a price");
  assert.equal(mergeOcrPrices(visionItems, [
    { conf: 90, items: [{ product: "পেঁয়াজ, আলু", price: 200 }] },
    { conf: 90, items: [{ product: "পেঁয়াজ, আলু", price: 100 }] },
  ])[0].price, 200, "split OCR vote keeps vision price");
  // The exact phone case after v47: ONE Bangla OCR pass, conf 37,
  // both items read, ডিম 50 agreeing with vision — its 100 wins.
  assert.deepEqual(mergeOcrPrices(visionItems, [
    { conf: 53, items: [] },
    { conf: 37, items: [{ product: "পেঁয়াজ আলু", price: 100 },
      { product: "ডিম", price: 50 }] },
  ]), [{ product: "পেঁয়াজ, আলু", price: 100 },
    { product: "ডিম", price: 50 }],
    "one list-consistent low-conf pass fixes 200 -> 100");
  // Same, with OCR spelling variant পেয়াজ (no chandrabindu).
  assert.equal(mergeOcrPrices(visionItems, [
    { conf: 37, items: [{ product: "পেয়াজ আলু", price: 100 },
      { product: "ডিম", price: 50 }] },
  ])[0].price, 100, "Bangla spelling variant still matches");
  // List-consistent pass but another pass backs vision: tie keeps vision.
  assert.equal(mergeOcrPrices(visionItems, [
    { conf: 37, items: [{ product: "পেঁয়াজ আলু", price: 100 },
      { product: "ডিম", price: 50 }] },
    { conf: 90, items: [{ product: "পেঁয়াজ, আলু", price: 200 }] },
  ])[0].price, 200, "OCR tie with vision support keeps vision price");
  // The exact raw-camera JPG data (9e photo, OCR run locally
  // 2026-12-31): eng+ben garbled the name, ben read ONLY
  // পেঁয়াজ আলু ১০০ at conf 46 — clean single-item pass wins.
  assert.deepEqual(mergeOcrPrices(visionItems, [
    { conf: 48, items: [{ product: "TI SU", price: 100 }] },
    { conf: 46, items: [{ product: "পেঁয়াজ আলু", price: 100 }] },
  ]), [{ product: "পেঁয়াজ, আলু", price: 100 },
    { product: "ডিম", price: 50 }],
    "clean raw-camera OCR pass fixes 200 -> 100");
  // Same pass with a junk line beside it is not clean: no win,
  // but it is reported as a disagreement for the price-crop
  // vision verify instead of silently keeping 200.
  const unsettled = ocrPriceCheck(visionItems, [
    { conf: 46, items: [{ product: "পেঁয়াজ আলু", price: 100 },
      { product: "সের", price: 111 }] },
  ]);
  assert.equal(unsettled.items[0].price, 200,
    "junk-line OCR pass does not override vision");
  assert.deepEqual(unsettled.disagreements,
    [{ product: "পেঁয়াজ, আলু", visionPrice: 200, ocrPrice: 100 }],
    "unsettled OCR disagreement reported for verify crop");
  assert.equal(unsettled.hasEvidence, true);
  // OCR agreeing / OCR finding nothing matched.
  const agreed = ocrPriceCheck(visionItems, [
    { conf: 60, items: [{ product: "পেঁয়াজ আলু", price: 200 },
      { product: "ডিম", price: 50 }] },
  ]);
  assert.deepEqual(agreed.disagreements, [], "agreeing OCR: no verify");
  assert.equal(agreed.hasEvidence, true);
  const noEvidence = ocrPriceCheck(visionItems, [
    { conf: 49, items: [] },
    { conf: 23, items: [{ product: "সের", price: 111 }] },
  ]);
  assert.equal(noEvidence.hasEvidence, false,
    "no matched OCR line -> verify crop runs");
  assert.deepEqual(noEvidence.disagreements, []);

  const body2 = buildGroqVisionBody("data:image/jpeg;base64,AAAA");
  assert.equal(body2.reasoning_effort, "low",
    "qwen vision uses thinking mode for Bangla digits");
  assert.equal(buildGroqVisionBody("data:x", "other/model")
    .reasoning_effort, undefined, "other models get no qwen-only param");
  assert.match(body2.messages[0].content[0].text, /raw camera photo/,
    "prompt tells model raw camera photos are still lists");
  assert.match(body2.messages[0].content[0].text, /০=0 ১=1 ২=2/,
    "prompt carries the Bangla digit table");
  assert.match(body2.messages[0].content[0].text, /১০০ \(100\) with ২০০ \(200\)/,
    "prompt warns ১ vs ২");
  assert.match(body2.messages[0].content[0].text,
    /no rounded hook, read it as ১, not ২.*১০০ must stay 100 and never become 200/,
    "prompt distinguishes handwritten ১ stroke from ২ hook");
  assert.match(body2.messages[0].content[0].text, /priceText/,
    "prompt asks for price exactly as written");
  assert.match(body2.messages[0].content[0].text, /ড vs জ.*ডাল is lentils, জাল is a net/,
    "prompt warns ডাল vs জাল handwriting");
  assert.match(body2.messages[0].content[0].text, /ভ vs ড.*ভাত is rice\/food/,
    "prompt warns ভাত vs ডাল handwriting");
  assert.match(body2.messages[0].content[0].text,
    /Common flat grocery names include চাল, ডাল, ভাত/,
    "prompt carries common Bangla grocery names");
  assert.match(body2.messages[0].content[0].text,
    /only a spelling aid, NOT items to copy/,
    "grocery list must not be copied/invented");
  assert.match(body2.messages[0].content[0].text,
    /Count the digits of every price.*never add a digit and never drop one/,
    "prompt tells model to count price digits");
  assert.match(body2.messages[0].content[0].text,
    /১৫\/- is exactly TWO digits, priceText "১৫", price 15 — never three digits like 258/,
    "prompt warns /- mark is not a third digit (১৫ not 258)");
  assert.match(body2.messages[0].content[0].text,
    /two-digit price \(১৫, ৫০, ২০\) is clearly narrower than a three-digit price/,
    "prompt compares price widths in same photo");
  assert.match(body2.messages[0].content[0].text,
    /odd amount like 258, stop and re-count.*never change a clearly written price just to make it round/,
    "prompt uses common round prices only as a re-check cue");

  // The reported misread: ১০০ converted to 200, ৫০ correct.
  // priceText echo lets the server fix the conversion.
  const misread = parseVisionContent(JSON.stringify({
    isList: true,
    items: [
      { name: "পেঁয়াজ, আলু", priceText: "১০০", price: 200 },
      { name: "ডিম", priceText: "৫০#", price: 50 },
    ],
  }));
  assert.deepEqual(misread.items.map((it) => [it.product, it.price]),
    [["পেঁয়াজ, আলু", 100], ["ডিম", 50]],
    "priceText digits win over wrong conversion (১০০ not 200)");
  assert.equal(misread.priceChecked, true);
  // No priceText -> digits unchecked -> client verification pass.
  const unchecked = parseVisionContent(JSON.stringify({
    isList: true, items: [{ name: "ডিম", price: 50 }],
  }));
  assert.equal(unchecked.priceChecked, false);
  // priceText with quantity words is ignored, never merged digits.
  const qty = parseVisionContent(JSON.stringify({
    isList: true,
    items: [{ name: "Rice", priceText: "5kg 550", price: 550 }],
  }));
  assert.deepEqual(qty.items.map((it) => it.price), [550]);
  assert.equal(qty.priceChecked, false);
  // English priceText forms.
  assert.deepEqual(parseVisionContent(JSON.stringify({
    isList: true,
    items: [{ name: "Peyaj", priceText: "50tk", price: 500 },
      { name: "Alu", priceText: "20", price: 20 }],
  })).items.map((it) => it.price), [50, 20]);

  // Verification merge: matching item takes verified price.
  assert.deepEqual(mergeVerifiedPrices(
    [{ product: "পেঁয়াজ, আলু", price: 200 }, { product: "ডিম", price: 50 }],
    [{ product: "পেঁয়াজ আলু", price: 100 }, { product: "ডিম", price: 50 }]),
    [{ product: "পেঁয়াজ, আলু", price: 100 }, { product: "ডিম", price: 50 }],
    "verified crop price fixes 200 -> 100");
  assert.deepEqual(mergeVerifiedPrices(
    [{ product: "ডিম", price: 50 }], [{ product: "চাল", price: 500 }]),
    [{ product: "ডিম", price: 50 }], "unmatched verification changes nothing");
  // Price-region crop cuts names: partial name still fixes the
  // price, and a crop-only item is never added as a duplicate.
  assert.deepEqual(mergeVerifiedPrices(
    [{ product: "পেঁয়াজ, আলু", price: 200 }, { product: "ডিম", price: 50 }],
    [{ product: "আলু", price: 100 }, { product: "মোট", price: 150 }]),
    [{ product: "পেঁয়াজ, আলু", price: 100 }, { product: "ডিম", price: 50 }],
    "price-crop partial name fixes price, adds nothing");
  assert.deepEqual(priceCropBox({ x: 100, y: 500, w: 800, h: 400 }),
    { x: 356, y: 500, w: 544, h: 400 },
    "price crop keeps right 68% of the writing band");

  // CamScanner-like scan preprocessing (raw camera photo fix).
  const greyHist = new Array(256).fill(0);
  greyHist[50] = 500; greyHist[170] = 9500; // ink on grey paper
  assert.ok(inkThreshold(greyHist) > 50 && inkThreshold(greyHist) <= 175,
    "adaptive threshold splits ink from grey paper");
  assert.equal(inkThreshold(new Array(256).fill(0)), 120, "empty hist fallback");
  // Real raw-camera histogram (paper mode 145, ink ~60): plain
  // Otsu cut ~150 counted half the paper as ink and the scan
  // crop became the whole page. Cut must sit well below paper.
  const cameraHist = new Array(256).fill(0);
  for (let v = 130; v <= 170; v++) cameraHist[v] = 40000 - Math.abs(v - 145) * 1500;
  cameraHist[60] = 20000; cameraHist[80] = 10000;
  assert.ok(inkThreshold(cameraHist) <= 115,
    "grey-paper camera photo: ink cut below paper mode");
  // Writing band spans all groups below a separated header:
  // densest-group-only lost lines on long receipts / far-apart
  // handwritten lines (full receipt check, 2026-12-31).
  assert.deepEqual(writingBand([
    { top: 100, bottom: 220, ink: 5000 },   // Day/Date header
    { top: 630, bottom: 760, ink: 9000 },   // পেঁয়াজ, আলু line
    { top: 820, bottom: 950, ink: 4000 },   // ডিম line
  ], 1600), { top: 630, bottom: 950 },
    "separated top header dropped, both lines kept");
  assert.deepEqual(writingBand([
    { top: 80, bottom: 180, ink: 3000 },
    { top: 300, bottom: 500, ink: 9000 },
    { top: 700, bottom: 900, ink: 8000 },
    { top: 1100, bottom: 1450, ink: 7000 },
  ], 1600), { top: 80, bottom: 1450 },
    "long receipt: every group spans, nothing cropped away");
  assert.deepEqual(writingBand([
    { top: 480, bottom: 580, ink: 5000 },
    { top: 1000, bottom: 1100, ink: 3000 },
  ], 1600), { top: 480, bottom: 1100 },
    "far-apart handwritten lines both in band");
  assert.deepEqual(writingBand([
    { top: 208, bottom: 248, ink: 131 },    // stray mark above
    { top: 320, bottom: 700, ink: 22881 },  // the list (98 scan)
  ], 1051), { top: 320, bottom: 700 },
    "tiny separated edge group above list dropped");
  assert.deepEqual(writingBand([
    { top: 671, bottom: 976, ink: 17640 },  // Peyaj/Alu (54 scan)
    { top: 1162, bottom: 1273, ink: 437 },  // scribble below
  ], 1600), { top: 671, bottom: 976 },
    "tiny separated scribble below list dropped");
  assert.equal(writingBand([{ top: 10, bottom: 30, ink: 10 }], 1600),
    null, "tiny stray group -> no band");
  assert.equal(writingBand([], 1600), null, "no groups -> no band");
  // Colour-crop primary: retry full original only when thin/garbled.
  assert.equal(visionRetryNeeded({ ok: true, isList: true, items: [
    { product: "আলু", price: 50 }, { product: "ডিম", price: 50 }] }), false,
    "2 clean items -> no retry, 1 call");
  assert.equal(visionRetryNeeded({ ok: true, isList: true, items: [
    { product: "আলু", price: 50 }] }), true, "1 item -> retry full");
  assert.equal(visionRetryNeeded({ ok: true, isList: true, items: [
    { product: "Ari X9", price: 84 }, { product: "ডিম", price: 50 }] }), true,
    "garbled name -> retry full");
  assert.equal(visionRetryNeeded({ ok: true, isList: false, items: [] }), true,
    "crop not-list -> full photo gets its chance");
  assert.equal(visionRetryNeeded({ ok: false, code: "rate_limited" }), false,
    "quota -> no retry burn");
  assert.equal(visionRetryNeeded(null), false, "network -> no retry");
  // Writing small in a big page -> tight crop with margin.
  const crop = scanCropBox(1200, 1600,
    { minX: 200, minY: 600, maxX: 850, maxY: 950 });
  assert.ok(crop.x < 200 && crop.y < 600 && crop.w < 900 && crop.h < 550,
    "scan crop zooms to the writing band");
  assert.deepEqual(scanCropBox(1200, 1600, null),
    { x: 0, y: 0, w: 1200, h: 1600 }, "no bounds -> full frame");
  assert.deepEqual(scanCropBox(1200, 1600,
    { minX: 10, minY: 10, maxX: 1190, maxY: 1590 }),
    { x: 0, y: 0, w: 1200, h: 1600 }, "full-page receipt stays whole");
  assert.deepEqual(scanCropBox(1200, 1600,
    { minX: 500, minY: 500, maxX: 560, maxY: 540 }),
    { x: 0, y: 0, w: 1200, h: 1600 }, "stray mark -> full frame");
  const lut = scanLevelsLut(48, 154); // raw note: ink 48, paper 154
  assert.equal(lut[48], 0, "ink -> black");
  assert.equal(lut[154], 255, "grey paper -> white");
  assert.ok(lut[100] > 90 && lut[100] < 200, "mid grey stretched");
  const flat = new Uint8ClampedArray(9).fill(200);
  assert.deepEqual([...unsharpGray(flat, 3, 3)], [...flat],
    "flat area unchanged by sharpening");
  const edge = new Uint8ClampedArray([255, 255, 255, 255, 0, 255, 255, 255, 255]);
  assert.equal(unsharpGray(edge, 3, 3)[4], 0, "dark stroke stays dark");

  // Dual reading merge: scan price wins, single-reading items kept.
  assert.deepEqual(mergeVisionItems(
    [{ product: "পেঁয়াজ, আলু", price: 200 }, { product: "ডিম", price: 50 }],
    [{ product: "পেয়াজ আলু", price: 100 }, { product: "ডিম", price: 50 },
     { product: "চাল", price: 500 }]),
    [{ product: "পেঁয়াজ, আলু", price: 100 }, { product: "ডিম", price: 50 },
     { product: "চাল", price: 500 }],
    "scan crop price wins, scan-only item kept");
  assert.deepEqual(mergeVisionItems(
    [{ product: "ডিম", price: 50 }], []),
    [{ product: "ডিম", price: 50 }], "original-only reading kept");
  // Original is primary for names: a slightly cleaner scan
  // spelling does not replace it (scan price still wins);
  // only a clearly garbled original name is replaced (below).
  assert.deepEqual(mergeVisionItems(
    [{ product: "পেয়াজ আলু", price: 200 }, { product: "ডিম", price: 50 }],
    [{ product: "পেঁয়াজ, আলু", price: 100 }, { product: "ডিম", price: 50 }]),
    [{ product: "পেয়াজ আলু", price: 100 }, { product: "ডিম", price: 50 }],
    "original name primary, scan price wins");
  // Reading agreement: both found items, matched prices equal.
  assert.equal(visionReadingsAgree(
    [{ product: "পেঁয়াজ, আলু", price: 100 }, { product: "ডিম", price: 50 }],
    [{ product: "পেয়াজ আলু", price: 100 }, { product: "ডিম", price: 50 }]),
    true, "both readings agree on prices");
  assert.equal(visionReadingsAgree(
    [{ product: "পেঁয়াজ, আলু", price: 200 }],
    [{ product: "পেয়াজ আলু", price: 100 }]),
    false, "price disagreement -> not agreed (verify may run)");
  assert.equal(visionReadingsAgree(
    [{ product: "ডিম", price: 50 }], []),
    false, "single reading -> not agreed");
  assert.equal(visionReadingsAgree(
    [{ product: "ডিম", price: 50 }],
    [{ product: "চাল", price: 500 }]),
    false, "no matched item -> not agreed");

  // Duplicate collapse (2026-12-31 HEIC note: "পেঁয়াজাল" beside
  // "পেঁয়াজ আলু ১০০" — garbled squash + clean row, same line).
  // ONLY garbled-vs-clean collapses; identical lines from a
  // single reading are legit (same item twice) and stay.
  assert.deepEqual(dedupeGarbledDuplicates([
    { product: "পেঁয়াজাল", price: 100 },
    { product: "পেঁয়াজ আলু", price: 100 },
    { product: "ডিম", price: 50 },
  ]), [{ product: "পেঁয়াজ আলু", price: 100 },
    { product: "ডিম", price: 50 }],
    "garbled duplicate dropped, clean spaced name kept");
  assert.deepEqual(dedupeGarbledDuplicates([
    { product: "পেঁয়াজাল", price: 200 },
    { product: "পেঁয়াজ, আলু", price: 100 },
  ]), [{ product: "পেঁয়াজ, আলু", price: 100 }],
    "garbled row with misread price collapses into clean row");
  assert.deepEqual(dedupeGarbledDuplicates([
    { product: "OnionPotato", price: 100 },
    { product: "Onion, Potato", price: 100 },
  ]), [{ product: "Onion, Potato", price: 100 }],
    "English squashed duplicate collapses too");
  assert.equal(dedupeGarbledDuplicates([
    { product: "ডিম", price: 50 }, { product: "ডিম", price: 50 },
  ]).length, 2, "identical lines from one reading kept");
  assert.equal(dedupeGarbledDuplicates([
    { product: "পেঁয়াজ আলু", price: 100 },
    { product: "পেঁয়াজ, আলু", price: 100 },
  ]).length, 2, "two clean forms kept (not garbled)");
  assert.equal(dedupeGarbledDuplicates([
    { product: "ডিম", price: 50 }, { product: "ডাল", price: 50 },
    { product: "চাল", price: 50 },
  ]).length, 3, "different items at same price kept");
  assert.equal(dedupeGarbledDuplicates([
    { product: "আলু", price: 50 },
    { product: "পেঁয়াজ, আলু", price: 100 },
  ]).length, 2, "short name inside longer name kept");
  // Merge paths: garbled in one reading, clean in the other;
  // count-aware so legit repeats in either reading survive.
  assert.deepEqual(mergeVisionItems(
    [{ product: "পেঁয়াজাল", price: 200 }, { product: "ডিম", price: 50 }],
    [{ product: "পেঁয়াজ আলু", price: 100 }, { product: "ডিম", price: 50 }]),
    [{ product: "পেঁয়াজ আলু", price: 100 },
     { product: "ডিম", price: 50 }],
    "vision merge: garbled original takes clean scan name+price");
  assert.deepEqual(mergeVisionItems(
    [{ product: "পেঁয়াজ আলু", price: 100 }],
    [{ product: "পেঁয়াজাল", price: 100 },
     { product: "ডিম", price: 50 }]),
    [{ product: "পেঁয়াজ আলু", price: 100 },
     { product: "ডিম", price: 50 }],
    "vision merge: garbled scan row adds no duplicate");
  assert.equal(mergeVisionItems(
    [{ product: "ডিম", price: 50 }, { product: "ডিম", price: 50 }],
    [{ product: "ডিম", price: 50 }, { product: "ডিম", price: 50 }],
  ).length, 2, "same item twice in both readings: two lines");
  assert.equal(mergeVisionItems(
    [{ product: "ডিম", price: 50 }],
    [{ product: "ডিম", price: 50 }, { product: "ডিম", price: 50 }],
  ).length, 2, "second identical scan line kept");
  assert.equal(mergeVisionItems([], [
    { product: "ডিম", price: 50 }, { product: "ডিম", price: 50 },
  ]).length, 2, "single reading duplicates never deduped");
  // Verify crop: fixes price via garbled name, never adds rows,
  // and never removes legit identical lines.
  assert.deepEqual(mergeVerifiedPrices(
    [{ product: "পেঁয়াজ আলু", price: 200 }, { product: "ডিম", price: 50 }],
    [{ product: "পেঁয়াজাল", price: 100 },
     { product: "পেঁয়াজ আলু", price: 100 },
     { product: "মোট", price: 150 }]),
    [{ product: "পেঁয়াজ আলু", price: 100 },
     { product: "ডিম", price: 50 }],
    "verify crop fixes price, adds no duplicate/total row");
  assert.equal(mergeVerifiedPrices(
    [{ product: "ডিম", price: 60 }, { product: "ডিম", price: 60 }],
    [{ product: "ডিম", price: 50 }]).length, 2,
    "verify keeps identical lines");
  // OCR cross-check: garbled OCR name still fixes the price;
  // identical vision lines both stay.
  assert.deepEqual(mergeOcrPrices(
    [{ product: "পেঁয়াজ আলু", price: 200 },
     { product: "ডিম", price: 50 }],
    [{ conf: 60, items: [{ product: "পেঁয়াজাল", price: 100 },
      { product: "ডিম", price: 50 }] }]),
    [{ product: "পেঁয়াজ আলু", price: 100 },
     { product: "ডিম", price: 50 }],
    "OCR garbled name fixes clean row price");
  assert.equal(mergeOcrPrices(
    [{ product: "ডিম", price: 50 }, { product: "ডিম", price: 50 }],
    [{ conf: 60, items: [{ product: "ডিম", price: 50 }] }],
  ).length, 2, "OCR merge keeps identical lines");

  // Photo quality: far / dark / blurred photos get a
  // check-carefully NOTE under any items read — items are
  // never hidden behind the warning (that was the
  // regression); it stands alone only with zero items.
  assert.equal(assessPhotoQuality({ bandFraction: 0.22,
    bandHeightFraction: 0.34, contrast: 106, sharpness: 0.05 }).poor,
    false, "raw-camera note that reads fine is not poor");
  assert.equal(assessPhotoQuality({ bandFraction: 0.02,
    bandHeightFraction: 0.08, contrast: 100, sharpness: 0.05 }).poor,
    true, "writing tiny in frame -> poor");
  assert.equal(assessPhotoQuality({ bandFraction: 0.3,
    bandHeightFraction: 0.4, contrast: 20, sharpness: 0.05 }).poor,
    true, "low contrast -> poor");
  assert.equal(assessPhotoQuality({ bandFraction: 0.1,
    bandHeightFraction: 0.2, contrast: 90, sharpness: 0.005 }).poor,
    true, "blurred small writing -> poor");
  assert.equal(assessPhotoQuality({ bandFraction: 0.6,
    bandHeightFraction: 0.8, contrast: 90, sharpness: 0.005 }).poor,
    false, "full-frame receipt not poor on sharpness alone");
  assert.equal(receiptItemsGarbled(
    [{ product: "পেঁয়াজ, আলু", price: 100 },
     { product: "ডিম", price: 50 }]), false, "clean names not garbled");
  assert.equal(receiptItemsGarbled(
    [{ product: "TI SU 100", price: 100 }]), true,
    "digits in name = garbled");
  assert.equal(closerPhotoWarning({ poor: true,
    confident: false, disagreed: true, itemCount: 2 }), "note",
    "poor + readings disagree + items -> note under items, items shown");
  assert.equal(closerPhotoWarning({ poor: true,
    confident: false, garbled: true, itemCount: 1 }), "note",
    "poor + garbled single item -> note, item still filled");
  assert.equal(closerPhotoWarning({ poor: true,
    confident: false, disagreed: true, itemCount: 0,
    hasTotal: true }), "note",
    "poor + total only -> note with the total");
  assert.equal(closerPhotoWarning({ poor: true,
    confident: false, failed: true, itemCount: 0 }), "alone",
    "poor + zero items -> warning stands alone");
  assert.equal(closerPhotoWarning({ poor: true,
    confident: false, disagreed: true, itemCount: 0 }), "alone",
    "poor + disagreement + zero items -> alone");
  assert.equal(closerPhotoWarning({ poor: true,
    confident: true, disagreed: true, itemCount: 2 }), "none",
    "poor but confident -> items, no note");
  assert.equal(closerPhotoWarning({ poor: true,
    confident: false, itemCount: 2 }), "none",
    "poor but nothing untrusted -> items, no note");
  assert.equal(closerPhotoWarning({ poor: false,
    confident: false, garbled: true, itemCount: 2 }), "none",
    "good photo -> existing flow, no closer warning");

  // Raw photo "not a list" must not veto the scan reading;
  // certificate in both stays not-a-list; both down -> OCR.
  const notList = { ok: true, isList: false, items: [] };
  const scanItems = { ok: true, isList: true,
    items: [{ product: "পেঁয়াজ, আলু", price: 100 }, { product: "ডিম", price: 50 }] };
  assert.deepEqual(combineVisionData(notList, scanItems).items,
    scanItems.items, "scan reading rescues raw-camera not-a-list");
  assert.deepEqual(combineVisionData(
    { ok: true, isList: true, items: [
      { product: "পেয়াজ আলু", price: 200 }, { product: "ডিম", price: 50 }] },
    scanItems).items,
    [{ product: "পেয়াজ আলু", price: 100 }, { product: "ডিম", price: 50 }],
    "both readings merge: original names, scan prices");
  assert.equal(visionOutcome(combineVisionData(notList, notList)),
    "not-list", "certificate in both readings stays not-a-list");
  assert.equal(combineVisionData(
    { ok: false, code: "rate_limited" }, null), null,
    "both unavailable -> OCR fallback");
  assert.equal(visionOutcome(combineVisionData(notList,
    { ok: false, code: "failed" })), "not-list",
    "not-a-list with scan failure stays authoritative");

  // HEIC camera photo (browser cannot decode -> in-app convert).
  const ftyp = (major, compat = []) => {
    const brands = [major, ...compat];
    const b = new Uint8Array(16 + compat.length * 4);
    const size = b.length;
    b.set([size >>> 24, size >>> 16, size >>> 8, size], 0);
    b.set([... "ftyp"].map((c) => c.charCodeAt(0)), 4);
    brands.forEach((br, i) => b.set(
      [...br].map((c) => c.charCodeAt(0)), i === 0 ? 8 : 12 + i * 4));
    return b;
  };
  assert.equal(isHeicPhoto({ type: "image/heic" }), true, "HEIC by type");
  assert.equal(isHeicPhoto({ type: "image/heif-sequence" }), true);
  assert.equal(isHeicPhoto({ name: "IMG_1234.HEIC" }), true, "HEIC by name");
  assert.equal(isHeicPhoto({ type: "", name: "", head: ftyp("heic") }), true,
    "HEIC by ftyp major brand, no type/name");
  assert.equal(isHeicPhoto({ head: ftyp("mif1", ["heic"]) }), true,
    "HEIC by compatible brand");
  assert.equal(isHeicPhoto({ type: "image/jpeg", name: "a.jpg",
    head: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]) }), false, "JPEG is not HEIC");
  assert.equal(isHeicPhoto({ head: ftyp("isom", ["mp42"]) }), false,
    "MP4 ftyp is not HEIC");
  assert.equal(isHeicPhoto({}), false, "nothing known -> not HEIC");
}
ok("receipt photo: EXIF, 1600px q0.85, scan crop, dual vision merge, HEIC detect");



// iPhone voice fallback: server transcription helpers (Groq Whisper).
// No network: fetch is faked, and the key must only ever go to Groq.
{
  assert.equal(cleanTranscribeLang("en"), "en");
  assert.equal(cleanTranscribeLang("bn"), "bn");
  assert.equal(cleanTranscribeLang("fr"), "bn", "unknown lang -> Bangla");
  assert.equal(cleanTranscribeLang(undefined), "bn");

  assert.equal(audioFileProblem(null), "missing");
  assert.equal(audioFileProblem({ size: 100, type: "audio/mp4", name: "v.m4a" }),
    "too_small");
  assert.equal(audioFileProblem(
    { size: MAX_AUDIO_BYTES + 1, type: "audio/mp4", name: "v.m4a" }), "too_big");
  assert.equal(audioFileProblem(
    { size: 50_000, type: "image/png", name: "v.png" }), "bad_type");
  assert.equal(audioFileProblem(
    { size: 50_000, type: "audio/mp4", name: "voice.m4a" }), null, "iPhone mp4 ok");
  assert.equal(audioFileProblem(
    { size: 50_000, type: "audio/webm;codecs=opus", name: "voice.webm" }),
    null, "webm ok");
  assert.equal(audioFileProblem(
    { size: 50_000, type: "", name: "voice.m4a" }), null, "empty type, ext decides");

  const form = buildGroqForm(new Blob(["x"]), "voice.m4a", "bn");
  assert.equal(form.get("model"), GROQ_WHISPER_MODEL);
  assert.equal(form.get("language"), "bn");
  assert.ok(String(form.get("prompt")).includes("চাল"), "Bangla grocery prompt");
  assert.equal(buildGroqForm(new Blob(["x"]), "v.webm", "en").get("language"), "en");

  // No key: never calls out, app shows the easy not-set-up message.
  let calls = 0;
  const noKey = await transcribeWithGroq({
    apiKey: undefined, file: new Blob(["x"]), filename: "v.m4a", lang: "bn",
    fetchFn: async () => { calls++; throw new Error("must not be called"); },
  });
  assert.deepEqual(noKey, { ok: false, code: "not_configured" });
  assert.equal(calls, 0);

  // With a key: correct endpoint/model/language, key in header only,
  // transcript trimmed and feeds the existing voice parser.
  let seen = null;
  const okRes = await transcribeWithGroq({
    apiKey: "test-key", file: new Blob(["audio"]), filename: "voice.m4a",
    lang: "bn",
    fetchFn: async (url, init) => {
      seen = { url, init };
      return { ok: true, status: 200,
        json: async () => ({ text: "  চাল ৫০০, তেল ২০০  " }) };
    },
  });
  assert.deepEqual(okRes, { ok: true, text: "চাল ৫০০, তেল ২০০" });
  assert.equal(seen.url, "https://api.groq.com/openai/v1/audio/transcriptions");
  assert.equal(seen.init.headers.Authorization, "Bearer test-key");
  assert.equal(seen.init.body.get("model"), "whisper-large-v3-turbo");
  assert.deepEqual(
    parseVoiceCommand(okRes.text).items.map((it) => [it.product, it.price]),
    [["চাল", 500], ["তেল", 200]], "transcript -> multi-item parser");

  const limited = await transcribeWithGroq({
    apiKey: "k", file: new Blob(["x"]), filename: "v.m4a", lang: "en",
    fetchFn: async () => ({ ok: false, status: 429, json: async () => ({}) }),
  });
  assert.deepEqual(limited, { ok: false, code: "rate_limited" });
  const failed = await transcribeWithGroq({
    apiKey: "k", file: new Blob(["x"]), filename: "v.m4a", lang: "en",
    fetchFn: async () => { throw new Error("network down"); },
  });
  assert.deepEqual(failed, { ok: false, code: "failed" });

  // Rate sanity: burst gap + window cap, per member.
  const rl = new TranscribeRateLimiter(3, 60_000, 1_500);
  assert.equal(rl.allow("m1", 0), true);
  assert.equal(rl.allow("m1", 500), false, "too soon");
  assert.equal(rl.allow("m2", 500), true, "other member unaffected");
  assert.equal(rl.allow("m1", 2_000), true);
  assert.equal(rl.allow("m1", 4_000), true);
  assert.equal(rl.allow("m1", 6_000), false, "window cap");
  assert.equal(rl.allow("m1", 70_000), true, "window slides");
}
ok("iPhone voice: Groq transcribe helpers, key server-only, rate limit");

// Receipt AI: one photo per user per Asia/Dhaka day, in DB state
{
  const s = seedState();
  // 2026-12-31 11:40 Dhaka = 05:40 UTC
  const t1 = new Date("2026-12-31T05:40:00Z");
  assert.equal(dhakaDateKey(t1), "2026-12-31");
  // Dhaka midnight boundary: 18:30 UTC is already Jan 1 in Dhaka
  assert.equal(dhakaDateKey(new Date("2026-12-31T18:30:00Z")), "2027-01-01");
  assert.equal(dhakaDateKey(new Date("2026-12-31T17:59:00Z")), "2026-12-31");

  // First photo claims the day; its retry is the same receipt
  assert.equal(claimDailyReceipt(s, "acct-a", "photo-1", t1), "claimed");
  assert.equal(claimDailyReceipt(s, "acct-a", "photo-1", t1), "same",
    "full-photo retry counts as the same receipt");
  // A different photo the same day is refused, even for main manager
  assert.equal(claimDailyReceipt(s, "acct-a", "photo-2", t1), "used");
  // Another user has their own one
  assert.equal(claimDailyReceipt(s, "acct-b", "photo-2", t1), "claimed");
  // Next Dhaka day frees the user again
  const t2 = new Date("2026-12-31T18:30:00Z"); // Jan 1, 00:30 Dhaka
  assert.equal(claimDailyReceipt(s, "acct-a", "photo-3", t2), "claimed");

  // Provider never read (quota/auth/model): claim given back
  const s2 = seedState();
  assert.equal(claimDailyReceipt(s2, "acct-a", "photo-1", t1), "claimed");
  releaseDailyReceipt(s2, "acct-a", "photo-1");
  assert.equal(claimDailyReceipt(s2, "acct-a", "photo-9", t1), "claimed",
    "released day can be used again");
  // Release never touches another user's record
  releaseDailyReceipt(s2, "acct-b", "photo-9");
  assert.equal(claimDailyReceipt(s2, "acct-a", "photo-10", t1), "used");

  // Old days pruned; log stays tiny and out of the public view
  const s3 = seedState();
  claimDailyReceipt(s3, "acct-a", "old", new Date("2026-12-01T05:00:00Z"));
  claimDailyReceipt(s3, "acct-a", "new", t1);
  assert.equal(s3.receiptUseLog.length, 1, "old receipt days pruned");
  assert(!JSON.stringify(publicView(s3, null)).includes("receiptUseLog"));
  // Daily limit flag: ON by default, env off disables it
  assert.equal(receiptDailyLimitEnabled(undefined), true);
  assert.equal(receiptDailyLimitEnabled(""), true);
  assert.equal(receiptDailyLimitEnabled("on"), true);
  assert.equal(receiptDailyLimitEnabled(" ON "), true);
  assert.equal(receiptDailyLimitEnabled("true"), true);
  assert.equal(receiptDailyLimitEnabled("off"), false);
  assert.equal(receiptDailyLimitEnabled("OFF"), false);
  assert.equal(receiptDailyLimitEnabled(" off "), false);
  assert.equal(receiptDailyLimitEnabled("false"), false);
  assert.equal(receiptDailyLimitEnabled("0"), false);
  // BN message exists for the daily-limit error
  assert(translate("bn", "Today's receipt photo is already used. Please try tomorrow, or write it / say it by voice.")
    .includes("আজকের রসিদের ছবি"));
  // BN AI-check-carefully note on receipt result/preview
  assert(translate("bn", "AI read this receipt. It can make mistakes — please check every item and price carefully before you tap Add.")
    .includes("ভুল হতে পারে"));
}
ok("receipt AI: one per user per Dhaka day, retry same, release on provider fail");


// Calculation + security hardening (2026-12-31 testing round)
{
  const h = seedState();
  const [hMain, hB, hC, hD] = h.groups[0].members;
  applyAction(h, null, "createAccount",
    { memberId: hMain.id, email: "main-admin@example.com", password: "secret1" }, SETUP);
  applyAction(h, null, "createAccount",
    { memberId: hB.id, email: "hb@example.com", password: "secret1", code: h.groups[0].inviteCode }, SETUP);

  // Real calendar dates only; invalid dates are refused, not stored
  throws(() => applyAction(h, hMain.id, "addExpense",
    { product: "X", price: 100, date: "2026-02-31" }, SETUP), "correct date");
  throws(() => applyAction(h, hMain.id, "addExpense",
    { product: "X", price: 100, date: "2026-13-01" }, SETUP), "correct date");
  assert.equal(h.groups[0].expenses.length, 0);

  // Crafted price types are not prices; huge prices are refused
  for (const bad of [true, [500], { v: 500 }, "1e9", "0x10", -5, 0, 0.4, 1e12, "999999999999"])
    throws(() => applyAction(h, hMain.id, "addExpense",
      { product: "X", price: bad, date: "2026-12-01" }, SETUP), "correct price");
  assert.equal(h.groups[0].expenses.length, 0);
  // Object product name cannot be stored as "[object Object]"
  throws(() => applyAction(h, hMain.id, "addExpense",
    { product: { x: 1 }, price: 10, date: "2026-12-01" }, SETUP), "what you bought");

  // 1 taka split 4 ways: shares 1/0/0/0, balances zero, and a
  // 0-share participant still counts the purchase in flat total
  applyAction(h, hMain.id, "addExpense", { product: "Tiny", price: 1, date: "2026-12-01" }, SETUP);
  assert.deepEqual(h.groups[0].expenses[0].shares.map((x) => x.shareCents), [100, 0, 0, 0]);
  assert.equal([...balances(h.groups[0]).values()].reduce((a, b) => a + b, 0), 0);
  assert.equal(publicView(h, hD).flatTotalSpentCents, 100);
  assert.equal(publicView(h, hD).myTotalSpentCents, 0);

  // Ledger fuzz: balances zero-sum, shares sum to price, pairwise
  // due net equals each balance, payable never passes the due
  let seed = 42;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const ms = h.groups[0].members;
  for (let step = 0; step < 120; step++) {
    const actor = ms[Math.floor(rnd() * 4)];
    try {
      const r = rnd();
      if (r < 0.55) {
        const parts = ms.filter(() => rnd() < 0.7).map((m) => m.id);
        applyAction(h, actor.id, "addExpense",
          { product: "Item" + step, price: 1 + Math.floor(rnd() * 2000),
            date: "2026-12-01", participantIds: parts.length ? parts : undefined }, SETUP);
      } else if (r < 0.8) {
        const dues = whoWillPayWhom(h.groups[0])
          .filter((d) => d.fromId === actor.id && d.payableCents > 0);
        if (dues.length) {
          const d = dues[Math.floor(rnd() * dues.length)];
          applyAction(h, actor.id, "recordPayment",
            { toId: d.toId, amount: 1 + Math.floor(rnd() * (d.payableCents / 100)) }, SETUP);
        }
      } else {
        const waiting = h.groups[0].payments
          .filter((pay) => pay.status === "waiting" && pay.toId === actor.id);
        if (waiting.length)
          applyAction(h, actor.id, "decidePayment",
            { id: waiting[0].id, confirm: rnd() < 0.8 }, SETUP);
      }
    } catch { /* validation refusals are fine */ }
    const bal = balances(h.groups[0]);
    assert.equal([...bal.values()].reduce((a, b) => a + b, 0), 0);
    for (const e of h.groups[0].expenses)
      assert.equal(e.shares.reduce((a, x) => a + x.shareCents, 0), e.priceCents);
    const dues = whoWillPayWhom(h.groups[0]);
    for (const m of ms) {
      const net = dues.filter((d) => d.toId === m.id).reduce((a, d) => a + d.amountCents, 0)
        - dues.filter((d) => d.fromId === m.id).reduce((a, d) => a + d.amountCents, 0);
      assert.equal(net, bal.get(m.id));
    }
    for (const d of dues) assert(d.payableCents >= 0 && d.payableCents <= d.amountCents);
  }

  // Reset code kills the old password at once (stolen-password lockout)
  applyAction(h, hMain.id, "resetPassword", { id: hB.id }, SETUP);
  throws(() => applyAction(h, null, "login",
    { email: "hb@example.com", password: "secret1" }, SETUP), "not correct");

  // Malformed stored hash never crashes the password check
  assert.equal(checkPassword("secret1", "garbage"), false);
  assert.equal(checkPassword("secret1", "salt:not-hex!"), false);
  assert.equal(checkPassword("secret1", null), false);

  // Auth guessing guard: limit per key, window slides, keys separate
  const limiter = new AuthRateLimiter(3, 60_000);
  const t0 = 1_000_000;
  assert(limiter.allow("login:1.2.3.4:a@example.com", t0));
  assert(limiter.allow("login:1.2.3.4:a@example.com", t0 + 1));
  assert(limiter.allow("login:1.2.3.4:a@example.com", t0 + 2));
  assert.equal(limiter.allow("login:1.2.3.4:a@example.com", t0 + 3), false);
  assert(limiter.allow("login:1.2.3.4:b@example.com", t0 + 3), "other email unaffected");
  assert(limiter.allow("login:1.2.3.4:a@example.com", t0 + 61_000), "window slides");
  ok("hardening: real dates, strict prices, 0-share flat total, ledger fuzz, reset kills old password, auth rate limit");
}


// Delete safety: every delete needs the actor's own login password
// again, enforced on the server (no password / wrong password
// deletes nothing; correct password works).
{
  const d = seedState();
  const [dMain, dShihan, dSiam, dKamal] = d.groups[0].members;
  applyAction(d, null, "createAccount",
    { memberId: dMain.id, email: "main-admin@example.com", password: "secret1" }, SETUP);
  applyAction(d, null, "createAccount",
    { memberId: dShihan.id, email: "del-shihan@example.com", password: "secret1", code: d.groups[0].inviteCode }, SETUP);

  // Purchase delete: own entry, still needs password
  applyAction(d, dShihan.id, "addExpense", { product: "Rice", price: 400, date: "2026-12-31" }, SETUP);
  const dRice = d.groups[0].expenses[0];
  throws(() => applyAction(d, dShihan.id, "deleteExpense", { id: dRice.id, password: "" }, SETUP), "Wrong password");
  throws(() => applyAction(d, dShihan.id, "deleteExpense", { id: dRice.id, password: "wrong-pass" }, SETUP), "Wrong password");
  assert.equal(d.groups[0].expenses.length, 1, "blocked delete removed nothing");
  applyAction(d, dShihan.id, "deleteExpense", { id: dRice.id, password: "secret1" }, SETUP);
  assert.equal(d.groups[0].expenses.length, 0);

  // Payment delete: own waiting payment, still needs password
  applyAction(d, dMain.id, "addExpense", { product: "Oil", price: 400, date: "2026-12-31" }, SETUP);
  applyAction(d, dShihan.id, "recordPayment", { toId: dMain.id, amount: 50 }, SETUP);
  const dPay = d.groups[0].payments[0];
  throws(() => applyAction(d, dShihan.id, "deletePayment", { id: dPay.id, password: "" }, SETUP), "Wrong password");
  throws(() => applyAction(d, dShihan.id, "deletePayment", { id: dPay.id, password: "wrong-pass" }, SETUP), "Wrong password");
  assert.equal(d.groups[0].payments.length, 1, "blocked payment delete removed nothing");
  applyAction(d, dShihan.id, "deletePayment", { id: dPay.id, password: "secret1" }, SETUP);
  assert.equal(d.groups[0].payments.length, 0);

  // Remove flatmate: manager + Manager mode + password
  throws(() => applyAction(d, dMain.id, "removeMember", { id: dKamal.id, password: "" }, SETUP), "Wrong password");
  throws(() => applyAction(d, dMain.id, "removeMember", { id: dKamal.id, password: "wrong-pass" }, SETUP), "Wrong password");
  assert(d.groups[0].members.some((m) => m.id === dKamal.id), "blocked removal removed nobody");
  applyAction(d, dMain.id, "removeMember", { id: dKamal.id, password: "secret1" }, SETUP);
  assert(!d.groups[0].members.some((m) => m.id === dKamal.id));

  // Leave a flat (deletes own data there): password too
  applyAction(d, null, "createFlat",
    { flatName: "Second Mess", name: "Arif", email: "del-arif@example.com", password: "secret1" }, SETUP);
  const dFlatB = d.groups[1];
  applyAction(d, dShihan.id, "joinAnotherFlat", { code: dFlatB.inviteCode }, SETUP);
  const dShihanB = dFlatB.members.find((m) => m.name === "Shihan");
  throws(() => applyAction(d, dShihanB.id, "leaveFlat", { flatId: d.groups[0].id, password: "" }, SETUP), "Wrong password");
  throws(() => applyAction(d, dShihanB.id, "leaveFlat", { flatId: d.groups[0].id, password: "wrong-pass" }, SETUP), "Wrong password");
  assert(d.groups[0].members.some((m) => m.id === dShihan.id), "blocked leave kept membership");
  applyAction(d, dShihanB.id, "leaveFlat", { flatId: d.groups[0].id, password: "secret1" }, SETUP);
  assert(!d.groups[0].members.some((m) => m.id === dShihan.id));

  // Bangla wording for the new prompts + server message
  assert.equal(translate("bn", "Write your password to delete this purchase"),
    "এই কেনাকাটা মুছতে আপনার পাসওয়ার্ড লিখুন");
  assert(translateServerMessage(
    "Wrong password. Write your own login password to delete.", "bn").includes("ভুল পাসওয়ার্ড"));
  ok("delete safety: purchase/payment/remove/leave all need own password again, server-enforced");
}

// History language: old English sentences render fully in UI language
{
  const samples = [
    "Shouvik added Rice ৳1,000 (paid by Siam). Split between Shouvik, Siam. Each person pays ৳500.",
    "Shouvik added ডাল ৳100 (paid by Shouvik). Each person pays ৳33–৳34.",
    "Shouvik changed a purchase. Name: Rice → Basmati Rice. Price: ৳900 → ৳990. Date: 2026-12-30 → 2026-12-31. Paid by: Siam → Shouvik. Split between: Shouvik, Siam → Shouvik, Shihan, Siam",
    "Shouvik deleted Oil ৳200 (paid by Siam).",
    "Siam said: I paid Shouvik ৳500 by bKash. Comment: Paid at night 9, TrxID 9HX7. Waiting for Shouvik to confirm he got the money. ৳150 is extra advance after confirmation.",
    "Siam said: I paid Shouvik ৳200 by Cash (old note 7). Waiting for Shouvik to confirm he got the money.",
    "Shouvik confirmed he got ৳500 from Siam. This payment is finished.",
    "Shouvik said: I did not get ৳500 from Siam.",
    "Shouvik deleted a payment: Siam paid Shouvik ৳500 (was finished, so the due came back).",
    "Shouvik changed the flat name: Old Mess → New Flat.",
    "Siam joined the flat.",
    'Shouvik created the flat "Sunrise Mess" and is the main manager.',
    "Shouvik made Shihan a manager. Shihan can now do everything a manager can do.",
    "Shouvik removed Shihan's manager role. Shihan is a normal member now.",
    "Shouvik (manager) made a one-time code for Shihan to set a new password.",
    "Shihan logged in with a one-time code and must set a new password.",
    "Shihan set a new password.",
    "Shihan changed his password.",
    "Shihan saved his bKash / Nagad numbers.",
    "Shouvik (manager) made a new flat invite code.",
    "Shouvik is the main manager.",
    "Shouvik restored this flat from a backup and is the main manager.",
    "Shouvik (manager) restored a backup from 2026-12-31 (12 purchases, 3 payments). Members and accounts stayed the same.",
  ];
  const englishTemplate = /added|changed a purchase|deleted|Each person pays|Split between|Paid by|Waiting for|extra advance|confirmed he got|did not get|joined the flat|created the flat|main manager|manager role|one-time code|new password|changed his password|saved his|invite code|restored|purchases,|payments\)|Comment:/;
  for (const text of samples) {
    const bn = historyInfo(text, "bn");
    const shown = [bn.title, bn.detail, bn.amount,
      ...bn.changes.flatMap((c) => [c.label, c.from, c.to])].join(" ");
    assert(!englishTemplate.test(shown), `BN history still English: ${text} => ${shown}`);
    assert(/[\u0980-\u09FF]/.test(shown), `BN history has Bangla: ${shown}`);
    assert(!/[0-9]/.test(shown.replace(/9HX7|bKash/g, "")), `BN digits: ${shown}`);
    const en = historyInfo(text, "en");
    assert(en.title.length > 0, "EN history title");
  }
  // Names/products/comments as written; digits localize
  const bnPay = historyInfo(samples[4], "bn");
  assert(bnPay.detail.includes("Paid at night ৯"), bnPay.detail);
  assert(bnPay.amount === "৳৫০০", bnPay.amount);
  assert(historyInfo(samples[1], "bn").title.includes("ডাল"));
  assert(historyInfo(samples[0], "en").title === "Shouvik added Rice");
  ok("history language: all templates BN/EN, old entries, Bangla digits, names/comments kept");
}

// Version + What's new decision
{
  assert.equal(APP_VERSION, "1.0");
  assert.equal(WHATS_NEW.length, 3);
  assert.equal(whatsNewDecision(null, true), "show");
  assert.equal(whatsNewDecision(null, false), "mark-seen");
  assert.equal(whatsNewDecision("1.0", true), "hide");
  assert.equal(whatsNewDecision("0.9", true), "show");
  assert.equal(translate("bn", "Version {version}", { version: "১.০" }), "ভার্সন ১.০");
  for (const item of WHATS_NEW)
    assert(/[\u0980-\u09FF]/.test(translate("bn", item)), item);
  ok("version 1.0 + what's new once for existing users, new users skipped");
}

console.log(`\nAll ${passed} core checks passed.`);
