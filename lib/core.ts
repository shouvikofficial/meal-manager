import { randomBytes, scryptSync, timingSafeEqual, createHash } from "node:crypto";


export type Member = {
  id: string; name: string; isAdmin: boolean; isMainAdmin?: boolean; active: boolean;
  /** The one account (email + password) this flat membership belongs to.
   *  One account can have a membership in many flats; role is per flat.
   *  email/passwordHash below mirror the account for this membership. */
  accountId?: string | null;
  email: string | null; passwordHash: string | null; createdAt: string;
  /** One-time password reset code (hashed only) + expiry. Manager-issued:
   *  there is no email service, so no email reset is faked. If the main
   *  manager forgets and no other manager exists, an email service will
   *  be needed later — a manager can never reset the main manager. */
  resetCodeHash?: string | null; resetCodeExpiresAt?: string | null;
  /** Set after logging in with a one-time code: must set a new password. */
  mustChangePassword?: boolean;
  /** Own bKash / Nagad numbers (mirror of the account). Shown only to
   *  members of a flat this person belongs to — never logged out. */
  bkashNumber?: string | null; nagadNumber?: string | null;
};
export type Share = { memberId: string; shareCents: number };
export type Expense = {
  id: string; product: string; priceCents: number; payerId: string;
  shares: Share[]; date: string; addedBy: string; createdAt: string; updatedAt: string;
  /** Who this purchase is split between. Absent on old purchases = everyone at that time (their shares). */
  participants?: string[];
};
export type PaymentMethod = "cash" | "bkash" | "nagad";
export type Payment = {
  id: string; fromId: string; toId: string; amountCents: number; note: string;
  /** How the money was sent. Absent on old payments = cash. */
  method?: PaymentMethod;
  status: "waiting" | "confirmed" | "rejected"; addedBy: string;
  createdAt: string; decidedBy: string | null; decidedAt: string | null;
};
export type HistoryItem = { id: string; text: string; actorId: string | null; createdAt: string };
export type Session = {
  tokenHash: string; memberId: string; groupId?: string; expiresAt: string;
  /** One account, many flats: the account signed in, and the flat this
   *  session is looking at now (memberId = membership in that flat). */
  accountId?: string; activeFlatId?: string;
};
/** One device's Web Push subscription (browser endpoint + keys).
 *  Stored per account, never sent to any client. */
export type PushSubscriptionRecord = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  createdAt: string;
};

/** One login identity. The same email + password works in every flat
 *  the person belongs to; each flat keeps its own member record/role. */
export type Account = {
  id: string; email: string; passwordHash: string; createdAt: string;
  /** Display name, kept on the account so it survives leaving every
   *  flat (the create/join screen still knows who is signed in). */
  name?: string;
  resetCodeHash?: string | null; resetCodeExpiresAt?: string | null;
  mustChangePassword?: boolean;
  /** Own bKash / Nagad numbers for receiving due money. Per account,
   *  so they follow the person into every flat they belong to, and
   *  are shown only inside those flats. */
  bkashNumber?: string | null; nagadNumber?: string | null;
  /** Flat to open first at login: the last flat this account used. */
  lastFlatId?: string | null;
  /** Devices that turned notifications on for this account. Only
   *  used for the manual due reminder — nothing is sent automatically. */
  pushSubscriptions?: PushSubscriptionRecord[];
};

/** Last manual reminder in one flat, so the same pair/payment can
 *  be reminded at most once an hour. kind "due": receiver reminds
 *  debtor. kind "confirm": payer reminds receiver to confirm a
 *  waiting payment (receiverMemberId = payer who sent it,
 *  debtorMemberId = receiver who gets it, paymentId set). */
export type RemindRecord = {
  flatId: string; receiverMemberId: string; debtorMemberId: string;
  at: string; kind?: "due" | "confirm"; paymentId?: string;
};

/** One user's receipt-photo AI use on one Asia/Dhaka calendar day.
 *  Groq's free tier is only 100 requests/day for everyone together,
 *  so each user may read ONE receipt photo per day (Shouvik,
 *  2026-12-31; main manager included — same rule for all). The
 *  full-photo retry of the SAME photo carries the same receiptId
 *  and counts as the same receipt, never a second one. Stored in
 *  the DB state (not memory), so it survives restarts/deploys. */
export type ReceiptUseRecord = {
  /** Account id when the membership has one, else the member id —
   *  one person in many flats still gets one receipt a day. */
  userKey: string;
  /** Asia/Dhaka calendar date, YYYY-MM-DD. */
  date: string;
  receiptId: string;
  at: string;
};

/** One separate flat group. Its members/records never mix with another flat. */
export type Flat = {
  id: string; name: string;
  /** The first flat (Shouvik's). Only it uses the ADMIN_EMAIL main-manager rule. */
  original?: boolean;
  members: Member[]; expenses: Expense[]; payments: Payment[];
  history: HistoryItem[]; inviteCode: string;
};
export type State = {
  groups: Flat[]; sessions: Session[]; accounts?: Account[];
  /** Manual due-reminder rate limit (see RemindRecord). */
  remindLog?: RemindRecord[];
  /** Receipt-photo AI: one per user per day (see ReceiptUseRecord). */
  receiptUseLog?: ReceiptUseRecord[];
  /** Marker for the one-time fresh-start reset. Absent in older data. */
  resetEpoch?: string;
  /** Marker for the one-time move into separate flat groups. */
  groupsEpoch?: string;
  /** Marker for the one-time move to one account in many flats. */
  accountsEpoch?: string;
  /** Marker for the one-time move to whole-taka money (no poisha). */
  wholeTakaEpoch?: string;
};

export const RESET_EPOCH = "fresh-start-2026-12-29";
export const GROUPS_EPOCH = "flat-groups-2026-12-30";
export const ACCOUNTS_EPOCH = "one-account-many-flats-2026-12-30";
export const WHOLE_TAKA_EPOCH = "whole-taka-2026-12-30";
export const uid = (): string => randomBytes(9).toString("hex");
export const nowISO = (): string => new Date().toISOString();
/** Whole taka only (Shouvik, 2026-12-30): ৳772.38 → ৳772 and
 *  ৳772.50 → ৳773 (.50 or above rounds up, below rounds down).
 *  Money is still stored in cents, but every price, share, payment
 *  and due is a whole number of taka, so the amount shown is always
 *  the exact amount to pay — paying it clears the due fully, with
 *  no tiny poisha leftover. */
export const roundTakaCents = (cents: number): number =>
  Math.sign(cents) * Math.round(Math.abs(cents) / 100) * 100;
export const money = (cents: number): string =>
  "৳" + (roundTakaCents(cents) / 100).toLocaleString("en-US");

/* ---------- Receipt-photo AI: one per user per day ---------- */

/** The one-receipt-per-day limit is ON by default (Shouvik,
 *  2026-12-31: testing done, back on to protect the free AI
 *  quota). Only env RECEIPT_DAILY_LIMIT=off (or false/0/no)
 *  disables it, e.g. for testing photo after photo. */
export function receiptDailyLimitEnabled(
  value: string | undefined,
): boolean {
  return !["off", "false", "0", "no"].includes(
    (value ?? "").trim().toLowerCase());
}

/** Asia/Dhaka calendar date (YYYY-MM-DD) for an instant. The daily
 *  receipt resets at Dhaka midnight, wherever the server runs. */
export function dhakaDateKey(at: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric", month: "2-digit", day: "2-digit",
  }).format(at);
}

/**
 * Claim today's one receipt for this user. Call ONLY when a vision
 * call is about to be made (bad/too-big photo, signed out, or no
 * Groq key never reach here, so they never burn the day).
 * - "claimed": first use today, recorded now.
 * - "same": this exact photo again (the full-photo retry) — allowed,
 *   still the same one receipt.
 * - "used": a different photo already used today's receipt.
 * Old days are pruned so the log stays tiny.
 */
export function claimDailyReceipt(
  root: State, userKey: string, receiptId: string,
  at: Date = new Date(),
): "claimed" | "same" | "used" {
  const today = dhakaDateKey(at);
  const cutoff = dhakaDateKey(new Date(at.getTime() - 7 * 24 * 60 * 60 * 1000));
  root.receiptUseLog = (root.receiptUseLog ?? [])
    .filter((r) => r.date >= cutoff);
  const mine = root.receiptUseLog.find(
    (r) => r.userKey === userKey && r.date === today);
  if (mine) return mine.receiptId === receiptId ? "same" : "used";
  root.receiptUseLog.push({
    userKey, date: today, receiptId, at: at.toISOString(),
  });
  return "claimed";
}

/**
 * Give today's receipt back when the provider never actually read
 * anything (Groq quota/auth/model/not-configured): the user got no
 * reading, so the day is not spent. The route calls this only for a
 * claim made by that same request — a retry that fails after the
 * first reading succeeded must not erase the counted receipt.
 */
export function releaseDailyReceipt(
  root: State, userKey: string, receiptId: string,
): void {
  root.receiptUseLog = (root.receiptUseLog ?? []).filter(
    (r) => !(r.userKey === userKey && r.receiptId === receiptId));
}
const BAD_CODE = "This code is not working. Ask manager for the new flat invite code.";
/* Same one-time code, opened from an invite link (?invite=CODE):
   the easy error names the link, so a used/old link is clear. */
const BAD_LINK = "This invite link is not working. It may be used already. Ask manager for a new invite link.";
/** Bangla digits (০-৯) typed in the app → English digits for storage.
 *  Display conversion lives in lib/i18n.ts; kept local here so the
 *  server core has no UI imports. */
const BN_DIGITS = "০১২৩৪৫৬৭৮৯";
const toEnglishDigits = (v: string): string =>
  v.replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));
const toBanglaDigits = (v: string): string =>
  v.replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)]);

/**
 * One-time migration into separate flat groups (2026-12-30): old saved
 * data (one flat at the top level) becomes Group 1, "Shouvik's flat",
 * keeping members, accounts, roles, invite code, sessions and records
 * exactly as they were. Runs once; already-grouped data is untouched.
 */
export function migrateToGroups(state: State): boolean {
  const raw = state as unknown as Record<string, unknown>;
  if (Array.isArray(raw.groups)) {
    if (state.groupsEpoch === GROUPS_EPOCH) return false;
    state.groupsEpoch = GROUPS_EPOCH;
    return true;
  }
  if (!Array.isArray(raw.members)) return false;
  const flat: Flat = {
    id: uid(), name: "Shouvik's flat", original: true,
    members: raw.members as Member[],
    expenses: (raw.expenses as Expense[]) ?? [],
    payments: (raw.payments as Payment[]) ?? [],
    history: (raw.history as HistoryItem[]) ?? [],
    inviteCode: String(raw.inviteCode ?? randomBytes(4).toString("hex").toUpperCase()),
  };
  state.groups = [flat];
  state.sessions = ((raw.sessions as Session[]) ?? [])
    .map((x) => ({ ...x, groupId: flat.id }));
  state.groupsEpoch = GROUPS_EPOCH;
  delete raw.members; delete raw.expenses; delete raw.payments;
  delete raw.history; delete raw.inviteCode;
  return true;
}

/**
 * One-time migration to one account in many flats (2026-12-30): every
 * existing member with an email + password gets an account record, and
 * memberships with the same email are linked to the same account.
 * Members, roles, records, invite codes and sessions are kept exactly;
 * old sessions gain the account + their flat as the active flat, so a
 * person already logged in stays logged in, in the same flat.
 * Idempotent: running it again changes nothing.
 */
export function migrateAccounts(state: State): boolean {
  migrateToGroups(state);
  let changed = false;
  if (!Array.isArray(state.accounts)) { state.accounts = []; changed = true; }
  const byEmail = new Map<string, Account>();
  for (const a of state.accounts) byEmail.set(a.email.toLowerCase(), a);
  for (const g of state.groups) {
    for (const m of g.members) {
      if (!m.email || !m.passwordHash) continue;
      const email = m.email.toLowerCase();
      let account = byEmail.get(email);
      if (!account) {
        account = {
          id: uid(), email, passwordHash: m.passwordHash,
          createdAt: m.createdAt ?? nowISO(),
          resetCodeHash: m.resetCodeHash ?? null,
          resetCodeExpiresAt: m.resetCodeExpiresAt ?? null,
          mustChangePassword: m.mustChangePassword === true,
          lastFlatId: g.id,
        };
        state.accounts.push(account);
        byEmail.set(email, account);
        changed = true;
      }
      if (!account.name && m.name) { account.name = m.name; changed = true; }
      if (!account.bkashNumber && m.bkashNumber) { account.bkashNumber = m.bkashNumber; changed = true; }
      if (!account.nagadNumber && m.nagadNumber) { account.nagadNumber = m.nagadNumber; changed = true; }
      if (m.accountId !== account.id) { m.accountId = account.id; changed = true; }
      if (m.email !== email) { m.email = email; changed = true; }
      // The account password is the one password everywhere.
      if (m.passwordHash !== account.passwordHash) {
        m.passwordHash = account.passwordHash; changed = true;
      }
    }
  }
  for (const sess of state.sessions ?? []) {
    const flat = flatOfMember(state, sess.memberId);
    const member = flat?.members.find((m) => m.id === sess.memberId);
    if (member?.accountId && sess.accountId !== member.accountId) {
      sess.accountId = member.accountId; changed = true;
    }
    const active = sess.activeFlatId ?? sess.groupId ?? flat?.id;
    if (active && sess.activeFlatId !== active) { sess.activeFlatId = active; changed = true; }
    if (active && sess.groupId !== active) { sess.groupId = active; changed = true; }
  }
  if (state.accountsEpoch !== ACCOUNTS_EPOCH) {
    state.accountsEpoch = ACCOUNTS_EPOCH; changed = true;
  }
  return changed;
}

/** Every flat membership of one account: [{ flat, member }] in flat order. */
export function membershipsOf(root: State, accountId: string | null | undefined):
  { flat: Flat; member: Member }[] {
  if (!accountId) return [];
  const out: { flat: Flat; member: Member }[] = [];
  for (const flat of root.groups)
    for (const member of flat.members)
      if (member.active && member.accountId === accountId) out.push({ flat, member });
  return out;
}
export function accountByEmail(root: State, email: string): Account | null {
  migrateAccounts(root);
  migrateWholeTaka(root);
  return (root.accounts ?? []).find((a) => a.email === email.toLowerCase()) ?? null;
}
export function accountOfMember(root: State, member: Member | null): Account | null {
  if (!member) return null;
  migrateAccounts(root);
  migrateWholeTaka(root);
  if (member.accountId)
    return (root.accounts ?? []).find((a) => a.id === member.accountId) ?? null;
  return member.email ? accountByEmail(root, member.email) : null;
}
/** Keep the account and every membership mirror in step after a
 *  password / reset-code / must-change change. */
function syncIdentity(root: State, account: Account): void {
  for (const { member } of membershipsOf(root, account.id)) {
    member.email = account.email;
    member.passwordHash = account.passwordHash;
    member.resetCodeHash = account.resetCodeHash ?? null;
    member.resetCodeExpiresAt = account.resetCodeExpiresAt ?? null;
    member.mustChangePassword = account.mustChangePassword === true;
    member.bkashNumber = account.bkashNumber ?? null;
    member.nagadNumber = account.nagadNumber ?? null;
  }
}

/** A Bangladesh mobile number, or empty (numbers are optional).
 *  Spaces/dashes and a +880 / 880 start are accepted and cleaned to
 *  the normal 01XXXXXXXXX form. Anything else is refused. */
export function cleanBdNumber(raw: unknown, label: string): string | null {
  // Bangla digits typed in the app (০১৭…) are accepted like English ones.
  let n = toEnglishDigits(String(raw ?? "")).replace(/[\s-]/g, "");
  if (!n) return null;
  if (n.startsWith("+880")) n = "0" + n.slice(4);
  else if (n.startsWith("880") && n.length === 13) n = "0" + n.slice(3);
  if (!/^01[3-9]\d{8}$/.test(n))
    fail(`Please write a correct ${label} number, like 01712345678. Or leave it empty.`);
  return n;
}
export const paymentMethodLabel = (m: PaymentMethod | undefined): string =>
  m === "bkash" ? "bKash" : m === "nagad" ? "Nagad" : "Cash";
/** End every session of one account (all flats, all devices). */
function endAccountSessions(root: State, accountId: string): void {
  const memberIds = new Set(membershipsOf(root, accountId).map((x) => x.member.id));
  root.sessions = root.sessions.filter(
    (x) => x.accountId !== accountId && !memberIds.has(x.memberId));
}

/**
 * One-time fresh start (2026-12-29): first load after that deploy cleared
 * purchases/payments/history once. Kept for old data; the epoch is stored
 * so it never runs again. Also runs the groups migration first.
 */
export function applyOneTimeReset(state: State): boolean {
  let changed = migrateToGroups(state);
  changed = migrateAccounts(state) || changed;
  if (state.resetEpoch !== RESET_EPOCH) {
    for (const g of state.groups ?? []) {
      g.expenses = []; g.payments = []; g.history = [];
    }
    state.resetEpoch = RESET_EPOCH;
    changed = true;
  }
  changed = migrateWholeTaka(state) || changed;
  return changed;
}

/** Fresh invite code, different from every flat's current code. */
function freshInviteCode(root: State): string {
  let code = randomBytes(4).toString("hex").toUpperCase();
  while ((root.groups ?? []).some((g) => g.inviteCode.toUpperCase() === code))
    code = randomBytes(4).toString("hex").toUpperCase();
  return code;
}

export function seedState(): State {
  const names = ["Shouvik", "Shihan", "Siam", "Kamal"];
  return {
    groups: [{
      id: uid(), name: "Shouvik's flat", original: true,
      members: names.map((name, i) => ({
        id: uid(), name, isAdmin: i === 0, isMainAdmin: i === 0, active: true,
        email: null, passwordHash: null, createdAt: nowISO(),
      })),
      expenses: [], payments: [], history: [],
      inviteCode: randomBytes(4).toString("hex").toUpperCase(),
    }],
    sessions: [], accounts: [],
    resetEpoch: RESET_EPOCH,
    groupsEpoch: GROUPS_EPOCH,
    accountsEpoch: ACCOUNTS_EPOCH,
    wholeTakaEpoch: WHOLE_TAKA_EPOCH,
  };
}

/** The flat a member belongs to (member ids are unique across flats). */
export function flatOfMember(root: State, memberId: string | null): Flat | null {
  if (!memberId) return null;
  return root.groups.find((g) => g.members.some((m) => m.id === memberId)) ?? null;
}
export function originalFlat(root: State): Flat | undefined {
  // Undefined only when every flat was deleted.
  return root.groups.find((g) => g.original) ?? root.groups[0];
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  return salt + ":" + scryptSync(password, salt, 64).toString("hex");
}
export function checkPassword(password: string, stored: string | null): boolean {
  if (!stored || typeof password !== "string") return false;
  const [salt, hash] = stored.split(":");
  if (!salt || !hash || !/^[0-9a-f]+$/i.test(hash)) return false;
  const calc = scryptSync(password, salt, 64);
  const orig = Buffer.from(hash, "hex");
  return calc.length === orig.length && timingSafeEqual(calc, orig);
}
/* Fixed dummy hash for the unknown-email login path (timing only). */
const DUMMY_PASSWORD_HASH = "0".repeat(32) + ":" + "0".repeat(128);
export const tokenHash = (token: string): string => createHash("sha256").update(token).digest("hex");

/**
 * Login / invite-code guessing guard, used by the action route.
 * Counts attempts per key (IP + email for login, IP for invite
 * checks and account creation) in a sliding window; too many in
 * the window are refused with a wait message. In-memory per
 * server instance, like the voice limiter: on serverless it slows
 * guessing a lot without locking a real flatmate out for long.
 */
export class AuthRateLimiter {
  private hits = new Map<string, number[]>();
  private maxPerWindow: number;
  private windowMs: number;
  constructor(maxPerWindow = 20, windowMs = 10 * 60 * 1000) {
    this.maxPerWindow = maxPerWindow;
    this.windowMs = windowMs;
  }
  /** Record an attempt; false means "too many, wait a little". */
  allow(key: string, now = Date.now()): boolean {
    const recent = (this.hits.get(key) ?? [])
      .filter((ts) => now - ts < this.windowMs);
    if (recent.length >= this.maxPerWindow) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(key, recent);
    if (this.hits.size > 1000)
      for (const [k, v] of this.hits)
        if (!v.some((ts) => now - ts < this.windowMs)) this.hits.delete(k);
    return true;
  }
}

export function pruneHistory(root: State, now: Date = new Date()): void {
  migrateToGroups(root);
  const cut = new Date(now);
  cut.setMonth(cut.getMonth() - 2);
  for (const g of root.groups)
    g.history = g.history.filter((h) => new Date(h.createdAt) >= cut);
  root.sessions = root.sessions.filter((s) => new Date(s.expiresAt) > now);
}

/** Shouvik is the main manager. Older saved data has no flag: mark the first admin. */
export function ensureMainAdmin(state: Flat): void {
  if (state.members.some((m) => m.isMainAdmin)) return;
  const first = state.members.find((m) => m.isAdmin) ?? state.members[0];
  if (first) { first.isMainAdmin = true; first.isAdmin = true; }
}
export const isMainAdmin = (m: Member): boolean => m.isMainAdmin === true;

export function memberName(state: Flat, id: string): string {
  return state.members.find((m) => m.id === id)?.name ?? "Removed flatmate";
}
function addHistory(state: Flat, actorId: string | null, text: string): void {
  state.history.unshift({ id: uid(), text, actorId, createdAt: nowISO() });
}

/** Equal split in whole taka: shares always add up to the (rounded)
 *  price exactly. When it does not divide evenly, the first people
 *  pay ৳1 more — e.g. ৳100 between 3 = ৳34 + ৳33 + ৳33. */
export function splitShares(priceCents: number, memberIds: string[]): Share[] {
  const totalTaka = roundTakaCents(priceCents) / 100;
  const base = Math.floor(totalTaka / memberIds.length);
  let rest = totalTaka - base * memberIds.length;
  return memberIds.map((memberId) => {
    const extra = rest > 0 ? 1 : 0;
    if (rest > 0) rest--;
    return { memberId, shareCents: (base + extra) * 100 };
  });
}

/** Rewrite ৳ amounts inside an old history sentence to whole taka. */
const roundHistoryText = (text: string): string =>
  text.replace(/৳([0-9,]+(?:\.[0-9]+)?)/g, (_m, amt: string) =>
    money(Math.round(Number(amt.replace(/,/g, "")) * 100)));

/**
 * One-time move to whole-taka money (2026-12-30): every old price,
 * share and payment is rounded (.50 up, below down) and shares are
 * re-split in whole taka so they still add up to the price. Old
 * fractional dues become whole taka too, so paying the shown due
 * clears it fully — no confusing tiny leftover. History amounts are
 * rounded in the text as well. Idempotent via the epoch marker;
 * new records are already whole taka (see toCents/splitShares).
 */
export function migrateWholeTaka(state: State): boolean {
  migrateToGroups(state);
  if (state.wholeTakaEpoch === WHOLE_TAKA_EPOCH) return false;
  for (const g of state.groups ?? []) {
    for (const e of g.expenses ?? []) {
      e.priceCents = roundTakaCents(e.priceCents);
      const ids = (e.participants?.length ? e.participants
        : e.shares.map((x) => x.memberId));
      if (ids.length) e.shares = splitShares(e.priceCents, ids);
    }
    for (const pay of g.payments ?? [])
      pay.amountCents = roundTakaCents(pay.amountCents);
    for (const h of g.history ?? []) h.text = roundHistoryText(h.text);
  }
  state.wholeTakaEpoch = WHOLE_TAKA_EPOCH;
  return true;
}

/** Net cents per member: positive = will get back, negative = has due. */
export function balances(state: Flat): Map<string, number> {
  const bal = new Map<string, number>();
  for (const m of state.members) bal.set(m.id, 0);
  for (const e of state.expenses) {
    bal.set(e.payerId, (bal.get(e.payerId) ?? 0) + e.priceCents);
    for (const s of e.shares) bal.set(s.memberId, (bal.get(s.memberId) ?? 0) - s.shareCents);
  }
  for (const p of state.payments) {
    if (p.status !== "confirmed") continue;
    bal.set(p.fromId, (bal.get(p.fromId) ?? 0) + p.amountCents);
    bal.set(p.toId, (bal.get(p.toId) ?? 0) - p.amountCents);
  }
  return bal;
}

/** One member's total expense: only their own shares of purchases
 *  they are part of. A ৳1,000 purchase split between 2 of 3 members
 *  adds ৳500 to those two totals and ৳0 to the third. */
export function memberTotalShareCents(state: Flat, memberId: string): number {
  return state.expenses.reduce((sum, e) =>
    sum + (e.shares.find((x) => x.memberId === memberId)?.shareCents ?? 0), 0);
}

export type DueLine = {
  fromId: string; toId: string; amountCents: number;
  /** Total of payment requests already sent and waiting for the receiver. */
  waitingCents: number;
  /** Due not yet covered by a waiting payment: due − waiting
   *  (never below 0). A payment may be MORE than this: the extra
   *  is advance money that becomes a reverse due on confirmation. */
  payableCents: number;
};

/** Total waiting payment requests from one flatmate to another. */
export function waitingCents(state: Flat, fromId: string, toId: string): number {
  return state.payments
    .filter((p) => p.status === "waiting" && p.fromId === fromId && p.toId === toId)
    .reduce((s, p) => s + p.amountCents, 0);
}

/**
 * Who will pay whom, as DIRECT pair-by-pair debts.
 *
 * Each purchase makes every participant owe the payer their share,
 * and a confirmed payment cancels debt between that same pair.
 * Opposite debts between the SAME two people offset each other,
 * but a debt is never rerouted through a third flatmate.
 *
 * Why not one global netting (largest debtor pays largest
 * creditor)? It is mathematically equal in total, but nobody can
 * follow it. Example: Shouvik owed Siam ৳500 and Shihan owed Siam
 * ৳389; Shouvik then paid ৳3,000 split by 4 (৳750 each). Global
 * netting hid Siam's ৳750 share inside the ৳889 owed to him and
 * showed Siam still receiving ৳139 from someone else, so it looked
 * like Siam owed Shouvik nothing. Pairwise shows the real story:
 * Siam's ৳750 share first cancels Shouvik's ৳500 due to him, so
 * Siam will pay Shouvik ৳250; Shihan still pays Siam his own ৳389
 * and Shouvik his ৳750 share. A flatmate may therefore both pay
 * one person and receive from another — that is the direct ledger,
 * and the per-person balance still equals received minus paid.
 *
 * Waiting (unconfirmed) payments do not change the amount; they
 * only reduce the not-yet-covered part of that pair's line. A
 * payment bigger than the due is allowed (advance): once the
 * receiver confirms, this same pair netting flips the line, so
 * the extra shows as the receiver owing the payer, and future
 * purchases between the pair cancel against it first.
 */
export function whoWillPayWhom(state: Flat): DueLine[] {
  // Signed net per unordered pair: positive = first id owes second.
  const pairNet = new Map<string, { a: string; b: string; net: number }>();
  const addDebt = (fromId: string, toId: string, amountCents: number) => {
    if (fromId === toId || amountCents === 0) return;
    const [a, b] = fromId < toId ? [fromId, toId] : [toId, fromId];
    const key = `${a}\n${b}`;
    const entry = pairNet.get(key) ?? { a, b, net: 0 };
    entry.net += fromId === a ? amountCents : -amountCents;
    pairNet.set(key, entry);
  };
  for (const e of state.expenses)
    for (const s of e.shares) addDebt(s.memberId, e.payerId, s.shareCents);
  for (const p of state.payments)
    if (p.status === "confirmed") addDebt(p.toId, p.fromId, p.amountCents);

  const memberOrder = new Map(state.members.map((m, i) => [m.id, i]));
  const lines: DueLine[] = [];
  for (const { a, b, net } of pairNet.values()) {
    if (net === 0) continue;
    const fromId = net > 0 ? a : b;
    const toId = net > 0 ? b : a;
    const amountCents = Math.abs(net);
    const waiting = waitingCents(state, fromId, toId);
    lines.push({
      fromId, toId, amountCents,
      waitingCents: waiting,
      payableCents: Math.max(0, amountCents - waiting),
    });
  }
  lines.sort((x, y) =>
    y.amountCents - x.amountCents ||
    (memberOrder.get(x.fromId) ?? 0) - (memberOrder.get(y.fromId) ?? 0) ||
    (memberOrder.get(x.toId) ?? 0) - (memberOrder.get(y.toId) ?? 0));
  return lines;
}

/* ---------- Manual due-reminder push notifications ----------
   The ONLY notification in the app: a flatmate who is owed money taps
   Remind on that due line, and the debtor's phone gets one push.
   Nothing is ever sent automatically (no purchase/payment pushes).
   Sending itself lives in lib/push.ts (web-push, server only); here
   is the pure logic so tests can inject a mock sender. */

export const REMIND_COOLDOWN_MS = 60 * 60 * 1000; // same pair: 1 per hour
const MAX_PUSH_SUBSCRIPTIONS = 10; // devices per account, oldest dropped

export type PushPayload = { title: string; body: string; url: string; tag: string };
export type PushSendResult = { sent: number; goneEndpoints: string[] };
export type PushSender = (
  subscriptions: PushSubscriptionRecord[], payload: PushPayload,
) => Promise<PushSendResult>;

/** A checked, ready-to-send reminder (rate limit already recorded). */
export type RemindJob = {
  flatId: string; receiverMemberId: string; debtorMemberId: string;
  debtorName: string; targetAccountId: string; at: string;
  kind?: "due" | "confirm"; paymentId?: string;
  subscriptions: PushSubscriptionRecord[]; payload: PushPayload;
};

const BASE64URL = /^[A-Za-z0-9_-]+={0,2}$/;
/** Validate a browser PushSubscription JSON. Throws easy words. */
export function cleanPushSubscription(raw: unknown): PushSubscriptionRecord {
  const bad = () => fail("Notifications could not be turned on. Please try again.");
  const sub = (raw ?? {}) as Record<string, unknown>;
  const endpoint = clean(sub.endpoint, 2000);
  const keys = (sub.keys ?? {}) as Record<string, unknown>;
  const p256dh = clean(keys.p256dh, 200);
  const auth = clean(keys.auth, 100);
  let url: URL;
  try { url = new URL(endpoint); } catch { return bad(); }
  if (url.protocol !== "https:" || !p256dh || !auth ||
      !BASE64URL.test(p256dh) || !BASE64URL.test(auth)) return bad();
  // Real browser keys: p256dh is a 65-byte EC point, auth is 16 bytes.
  // Anything else can never receive a push, so refuse it at save time.
  try {
    if (Buffer.from(p256dh, "base64url").length !== 65 ||
        Buffer.from(auth, "base64url").length !== 16) return bad();
  } catch { return bad(); }
  return { endpoint, keys: { p256dh, auth }, createdAt: nowISO() };
}

/**
 * Check a Remind tap and record the rate limit. The actor must really
 * be the receiver of a current due from the target in the actor's
 * active flat — the amount always comes from the server's own due
 * calculation, never from the browser. Throws easy words when the
 * reminder cannot be sent (no due, too soon, debtor has no device
 * with notifications on, push not configured). On success the caller
 * sends job.subscriptions job.payload, then calls finishRemind.
 */
export function prepareRemind(
  root: State, actorId: string | null, targetMemberId: string,
  opts: { pushAvailable: boolean; now?: Date },
): RemindJob {
  migrateToGroups(root);
  migrateAccounts(root);
  migrateWholeTaka(root);
  const flat = flatOfMember(root, actorId);
  if (!flat) fail("Please log in first.");
  const state = flat as Flat;
  const actor = requireMember(state, actorId);
  if (actor.mustChangePassword) fail("Please set a new password first.");
  if (!opts.pushAvailable)
    fail("Notifications are not ready yet. Please try again later.");
  const target = state.members.find(
    (m) => m.id === clean(targetMemberId) && m.active);
  if (!target || target.id === actor.id)
    fail("You can remind only a flatmate who has due money to you.");
  const debtor = target as Member;
  const line = whoWillPayWhom(state).find(
    (d) => d.fromId === debtor.id && d.toId === actor.id);
  if (!line || line.amountCents <= 0)
    fail(`${debtor.name} has no due to you.`);
  const now = opts.now ?? new Date();
  // Keep the log small: yesterday's reminders no longer matter.
  root.remindLog = (root.remindLog ?? []).filter(
    (r) => now.getTime() - new Date(r.at).getTime() < 24 * 3600 * 1000);
  const last = root.remindLog.find((r) =>
    r.flatId === state.id && r.receiverMemberId === actor.id &&
    r.debtorMemberId === debtor.id && (r.kind ?? "due") === "due");
  if (last) {
    const waitMs = REMIND_COOLDOWN_MS - (now.getTime() - new Date(last.at).getTime());
    if (waitMs > 0) {
      const mins = Math.max(1, Math.ceil(waitMs / 60000));
      fail(`Please wait. You reminded ${debtor.name} a short time ago. You can remind again in ${mins} minutes.`);
    }
  }
  const targetAccount = accountOfMember(root, debtor);
  const subscriptions = targetAccount?.pushSubscriptions ?? [];
  if (!targetAccount || subscriptions.length === 0)
    fail(`${debtor.name} has not turned on notifications yet. Ask ${debtor.name} to turn it on in More → Your account.`);
  const at = now.toISOString();
  root.remindLog = [
    ...root.remindLog.filter((r) => r !== last),
    { flatId: state.id, receiverMemberId: actor.id, debtorMemberId: debtor.id, at, kind: "due" },
  ];
  return {
    flatId: state.id, receiverMemberId: actor.id, debtorMemberId: debtor.id,
    debtorName: debtor.name, targetAccountId: targetAccount.id, at,
    subscriptions: subscriptions.map((s) => ({ ...s, keys: { ...s.keys } })),
    payload: {
      // Clear at a glance in the notification bar: what it is in the
      // title, who + how much + what to do in the body. Bangla by
      // default (the app default), Bangla digits, flat name.
      title: "বাকি টাকা · Flat Manager",
      body: `${actor.name} তোমার কাছে ${toBanglaDigits(money(line.amountCents))} পাবে। ট্যাপ করে বাকি পেজে দেখো। (${state.name})`,
      url: "/?section=due",
      tag: `due-reminder-${state.id}-${actor.id}-${debtor.id}`,
    },
  };
}

/**
 * After sending: drop dead subscriptions (push service said 404/410)
 * from the debtor's account. If nothing was delivered at all, also
 * undo the rate-limit record so the receiver can try again.
 */
export function finishRemind(root: State, job: RemindJob, result: PushSendResult): void {
  if (result.goneEndpoints.length) {
    const account = (root.accounts ?? []).find((a) => a.id === job.targetAccountId);
    if (account?.pushSubscriptions)
      account.pushSubscriptions = account.pushSubscriptions.filter(
        (s) => !result.goneEndpoints.includes(s.endpoint));
  }
  if (result.sent === 0)
    root.remindLog = (root.remindLog ?? []).filter((r) =>
      !(r.flatId === job.flatId && r.receiverMemberId === job.receiverMemberId &&
        r.debtorMemberId === job.debtorMemberId && r.at === job.at));
}

/**
 * Whole reminder in one call, with the sender injected (tests pass a
 * mock; the API route splits prepare/send/finish across its locked
 * transactions so the database lock is never held while sending).
 */
export async function deliverDueReminder(
  root: State, actorId: string | null, targetMemberId: string,
  sender: PushSender, opts: { pushAvailable: boolean; now?: Date },
): Promise<{ message: string; sent: number }> {
  const job = prepareRemind(root, actorId, targetMemberId, opts);
  let result: PushSendResult;
  try {
    result = await sender(job.subscriptions, job.payload);
  } catch {
    result = { sent: 0, goneEndpoints: [] };
  }
  finishRemind(root, job, result);
  if (result.sent === 0)
    fail("Reminder could not be sent. Please try again.");
  return { message: `Reminder sent to ${job.debtorName}.`, sent: result.sent };
}

/**
 * Payment-confirmation reminder (user-approved second notification,
 * still manual only): the payer of a WAITING payment taps Remind and
 * the receiver gets one push to confirm. Server verifies the payment
 * is really waiting in the actor's flat and the actor is its payer;
 * amount comes from the payment record. 1/hour per payment.
 */
export function prepareConfirmRemind(
  root: State, actorId: string | null, paymentId: string,
  opts: { pushAvailable: boolean; now?: Date },
): RemindJob {
  migrateToGroups(root);
  migrateAccounts(root);
  migrateWholeTaka(root);
  const flat = flatOfMember(root, actorId);
  if (!flat) fail("Please log in first.");
  const state = flat as Flat;
  const actor = requireMember(state, actorId);
  if (actor.mustChangePassword) fail("Please set a new password first.");
  if (!opts.pushAvailable)
    fail("Notifications are not ready yet. Please try again later.");
  const payment = state.payments.find((p) => p.id === clean(paymentId));
  if (!payment || payment.status !== "waiting" || payment.fromId !== actor.id)
    fail("You can remind only about your own waiting payment.");
  const receiver = state.members.find((m) => m.id === payment.toId && m.active);
  if (!receiver) fail("You can remind only about your own waiting payment.");
  const now = opts.now ?? new Date();
  root.remindLog = (root.remindLog ?? []).filter(
    (r) => now.getTime() - new Date(r.at).getTime() < 24 * 3600 * 1000);
  const last = root.remindLog.find((r) =>
    r.flatId === state.id && r.kind === "confirm" && r.paymentId === payment.id);
  if (last) {
    const waitMs = REMIND_COOLDOWN_MS - (now.getTime() - new Date(last.at).getTime());
    if (waitMs > 0) {
      const mins = Math.max(1, Math.ceil(waitMs / 60000));
      fail(`Please wait. You reminded ${receiver.name} a short time ago. You can remind again in ${mins} minutes.`);
    }
  }
  const targetAccount = accountOfMember(root, receiver);
  const subscriptions = targetAccount?.pushSubscriptions ?? [];
  if (!targetAccount || subscriptions.length === 0)
    fail(`${receiver.name} has not turned on notifications yet. Ask ${receiver.name} to turn it on in More → Your account.`);
  const at = now.toISOString();
  root.remindLog = [
    ...root.remindLog.filter((r) => r !== last),
    { flatId: state.id, receiverMemberId: actor.id, debtorMemberId: receiver.id,
      at, kind: "confirm", paymentId: payment.id },
  ];
  return {
    flatId: state.id, receiverMemberId: actor.id, debtorMemberId: receiver.id,
    debtorName: receiver.name, targetAccountId: targetAccount.id, at,
    kind: "confirm", paymentId: payment.id,
    subscriptions: subscriptions.map((s) => ({ ...s, keys: { ...s.keys } })),
    payload: {
      title: "পেমেন্ট নিশ্চিত করুন · Flat Manager",
      body: `${actor.name} ${toBanglaDigits(money(payment.amountCents))} দিয়েছে। ট্যাপ করে confirm করুন। (${state.name})`,
      url: "/?section=due",
      tag: `confirm-reminder-${state.id}-${payment.id}`,
    },
  };
}

export async function deliverConfirmReminder(
  root: State, actorId: string | null, paymentId: string,
  sender: PushSender, opts: { pushAvailable: boolean; now?: Date },
): Promise<{ message: string; sent: number }> {
  const job = prepareConfirmRemind(root, actorId, paymentId, opts);
  let result: PushSendResult;
  try {
    result = await sender(job.subscriptions, job.payload);
  } catch {
    result = { sent: 0, goneEndpoints: [] };
  }
  finishRemind(root, job, result);
  if (result.sent === 0)
    fail("Reminder could not be sent. Please try again.");
  return { message: `Reminder sent to ${job.debtorName}.`, sent: result.sent };
}

export function calendarMonth(state: Flat, year: number, month: number) {
  // month: 0-11. Returns per-day totals and purchases for that month.
  const days: Record<number, { totalCents: number; expenses: Expense[] }> = {};
  let monthTotalCents = 0;
  for (const e of state.expenses) {
    const d = new Date(e.date + "T12:00:00");
    if (d.getFullYear() === year && d.getMonth() === month) {
      const day = d.getDate();
      days[day] = days[day] ?? { totalCents: 0, expenses: [] };
      days[day].totalCents += e.priceCents;
      days[day].expenses.push(e);
      monthTotalCents += e.priceCents;
    }
  }
  return { days, monthTotalCents };
}

export class AppError extends Error {}
function fail(msg: string): never { throw new AppError(msg); }

function requireMember(state: Flat, actorId: string | null): Member {
  const m = state.members.find((x) => x.id === actorId && x.active);
  if (!m) fail("Please log in first.");
  return m as Member;
}
/* Text from the browser: only a real string (or a plain number,
   e.g. a code typed as digits) counts. Objects/arrays/booleans
   become empty, so a crafted request cannot store "[object Object]"
   as a product name or turn true into a ৳1 price. */
const clean = (v: unknown, max = 120): string =>
  (typeof v === "string" ? v : typeof v === "number" && Number.isFinite(v) ? String(v) : "")
    .trim().slice(0, max);
/* Biggest price/amount the app accepts: ৳10 crore. Far above any
   real flat purchase, low enough that a crafted 1e12 price cannot
   wreck balances or overflow whole-taka arithmetic. */
const MAX_TAKA = 100_000_000;
function toCents(v: unknown): number {
  // Price/amount may be typed with Bangla digits or a comma (১,২৩০).
  // Only a plain number or a plain digit string counts: true, [500],
  // "1e9" and "0x10" are not prices.
  let taka: number;
  if (typeof v === "number") taka = v;
  else if (typeof v === "string") {
    const cleaned = toEnglishDigits(v).replace(/[,\s৳]/g, "");
    if (!/^\d+(\.\d+)?$/.test(cleaned)) fail("Please write a correct price.");
    taka = Number(cleaned);
  } else fail("Please write a correct price.");
  // Whole taka: 772.38 is saved as 772, 772.50 as 773.
  const n = Math.round(taka) * 100;
  if (!Number.isFinite(n) || n <= 0 || n > MAX_TAKA * 100)
    fail("Please write a correct price.");
  return n;
}

export type AuthOptions = {
  /** Main admin email (ADMIN_EMAIL env). Creating/logging in with it = main admin. */
  adminEmail?: string;
  /** Fallback one-time code, used only when ADMIN_EMAIL is not set. */
  setupCode?: string;
  /** Local dev without a database: allow claiming main admin with no email/code set. */
  localDev?: boolean;
  /** Current session token, so switching flat replaces this session. */
  sessionToken?: string | null;
  /** Signed-in account id from the session. Needed when the account
   *  is in no flat right now (left/deleted its last flat): it can
   *  still create or join a flat without a second password. */
  accountId?: string | null;
};

/** One-time reset code like "KJTC-62PD" (no confusing 0/O/1/I letters). */
export function makeResetCode(): { code: string; raw: string } {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const raw = [...randomBytes(8)].map((b) => alphabet[b % alphabet.length]).join("");
  return { code: raw.slice(0, 4) + "-" + raw.slice(4), raw };
}

/** Names a new flatmate may claim. Only ever sent after a correct invite code. */
export function joinOptions(state: Flat): { id: string; name: string }[] {
  return state.members
    .filter((m) => m.active && !m.passwordHash && !isMainAdmin(m))
    .map((m) => ({ id: m.id, name: m.name }));
}

/**
 * Full delete of one member from one flat (manager removal, and a
 * member leaving by himself): his purchases, payments involving
 * him, his shares (remaining purchases re-split equally among their
 * remaining participants), his history and his member record go.
 * Other flats are untouched. The login account ALWAYS stays —
 * removal deletes only this flat's membership and data, never the
 * account. Open sessions move to another of his flats, or become
 * no-flat sessions (create/join screen) when none is left, and
 * email + password login keeps working either way.
 * Returns his remaining memberships.
 */
function removeMemberData(
  root: State, flat: Flat, t: Member, fallbackId: string,
): { flat: Flat; member: Member }[] {
  flat.expenses = flat.expenses
    .filter((e) => e.payerId !== t.id)
    .flatMap((e) => {
      const rest = e.shares.filter((x) => x.memberId !== t.id).map((x) => x.memberId);
      if (rest.length === 0) return [];
      return [{
        ...e,
        participants: e.participants?.filter((id) => id !== t.id),
        shares: splitShares(e.priceCents, rest),
        addedBy: e.addedBy === t.id ? fallbackId : e.addedBy,
      }];
    });
  flat.payments = flat.payments
    .filter((pay) => pay.fromId !== t.id && pay.toId !== t.id)
    .map((pay) => ({
      ...pay,
      addedBy: pay.addedBy === t.id ? fallbackId : pay.addedBy,
      decidedBy: pay.decidedBy === t.id ? null : pay.decidedBy,
    }));
  flat.history = flat.history.filter(
    (h) => h.actorId !== t.id && !h.text.includes(t.name));
  flat.members = flat.members.filter((m) => m.id !== t.id);
  const tAccount = t.accountId
    ? (root.accounts ?? []).find((a) => a.id === t.accountId) ?? null : null;
  const remaining = tAccount ? membershipsOf(root, tAccount.id) : [];
  if (tAccount && remaining.length > 0) {
    const next = remaining.find((x) => x.flat.id === tAccount.lastFlatId) ?? remaining[0];
    for (const sess of root.sessions) {
      if (sess.memberId === t.id ||
          (sess.accountId === tAccount.id && sess.activeFlatId === flat.id)) {
        sess.memberId = next.member.id;
        sess.groupId = next.flat.id;
        sess.activeFlatId = next.flat.id;
        sess.accountId = tAccount.id;
      }
    }
    if (tAccount.lastFlatId === flat.id) tAccount.lastFlatId = next.flat.id;
  } else if (tAccount) {
    // No flat left, but the account always stays: sessions become
    // no-flat sessions so he can create or join a flat straight away.
    for (const sess of root.sessions) {
      if (sess.memberId === t.id ||
          (sess.accountId === tAccount.id && sess.activeFlatId === flat.id)) {
        sess.memberId = "";
        sess.groupId = undefined;
        sess.activeFlatId = undefined;
        sess.accountId = tAccount.id;
      }
    }
    if (tAccount.lastFlatId === flat.id) tAccount.lastFlatId = null;
  } else {
    // Member had no login account: only his sessions in this flat go.
    root.sessions = root.sessions.filter((x) => x.memberId !== t.id);
  }
  return remaining;
}

/** A session for an account that is in no flat right now. */
function startAccountSession(
  root: State, account: Account, replaceToken?: string | null,
): string {
  if (replaceToken)
    root.sessions = root.sessions.filter((x) => x.tokenHash !== tokenHash(replaceToken));
  const token = randomBytes(32).toString("hex");
  root.sessions.push({
    tokenHash: tokenHash(token), memberId: "", accountId: account.id,
    expiresAt: new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString(),
  });
  return token;
}

/** The signed-in account when it has no flat membership to show
 *  (left/deleted its last flat), else null. */
export function accountForToken(root: State, token: string | null): Account | null {
  if (!token) return null;
  migrateToGroups(root);
  migrateAccounts(root);
  migrateWholeTaka(root);
  const sess = root.sessions.find((x) => x.tokenHash === tokenHash(token) && new Date(x.expiresAt) > new Date());
  if (!sess?.accountId) return null;
  if (memberForToken(root, token)) return null;
  return (root.accounts ?? []).find((a) => a.id === sess.accountId) ?? null;
}

/** All write actions. Returns { sessionToken? } for login/create. Throws AppError with easy words.
 *  The flat is always found on the server from the session / invite code —
 *  a group id from the browser is never trusted. */
export function applyAction(
  root: State, actorId: string | null, action: string,
  args: Record<string, unknown>, opts: AuthOptions = {},
): { sessionToken?: string; message: string;
     joinOptions?: { id: string; name: string }[]; flatName?: string; resetCode?: string;
     backupPreview?: BackupPreview;
} {
  const adminEmail = (opts.adminEmail ?? "").trim().toLowerCase();
  migrateToGroups(root);
  migrateAccounts(root);
  migrateWholeTaka(root);
  pruneHistory(root);
  for (const g of root.groups) ensureMainAdmin(g);
  // Codes are shown with Bangla digits in Bangla mode; accept both.
  const flatByCode = (code: string) =>
    root.groups.find((g) => g.inviteCode.toUpperCase() ===
      toEnglishDigits(code).toUpperCase()) ?? null;
  // One email + password = one account, in as many flats as he joins.
  // An email that already has an account joins with the same account
  // when the password is correct; a wrong password joins nothing.
  const resolveAccount = (email: string, password: string): Account => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail("Please write a correct email.");
    if (password.length < 6) fail("Password must be at least 6 letters or numbers.");
    const existing = (root.accounts ?? []).find((a) => a.email === email);
    if (existing) {
      if (!checkPassword(password, existing.passwordHash))
        fail("This email already has an account, but the password is not correct. Please write your account password.");
      return existing;
    }
    const account: Account = {
      id: uid(), email, passwordHash: hashPassword(password),
      createdAt: nowISO(), lastFlatId: null,
    };
    root.accounts = [...(root.accounts ?? []), account];
    return account;
  };
  const actorMemberEarly = (): Member | null => {
    const flat = flatOfMember(root, actorId);
    return flat?.members.find((m) => m.id === actorId && m.active) ?? null;
  };
  /** Signed-in account, also when it is in no flat right now. */
  const actorAccountEarly = (): Account | null => {
    const me = actorMemberEarly();
    if (me) {
      const account = accountOfMember(root, me);
      if (account) return account;
    }
    if (opts.accountId)
      return (root.accounts ?? []).find((a) => a.id === opts.accountId) ?? null;
    return null;
  };
  /** Logged-in identity, or the email+password identity from the form. */
  const identityFor = (email: string, password: string): Account => {
    const account = actorAccountEarly();
    if (account) return account;
    return resolveAccount(email, password);
  };
  const linkMember = (member: Member, account: Account): void => {
    member.accountId = account.id;
    member.email = account.email;
    member.passwordHash = account.passwordHash;
    member.active = true;
    if (!account.name) account.name = member.name;
  };
  const alreadyInFlat = (account: Account, flat: Flat): boolean =>
    flat.members.some((m) => m.active && m.accountId === account.id);

  if (action === "checkInviteCode") {
    // Logged-out visitors see no names until a flat invite code is correct.
    // An invite link carries the same one-time code; checking it here
    // does not burn it, only a successful join does.
    const flat = flatByCode(clean(args.code));
    if (!flat) fail(args.viaLink === true ? BAD_LINK : BAD_CODE);
    const myAccount = actorAccountEarly();
    if (myAccount && alreadyInFlat(myAccount, flat as Flat))
      fail("You are already in this flat. Use Switch flat to open it.");
    return {
      message: "Code is correct. Choose your name.",
      joinOptions: joinOptions(flat), flatName: flat.name,
    };
  }


  if (action === "checkBackupFile") {
    // Logged-out preview for "Restore from backup" in Create account.
    // Only the file the visitor chose is read; no flat data is shown.
    const backup = parseBackup(args.backup);
    return { message: "Backup file is correct.", backupPreview: backupPreview(backup) };
  }

  if (action === "restoreAsNewFlat") {
    const yourName = clean(args.name, 40);
    const email = clean(args.email).toLowerCase();
    const password = String(args.password ?? "");
    if (!yourName) fail("Please write your name.");
    const backup = parseBackup(args.backup);
    const account = identityFor(email, password);
    // A brand-new flat from the backup. No existing flat is touched,
    // and no account or password comes from the backup file.
    const flat: Flat = {
      id: uid(), name: backup.flatName,
      members: backup.members.map((m) => ({
        id: uid(), name: m.name, isAdmin: false, active: true,
        email: null, passwordHash: null, createdAt: nowISO(),
      })),
      expenses: [], payments: [], history: [],
      inviteCode: freshInviteCode(root),
    };
    let creator = flat.members.find(
      (m) => m.name.toLowerCase() === yourName.toLowerCase());
    if (!creator) {
      creator = {
        id: uid(), name: yourName, isAdmin: false, active: true,
        email: null, passwordHash: null, createdAt: nowISO(),
      };
      flat.members.push(creator);
    }
    creator.isAdmin = true;
    creator.isMainAdmin = true;
    linkMember(creator, account);
    restoreBackupInto(flat, creator, backup);
    addHistory(flat, creator.id,
      `${creator.name} restored this flat from a backup and is the main manager.`);
    root.groups.push(flat);
    return {
      sessionToken: startSession(root, creator.id, flat.id, opts.sessionToken),
      message: `Welcome, ${creator.name}. Your flat is restored.`,
    };
  }

  if (action === "createFlat") {
    const flatName = clean(args.flatName, 40);
    const yourName = clean(args.name, 40);
    const email = clean(args.email).toLowerCase();
    const password = String(args.password ?? "");
    if (!flatName) fail("Please write your flat name.");
    const meNow = actorMemberEarly();
    const account = identityFor(email, password);
    const name = yourName || meNow?.name || account.name || "";
    if (!name) fail("Please write your name.");
    if (!account.name) account.name = name;
    const creator: Member = {
      id: uid(), name, isAdmin: true, isMainAdmin: true, active: true,
      accountId: account.id, email: account.email,
      passwordHash: account.passwordHash, createdAt: nowISO(),
    };
    const flat: Flat = {
      id: uid(), name: flatName, members: [creator],
      expenses: [], payments: [], history: [], inviteCode: freshInviteCode(root),
    };
    root.groups.push(flat);
    addHistory(flat, creator.id, `${name} created the flat "${flatName}" and is the main manager.`);
    return {
      sessionToken: startSession(root, creator.id, flat.id, opts.sessionToken),
      message: `Welcome, ${name}. Your flat is ready.`,
    };
  }

  if (action === "createAccount" || action === "joinAnotherFlat") {
    // Join a flat: logged out with email + password (a new account, or
    // the same account when the email already has one and the password
    // is correct), or logged in with no second password at all.
    const email = clean(args.email).toLowerCase();
    const password = String(args.password ?? "");
    const code = toEnglishDigits(clean(args.code)).toUpperCase();
    const orig = originalFlat(root);
    const claimingOriginalMain = action === "createAccount" && !!orig?.original &&
      (args.mainManager === true ||
        orig.members.some((m) => m.id === clean(args.memberId) && isMainAdmin(m)));
    const state: Flat | null = claimingOriginalMain
      ? (orig as Flat) : flatByCode(code);
    if (!state) fail(args.viaLink === true ? BAD_LINK : BAD_CODE);
    const flat = state as Flat;
    const account = identityFor(email, password);
    if (alreadyInFlat(account, flat))
      fail("You are already in this flat. Use Switch flat to open it.");

    let member: Member | undefined;
    const claimId = args.mainManager === true
      ? (flat.members.find((m) => isMainAdmin(m))?.id ?? "")
      : clean(args.memberId);
    const meNow = actorMemberEarly();
    const newName = clean(args.name, 40) ||
      (action === "joinAnotherFlat" ? meNow?.name ?? account.name ?? "" : "");
    if (claimId) {
      member = flat.members.find((m) => m.id === claimId);
      if (!member) fail("This name was not found.");
      if (member.passwordHash || member.accountId)
        fail("This person already has an account. Please log in.");
      if (isMainAdmin(member)) {
        if (!flat.original)
          fail("This name is for the main manager of that flat.");
        if (adminEmail) {
          if (account.email !== adminEmail)
            fail("This name is for the main manager. Use the main manager email.");
        } else if (opts.setupCode) {
          if (code !== opts.setupCode.toUpperCase())
            fail("Admin secret code is not correct.");
        } else if (!opts.localDev) {
          fail("Main manager is not ready yet. Please set the main manager email (ADMIN_EMAIL) on Vercel.");
        }
      }
    } else {
      if (!newName) fail("Please write your name.");
      const removed = flat.members.find((m) => !m.active && !m.accountId &&
        m.name.toLowerCase() === newName.toLowerCase());
      if (removed) { member = removed; }
      else {
        if (flat.members.some((m) => m.active && m.name.toLowerCase() === newName.toLowerCase()))
          fail("This name is already in the flat. Choose your name from the list.");
        member = { id: uid(), name: newName, isAdmin: false, active: true, email: null, passwordHash: null, createdAt: nowISO() };
        flat.members.push(member);
      }
    }
    linkMember(member, account);
    // One-time invite code per flat: a successful join burns that flat's
    // code and a new one is made automatically. Checking does not burn it.
    if (!isMainAdmin(member)) flat.inviteCode = freshInviteCode(root);
    addHistory(flat, member.id, `${member.name} joined the flat.`);
    return {
      sessionToken: startSession(root, member.id, flat.id, opts.sessionToken),
      message: `Welcome, ${member.name}. You are now in ${flat.name}.`,
    };
  }

  if (action === "login") {
    const email = clean(args.email).toLowerCase();
    const account = (root.accounts ?? []).find((a) => a.email === email) ?? null;
    if (!account) {
      // Same slow password check as a real account, so reply timing
      // does not reveal whether the email has an account.
      checkPassword(String(args.password ?? ""), DUMMY_PASSWORD_HASH);
      fail("Email or password is not correct.");
    }
    const acct = account as Account;
    const mine = membershipsOf(root, acct.id);
    const given = String(args.password ?? "");
    if (mine.length === 0) {
      // Account kept after leaving/deleting its last flat: correct
      // password lands on the create/join screen, still signed in.
      if (!checkPassword(given, acct.passwordHash))
        fail("Email or password is not correct.");
      return {
        sessionToken: startAccountSession(root, acct),
        message: `Welcome back, ${acct.name ?? "friend"}.`,
      };
    }
    // Open the last flat he used, or his first flat.
    const chosen = mine.find((x) => x.flat.id === acct.lastFlatId) ?? mine[0];
    const { flat, member: m } = chosen;
    if (!checkPassword(given, acct.passwordHash)) {
      // Or a manager-given one-time code, typed instead of the password.
      const code = toEnglishDigits(given).replace(/[-\s]/g, "").toUpperCase();
      if (acct.resetCodeHash && code && tokenHash(code) === acct.resetCodeHash) {
        if (!acct.resetCodeExpiresAt || new Date(acct.resetCodeExpiresAt) <= new Date())
          fail("This code is finished. Ask your flat manager for a new code.");
        // One time only: the code dies now, a new password must be set.
        acct.resetCodeHash = null; acct.resetCodeExpiresAt = null;
        acct.mustChangePassword = true;
        syncIdentity(root, acct);
        endAccountSessions(root, acct.id);
        addHistory(flat, m.id, `${m.name} logged in with a one-time code and must set a new password.`);
        return {
          sessionToken: startSession(root, m.id, flat.id),
          message: `Welcome, ${m.name}. Please set a new password.`,
        };
      }
      fail("Email or password is not correct.");
    }
    // ADMIN_EMAIL rule: original flat only, never a new flat.
    const original = mine.find((x) => x.flat.original);
    if (original && adminEmail && email === adminEmail && !isMainAdmin(original.member)) {
      for (const x of original.flat.members) x.isMainAdmin = false;
      original.member.isMainAdmin = true; original.member.isAdmin = true;
      addHistory(original.flat, original.member.id, `${original.member.name} is the main manager.`);
    }
    return { sessionToken: startSession(root, m.id, flat.id), message: `Welcome back, ${m.name}.` };
  }

  // Signed in but in no flat (left/deleted the last one): only
  // create/join above, plus logout and finishing a password reset.
  if (!actorMemberEarly()) {
    const acct = actorAccountEarly();
    if (acct && action === "logout") {
      endAccountSessions(root, acct.id);
      return { message: "You are logged out." };
    }
    if (acct && action === "setNewPassword") {
      if (!acct.mustChangePassword)
        fail("Use Change password in Your account.");
      const password = String(args.password ?? "");
      if (password.length < 6) fail("Password must be at least 6 letters or numbers.");
      if (args.confirm !== undefined && String(args.confirm) !== password)
        fail("The two passwords are not the same. Please write again.");
      acct.passwordHash = hashPassword(password);
      acct.mustChangePassword = false;
      acct.resetCodeHash = null; acct.resetCodeExpiresAt = null;
      endAccountSessions(root, acct.id);
      return {
        sessionToken: startAccountSession(root, acct),
        message: "New password saved. Welcome back.",
      };
    }
  }

  // Everything below works only inside the actor's own flat.
  const actorFlat = flatOfMember(root, actorId);
  if (!actorFlat) fail("Please log in first.");
  const state = actorFlat as Flat;
  const actor = requireMember(state, actorId);
  /* Manager mode: managers normally see the simple member view.
     Manager powers work only when the request says Manager mode is
     on (toggle in More, remembered per device/flat). This protects
     against accidental manager actions; it is not a lock against
     the manager himself. */
  const managerMode = args.managerMode === true;
  const canManage = actor.isAdmin && managerMode;
  const needManagerMode = (): never =>
    fail("Manager mode is off. Turn on Manager mode in More first.");
  const requireManager = (msg: string): void => {
    if (!actor.isAdmin) fail(msg);
    if (!managerMode) needManagerMode();
  };
  /* Delete safety: every delete (purchase, payment, removing a
     flatmate, leaving a flat) needs the actor's own login password
     again, checked here on the server — never only in the dialog.
     The password is only checked, never stored or logged. Deleting
     a whole flat keeps its own message below. */
  const requireDeletePassword = (): void => {
    if (!checkPassword(String(args.password ?? ""), actor.passwordHash))
      fail("Wrong password. Write your own login password to delete.");
  };

  if (action === "logout") {
    const account = accountOfMember(root, actor);
    if (account) endAccountSessions(root, account.id);
    else root.sessions = root.sessions.filter((x) => x.memberId !== actor.id);
    return { message: "You are logged out." };
  }

  if (action === "switchFlat") {
    // The server checks membership: a flat id from the browser is only
    // honoured when this account really belongs to that flat.
    const account = accountOfMember(root, actor);
    if (!account) fail("Please log in first.");
    const target = membershipsOf(root, (account as Account).id)
      .find((x) => x.flat.id === clean(args.flatId));
    if (!target) fail("You are not in that flat.");
    const t = target as { flat: Flat; member: Member };
    return {
      sessionToken: startSession(root, t.member.id, t.flat.id, opts.sessionToken),
      message: `You are now in ${t.flat.name}.`,
    };
  }

  // After a one-time code login, nothing else works until a new
  // password is set (enforced here, not only by the screen).
  if (actor.mustChangePassword && action !== "setNewPassword")
    fail("Please set a new password first.");

  if (action === "setNewPassword") {
    if (!actor.mustChangePassword)
      fail("Use Change password in Your account.");
    const password = String(args.password ?? "");
    if (password.length < 6) fail("Password must be at least 6 letters or numbers.");
    if (args.confirm !== undefined && String(args.confirm) !== password)
      fail("The two passwords are not the same. Please write again.");
    const account = accountOfMember(root, actor);
    if (account) {
      account.passwordHash = hashPassword(password);
      account.mustChangePassword = false;
      account.resetCodeHash = null; account.resetCodeExpiresAt = null;
      syncIdentity(root, account);
      endAccountSessions(root, account.id);
    } else {
      actor.passwordHash = hashPassword(password);
      actor.mustChangePassword = false;
      actor.resetCodeHash = null; actor.resetCodeExpiresAt = null;
      root.sessions = root.sessions.filter((x) => x.memberId !== actor.id);
    }
    addHistory(state, actor.id, `${actor.name} set a new password.`);
    return {
      sessionToken: startSession(root, actor.id, state.id),
      message: "New password saved. Welcome back.",
    };
  }

  if (action === "changePassword") {
    if (!checkPassword(String(args.currentPassword ?? ""), actor.passwordHash))
      fail("Your current password is not correct.");
    const password = String(args.newPassword ?? "");
    if (password.length < 6) fail("New password must be at least 6 letters or numbers.");
    if (args.confirm !== undefined && String(args.confirm) !== password)
      fail("The two new passwords are not the same. Please write again.");
    const account = accountOfMember(root, actor);
    if (account) {
      account.passwordHash = hashPassword(password);
      account.resetCodeHash = null; account.resetCodeExpiresAt = null;
      syncIdentity(root, account);
      endAccountSessions(root, account.id);
    } else {
      actor.passwordHash = hashPassword(password);
      actor.resetCodeHash = null; actor.resetCodeExpiresAt = null;
      root.sessions = root.sessions.filter((x) => x.memberId !== actor.id);
    }
    addHistory(state, actor.id, `${actor.name} changed his password.`);
    return {
      sessionToken: startSession(root, actor.id, state.id),
      message: "Password changed.",
    };
  }

  if (action === "verifyOwnPassword") {
    // Gate for sensitive own-account edits (bKash/Nagad numbers):
    // the edit fields open only after the login password checks out.
    if (!checkPassword(String(args.password ?? ""), actor.passwordHash))
      fail("Wrong password. Write your own login password.");
    return { message: "Password correct. Now you can write your numbers." };
  }

  if (action === "savePaymentNumbers") {
    // Own numbers only — nobody can write another flatmate's number.
    // Adding or changing them always needs the login password again,
    // checked here on the server; the password is never stored/logged.
    if (!checkPassword(String(args.password ?? ""), actor.passwordHash))
      fail("Wrong password. Write your own login password.");
    // Stored on the one account, mirrored to every membership.
    const bkashNumber = cleanBdNumber(args.bkashNumber, "bKash");
    const nagadNumber = cleanBdNumber(args.nagadNumber, "Nagad");
    const account = accountOfMember(root, actor);
    if (account) {
      account.bkashNumber = bkashNumber;
      account.nagadNumber = nagadNumber;
      syncIdentity(root, account);
    } else {
      actor.bkashNumber = bkashNumber;
      actor.nagadNumber = nagadNumber;
    }
    addHistory(state, actor.id, `${actor.name} saved his bKash / Nagad numbers.`);
    return { message: "bKash / Nagad numbers saved." };
  }

  if (action === "savePushSubscription") {
    // Own account only: this device will get due reminders for the
    // logged-in account. The same device endpoint is removed from
    // any other account first, so a shared phone never receives the
    // previous person's reminders.
    const account = accountOfMember(root, actor);
    if (!account) fail("Please log in first.");
    const sub = cleanPushSubscription(args.subscription);
    for (const a of root.accounts ?? [])
      if (a.id !== (account as Account).id && a.pushSubscriptions)
        a.pushSubscriptions = a.pushSubscriptions.filter(
          (s) => s.endpoint !== sub.endpoint);
    const mine = ((account as Account).pushSubscriptions ?? [])
      .filter((s) => s.endpoint !== sub.endpoint);
    (account as Account).pushSubscriptions =
      [...mine, sub].slice(-MAX_PUSH_SUBSCRIPTIONS);
    return { message: "Notifications are on. Flatmates can remind you about due money." };
  }

  if (action === "removePushSubscription") {
    // Own account only: naming someone else's endpoint removes
    // nothing from their account.
    const account = accountOfMember(root, actor);
    if (!account) fail("Please log in first.");
    const endpoint = clean(args.endpoint, 2000);
    if ((account as Account).pushSubscriptions)
      (account as Account).pushSubscriptions =
        (account as Account).pushSubscriptions!.filter(
          (s) => s.endpoint !== endpoint);
    return { message: "Notifications are off on this device." };
  }

  if (action === "resetPassword") {
    requireManager("Only a manager can give a password reset code.");
    const target = state.members.find((m) => m.id === clean(args.id) && m.active);
    if (!target) fail("This flatmate was not found.");
    const t = target as Member;
    if (t.id === actor.id || (t.accountId && t.accountId === actor.accountId))
      fail("For your own password, use Change password in Your account.");
    if (!t.passwordHash) fail(`${t.name} has no account yet.`);
    // One password for every flat, so a main manager of any flat is
    // protected: no manager in another flat can reset his password.
    const tAccount = accountOfMember(root, t);
    const mainSomewhere = tAccount
      ? membershipsOf(root, tAccount.id).some((x) => isMainAdmin(x.member))
      : isMainAdmin(t);
    if (mainSomewhere)
      fail(`${t.name} is the main manager. His password cannot be reset by a manager.`);
    const { code, raw } = makeResetCode();
    /* The old password dies now, not only after the code is used:
       a reset is also how a stolen password is locked out. Until
       the code is used (24h) only the code can log in; if it
       expires, a manager makes a new one. */
    const deadPassword = hashPassword(randomBytes(32).toString("hex"));
    if (tAccount) {
      tAccount.passwordHash = deadPassword;
      tAccount.mustChangePassword = true;
      tAccount.resetCodeHash = tokenHash(raw);
      tAccount.resetCodeExpiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
      syncIdentity(root, tAccount);
      endAccountSessions(root, tAccount.id);
    } else {
      t.passwordHash = deadPassword;
      t.mustChangePassword = true;
      t.resetCodeHash = tokenHash(raw);
      t.resetCodeExpiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
      root.sessions = root.sessions.filter((x) => x.memberId !== t.id);
    }
    addHistory(state, actor.id,
      `${actor.name} (manager) made a one-time code for ${t.name} to set a new password.`);
    return {
      resetCode: code,
      message: `One-time code made for ${t.name}.`,
    };
  }


  if (action === "checkBackup" || action === "restoreBackup") {
    requireManager("Only a manager can restore a backup.");
    // Fully checked on the server before anything changes.
    const backup = parseBackup(args.backup);
    if (action === "checkBackup") {
      return { message: "Backup file is correct.", backupPreview: backupPreview(backup) };
    }
    if (!checkPassword(String(args.password ?? ""), actor.passwordHash))
      fail("Wrong password. Write your own login password to restore the backup.");
    restoreBackupInto(state, actor, backup);
    return { message: "Backup restored. Purchases, payments and history are back." };
  }

  if (action === "renameFlat") {
    if (!isMainAdmin(actor)) fail("Only the main manager can change the flat name.");
    if (!managerMode) needManagerMode();
    const name = clean(args.name, 40);
    if (!name) fail("Please write the flat name.");
    if (name !== state.name) {
      addHistory(state, actor.id, `${actor.name} changed the flat name: ${state.name} → ${name}.`);
      state.name = name;
    }
    return { message: "Flat name saved." };
  }

  if (action === "addExpense" || action === "editExpense") {
    // Split between: no list sent = everyone (normal case). A list is
    // checked on the server: real active flatmates only, no repeats,
    // at least one person. Order follows the member list.
    const checkedParticipants = (raw: unknown): string[] | null => {
      if (raw === undefined || raw === null) return null;
      if (!Array.isArray(raw)) fail("Please choose who this purchase is split between.");
      const wanted = new Set(raw.map((x) => clean(x)));
      const ids = state.members.filter((m) => m.active && wanted.has(m.id)).map((m) => m.id);
      if (ids.length !== wanted.size)
        fail("One chosen person was not found. Please choose again.");
      if (ids.length === 0)
        fail("Choose at least one person for the split.");
      return ids;
    };
    const namesOf = (ids: string[]) => ids.map((id) => memberName(state, id)).join(", ");
    const product = clean(args.product, 80);
    if (!product) fail("Please write what you bought.");
    const priceCents = toCents(args.price);
    const dateRaw = clean(args.date, 10);
    // A real calendar date only: 2026-02-31 and 2026-13-01 would
    // break the Monthly calendar, so they are refused, not stored.
    const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(dateRaw)
      ? new Date(dateRaw + "T12:00:00Z") : null;
    const dateOk = !!parsedDate && !Number.isNaN(parsedDate.getTime()) &&
      parsedDate.toISOString().slice(0, 10) === dateRaw;
    if (dateRaw && !dateOk) fail("Please write a correct date.");
    const date = dateRaw || nowISO().slice(0, 10);
    if (action === "addExpense") {
      let payerId = actor.id; // normal member: always paid by you
      if (actor.isAdmin && !managerMode && clean(args.payerId) &&
          clean(args.payerId) !== actor.id) needManagerMode();
      if (canManage && clean(args.payerId)) {
        const p = state.members.find((m) => m.id === clean(args.payerId) && m.active);
        if (!p) fail("Please choose who paid.");
        payerId = (p as Member).id;
      }
      const everyone = state.members.filter((m) => m.active).map((m) => m.id);
      const splitIds = checkedParticipants(args.participantIds) ?? everyone;
      const e: Expense = {
        id: uid(), product, priceCents, payerId, shares: splitShares(priceCents, splitIds),
        participants: splitIds,
        date, addedBy: actor.id, createdAt: nowISO(), updatedAt: nowISO(),
      };
      state.expenses.unshift(e);
      const splitNote = splitIds.length < everyone.length
        ? ` Split between ${namesOf(splitIds)}.` : "";
      const shareAmounts = e.shares.map((x) => x.shareCents);
      const eachNote = Math.min(...shareAmounts) === Math.max(...shareAmounts)
        ? money(shareAmounts[0])
        : `${money(Math.min(...shareAmounts))}–${money(Math.max(...shareAmounts))}`;
      addHistory(state, actor.id, `${actor.name} added ${product} ${money(priceCents)} (paid by ${memberName(state, payerId)}).${splitNote} Each person pays ${eachNote}.`);
      return { message: `${product} added.` };
    }
    const e = state.expenses.find((x) => x.id === clean(args.id));
    if (!e) fail("This purchase was not found.");
    const exp = e as Expense;
    if (!canManage && exp.addedBy !== actor.id) {
      if (actor.isAdmin) needManagerMode();
      fail("You can change only your own entry.");
    }
    const oldParticipants = exp.participants ?? exp.shares.map((s) => s.memberId);
    const newParticipants = checkedParticipants(args.participantIds);
    const changes: string[] = [];
    if (newParticipants && newParticipants.join(",") !== [...oldParticipants].sort(
      (a, b) => state.members.findIndex((m) => m.id === a) - state.members.findIndex((m) => m.id === b)).join(","))
      changes.push(`Split between: ${namesOf(oldParticipants)} → ${namesOf(newParticipants)}`);
    if (exp.product !== product) changes.push(`Name: ${exp.product} → ${product}`);
    if (exp.priceCents !== priceCents) changes.push(`Price: ${money(exp.priceCents)} → ${money(priceCents)}`);
    if (exp.date !== date) changes.push(`Date: ${exp.date} → ${date}`);
    if (actor.isAdmin && !managerMode && clean(args.payerId) &&
        clean(args.payerId) !== exp.payerId) needManagerMode();
    if (canManage && clean(args.payerId) && clean(args.payerId) !== exp.payerId) {
      const p = state.members.find((m) => m.id === clean(args.payerId));
      if (!p) fail("Please choose who paid.");
      changes.push(`Paid by: ${memberName(state, exp.payerId)} → ${(p as Member).name}`);
      exp.payerId = (p as Member).id;
    }
    exp.product = product; exp.priceCents = priceCents; exp.date = date;
    if (newParticipants) exp.participants = newParticipants;
    exp.shares = splitShares(priceCents, newParticipants ?? oldParticipants);
    exp.updatedAt = nowISO();
    addHistory(state, actor.id, `${actor.name} changed a purchase. ${changes.join(". ") || "No change."}`);
    return { message: "Purchase saved." };
  }

  if (action === "deleteExpense") {
    const idx = state.expenses.findIndex((x) => x.id === clean(args.id));
    if (idx < 0) fail("This purchase was not found.");
    const e = state.expenses[idx];
    if (!canManage && e.addedBy !== actor.id) {
      if (actor.isAdmin) needManagerMode();
      fail("You can delete only your own entry.");
    }
    requireDeletePassword();
    state.expenses.splice(idx, 1);
    addHistory(state, actor.id, `${actor.name} deleted ${e.product} ${money(e.priceCents)} (paid by ${memberName(state, e.payerId)}).`);
    return { message: "Purchase deleted." };
  }

  if (action === "recordPayment") {
    const toId = clean(args.toId);
    let fromId = actor.id; // normal member pays from own account
    if (actor.isAdmin && !managerMode && clean(args.fromId) &&
        clean(args.fromId) !== actor.id) needManagerMode();
    if (canManage && clean(args.fromId)) fromId = clean(args.fromId);
    if (fromId === toId) fail("You cannot pay yourself.");
    const amountCents = toCents(args.amount);
    const due = whoWillPayWhom(state).find((l) => l.fromId === fromId && l.toId === toId);
    const waiting = waitingCents(state, fromId, toId);
    const fromName = memberName(state, fromId);
    const toName = memberName(state, toId);
    const mine = fromId === actor.id;
    if (!due) {
      if (waiting > 0)
        fail(mine
          ? `All your due is waiting for ${toName} to confirm.`
          : `All of ${fromName}'s due is waiting for ${toName} to confirm.`);
      fail(`${fromName} has no due to ${toName}.`);
    }
    // Many payment requests can wait at the same time, one amount at a
    // time. A payment may be MORE than the due (advance): due ৳350,
    // paid ৳500 — after the receiver confirms, the extra ৳150 stays
    // as advance (the pair line flips: receiver will pay payer ৳150)
    // and future purchases between them cancel against it first.
    // Safety against recording the same money twice: once waiting
    // requests already cover the whole due (advance included), no
    // new request for this pair until the receiver confirms/rejects
    // or a new purchase raises the due above the waiting total.
    const line = due as DueLine;
    if (line.payableCents <= 0) {
      const extraWaiting = Math.max(0, waiting - line.amountCents);
      if (extraWaiting > 0)
        fail(mine
          ? `Your due and ${money(extraWaiting)} extra advance are waiting for ${toName} to confirm. Please wait for the confirmation.`
          : `${fromName}'s due and ${money(extraWaiting)} extra advance are waiting for ${toName} to confirm. Please wait for the confirmation.`);
      fail(mine
        ? `All your due is waiting for ${toName} to confirm.`
        : `All of ${fromName}'s due is waiting for ${toName} to confirm.`);
    }
    const extraCents = Math.max(0, waiting + amountCents - line.amountCents);
    const methodRaw = clean(args.method, 10).toLowerCase();
    if (methodRaw && methodRaw !== "cash" && methodRaw !== "bkash" && methodRaw !== "nagad")
      fail("Please choose Cash, bKash or Nagad.");
    const method = (methodRaw || "cash") as PaymentMethod;
    const p: Payment = {
      id: uid(), fromId, toId, amountCents, note: clean(args.note, 160), method,
      status: "waiting", addedBy: actor.id, createdAt: nowISO(), decidedBy: null, decidedAt: null,
    };
    state.payments.unshift(p);
    addHistory(state, actor.id, `${memberName(state, fromId)} said: I paid ${memberName(state, toId)} ${money(amountCents)} by ${paymentMethodLabel(method)}${p.note ? `. Comment: ${p.note}` : ""}. Waiting for ${memberName(state, toId)} to confirm he got the money.${extraCents > 0 ? ` ${money(extraCents)} is extra advance after confirmation.` : ""}`);
    return { message: extraCents > 0
      ? `Waiting for ${memberName(state, toId)} to confirm he got the money. ${money(extraCents)} extra will stay as advance.`
      : `Waiting for ${memberName(state, toId)} to confirm he got the money.` };
  }

  if (action === "decidePayment") {
    const p = state.payments.find((x) => x.id === clean(args.id));
    if (!p) fail("This payment was not found.");
    const pay = p as Payment;
    if (pay.status !== "waiting") fail("This payment is already finished. It cannot be changed.");
    if (pay.fromId === actor.id) fail("You cannot confirm your own payment.");
    if (pay.toId !== actor.id && !canManage) {
      if (actor.isAdmin) needManagerMode();
      fail("Only the person who got the money can confirm it.");
    }
    const ok = args.confirm === true;
    pay.status = ok ? "confirmed" : "rejected";
    pay.decidedBy = actor.id; pay.decidedAt = nowISO();
    addHistory(state, actor.id, ok
      ? `${memberName(state, pay.toId)} confirmed he got ${money(pay.amountCents)} from ${memberName(state, pay.fromId)}. This payment is finished.`
      : `${memberName(state, pay.toId)} said: I did not get ${money(pay.amountCents)} from ${memberName(state, pay.fromId)}.`);
    return { message: ok ? "Thank you. This payment is finished." : "Okay. The due is still there." };
  }

  if (action === "deletePayment") {
    const idx = state.payments.findIndex((x) => x.id === clean(args.id));
    if (idx < 0) fail("This payment was not found.");
    const p = state.payments[idx];
    if (p.status === "confirmed" && !canManage) {
      if (actor.isAdmin) needManagerMode();
      fail("A finished payment cannot be deleted by flatmates. Only a manager can delete it if needed.");
    }
    if (p.status !== "confirmed" && !canManage && p.addedBy !== actor.id) {
      if (actor.isAdmin) needManagerMode();
      fail("You can delete only your own entry.");
    }
    requireDeletePassword();
    state.payments.splice(idx, 1);
    addHistory(state, actor.id, `${actor.name} deleted a payment: ${memberName(state, p.fromId)} paid ${memberName(state, p.toId)} ${money(p.amountCents)} (${p.status === "confirmed" ? "was finished, so the due came back" : p.status}).`);
    return { message: "Payment deleted." };
  }

  if (action === "setAdminRole") {
    requireManager("Only a manager can make another flatmate a manager.");
    const target = state.members.find((m) => m.id === clean(args.id) && m.active);
    if (!target) fail("This flatmate was not found.");
    const t = target as Member;
    if (args.makeAdmin === true) {
      if (t.isAdmin) fail(`${t.name} is already a manager.`);
      // Security: the acting manager must write his own login password.
      // The entered password is only checked, never stored or logged.
      if (!checkPassword(String(args.password ?? ""), actor.passwordHash))
        fail("Wrong password. Write your own login password to make a manager.");
      t.isAdmin = true;
      addHistory(state, actor.id, `${actor.name} made ${t.name} a manager. ${t.name} can now do everything a manager can do.`);
      return { message: `${t.name} is now a manager.` };
    }
    if (isMainAdmin(t)) fail(`${t.name} is the main manager. His main manager role cannot be removed.`);
    if (t.id === actor.id) fail("You cannot remove your own manager role. Ask another manager.");
    if (!t.isAdmin) fail(`${t.name} is not a manager.`);
    t.isAdmin = false;
    addHistory(state, actor.id, `${actor.name} removed ${t.name}'s manager role. ${t.name} is a normal member now.`);
    return { message: `${t.name} is a normal member now.` };
  }

  if (action === "removeMember") {
    requireManager("Only a manager can remove a flatmate.");
    const target = state.members.find((m) => m.id === clean(args.id));
    if (!target) fail("This flatmate was not found.");
    const t = target as Member;
    if (isMainAdmin(t)) fail(`${t.name} is the main manager. He cannot be removed.`);
    if (t.id === actor.id) fail("You cannot remove yourself.");
    requireDeletePassword();
    // Full delete from this flat only (see removeMemberData). His
    // account and login always stay: open sessions move to another
    // of his flats, or to the create/join screen if none is left.
    removeMemberData(root, state, t, actor.id);
    return { message: `${t.name} removed from this flat. All his information in this flat is deleted. His account stays.` };
  }

  if (action === "leaveFlat" || action === "deleteFlat") {
    // Leave / delete one of the actor's OTHER flats from the dots
    // menu in More → Your flats. The flat he is entered in now
    // (this session's active flat, found on the server) can never
    // be removed — he must switch to another flat first.
    // Membership is checked here, never trusted from the browser.
    const account = accountOfMember(root, actor);
    if (!account) fail("Please log in first.");
    const acct = account as Account;
    const wanted = clean(args.flatId) || state.id;
    const mine = membershipsOf(root, acct.id).find((x) => x.flat.id === wanted);
    if (!mine) fail("You are not in that flat.");
    const { flat, member: me } = mine;
    if (flat.id === state.id)
      fail("You are in this flat now. Switch to another flat first.");

    if (action === "leaveFlat") {
      // Own-account action: member and manager can leave; Manager
      // mode is not needed (it guards acting on other people).
      if (isMainAdmin(me))
        fail("You are the main manager of this flat, so you cannot leave it. Delete this flat instead, or stay as main manager.");
      requireDeletePassword();
      const flatName = flat.name;
      const fallback = flat.members.find((m) => m.id !== me.id && isMainAdmin(m))?.id
        ?? flat.members.find((m) => m.id !== me.id)?.id ?? me.id;
      // Same full delete as a manager removal, but his account and
      // other flats always stay. He stays entered in the flat he
      // is in now — only the other flat is removed.
      removeMemberData(root, flat, me, fallback);
      return {
        sessionToken: startSession(root, actor.id, state.id, opts.sessionToken),
        message: `You left ${flatName}. You are now in ${state.name}.`,
      };
    }

    // Delete the whole flat: main manager only, Manager mode on,
    // and his login password again. Everyone's data in this flat
    // goes; every account and other flat stays.
    if (!isMainAdmin(me))
      fail("Only the main manager can delete this flat. You can leave this flat instead.");
    if (!managerMode) needManagerMode();
    if (!checkPassword(String(args.password ?? ""), actor.passwordHash))
      fail("Wrong password. Write your own login password to delete this flat.");
    const flatName = flat.name;
    const memberAccounts = flat.members
      .map((m) => m.accountId
        ? (root.accounts ?? []).find((a) => a.id === m.accountId) ?? null : null)
      .filter((a): a is Account => !!a);
    root.groups = root.groups.filter((g) => g.id !== flat.id);
    root.remindLog = (root.remindLog ?? []).filter((r) => r.flatId !== flat.id);
    // Move every open session that was looking at this flat to
    // another flat of that account, or to the create/join screen.
    for (const a of memberAccounts) {
      const remaining = membershipsOf(root, a.id);
      const next = remaining.find((x) => x.flat.id === a.lastFlatId) ?? remaining[0];
      for (const sess of root.sessions) {
        if (sess.accountId !== a.id || sess.activeFlatId !== flat.id) continue;
        if (next) {
          sess.memberId = next.member.id;
          sess.groupId = next.flat.id;
          sess.activeFlatId = next.flat.id;
        } else {
          sess.memberId = "";
          sess.groupId = undefined;
          sess.activeFlatId = undefined;
        }
      }
      if (a.lastFlatId === flat.id) a.lastFlatId = next?.flat.id ?? null;
    }
    // He stays entered in the flat he is in now.
    return {
      sessionToken: startSession(root, actor.id, state.id, opts.sessionToken),
      message: `${flatName} is deleted. You are now in ${state.name}.`,
    };
  }

  if (action === "newInviteCode") {
    requireManager("Only a manager can do this.");
    state.inviteCode = freshInviteCode(root);
    addHistory(state, actor.id, `${actor.name} (manager) made a new flat invite code.`);
    return { message: "New invite code made." };
  }

  return fail("This action was not found.");
}

function startSession(
  root: State, memberId: string, groupId: string,
  replaceToken?: string | null,
): string {
  migrateAccounts(root);
  migrateWholeTaka(root);
  const flat = root.groups.find((g) => g.id === groupId);
  const member = flat?.members.find((m) => m.id === memberId);
  const account = member ? accountOfMember(root, member) : null;
  if (account) account.lastFlatId = groupId;
  if (replaceToken)
    root.sessions = root.sessions.filter((x) => x.tokenHash !== tokenHash(replaceToken));
  const token = randomBytes(32).toString("hex");
  root.sessions.push({
    tokenHash: tokenHash(token), memberId, groupId,
    accountId: account?.id, activeFlatId: groupId,
    expiresAt: new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString(),
  });
  return token;
}

export function memberForToken(root: State, token: string | null): Member | null {
  if (!token) return null;
  migrateToGroups(root);
  migrateAccounts(root);
  migrateWholeTaka(root);
  const sess = root.sessions.find((x) => x.tokenHash === tokenHash(token) && new Date(x.expiresAt) > new Date());
  if (!sess) return null;
  const flat = flatOfMember(root, sess.memberId);
  const member = flat?.members.find((m) => m.id === sess.memberId && m.active);
  if (member) return member;
  // Membership was removed: fall back to another flat of the account.
  if (sess.accountId) {
    const mine = membershipsOf(root, sess.accountId);
    const next = mine.find((x) => x.flat.id === sess.activeFlatId) ?? mine[0];
    if (next) {
      sess.memberId = next.member.id;
      sess.groupId = next.flat.id;
      sess.activeFlatId = next.flat.id;
      return next.member;
    }
    // No flat left: keep the session as a no-flat session (the
    // account can create/join) when the account still exists.
    if ((root.accounts ?? []).some((a) => a.id === sess.accountId)) {
      sess.memberId = "";
      sess.groupId = undefined;
      sess.activeFlatId = undefined;
    }
  }
  return null;
}


/**
 * Restorable backup (manager / main manager only): one JSON file with
 * the flat's members (name + role only), purchases, payments and
 * history. Never includes passwords/hashes, sessions, the invite code,
 * emails or reset codes. Restore replaces purchases/payments/history
 * in the manager's own flat only; members and accounts stay.
 */
export const BACKUP_SIGNATURE = "flat-manager-backup";
export const BACKUP_VERSION = 1;
const BACKUP_MAX_CHARS = 2_000_000;
const BAD_BACKUP = "This is not a correct Flat Manager backup file. Please choose the backup file you downloaded from this app.";

export type BackupPreview = {
  flatName: string; exportedAt: string;
  members: number; memberNames: string[];
  purchases: number; payments: number; history: number;
};
type BackupFile = {
  signature: string; version: number; flatName: string; exportedAt: string;
  members: { name: string; role: string }[];
  purchases: {
    product: string; priceCents: number; payerName: string;
    participants: string[]; shares: { name: string; shareCents: number }[];
    date: string; addedByName: string; createdAt: string; updatedAt: string;
  }[];
  payments: {
    fromName: string; toName: string; amountCents: number; note: string;
    method?: PaymentMethod;
    status: "waiting" | "confirmed" | "rejected"; addedByName: string;
    createdAt: string; decidedByName: string | null; decidedAt: string | null;
  }[];
  history: { text: string; actorName: string | null; createdAt: string }[];
};

function managerFlat(root: State, actorId: string | null,
  opts: { managerMode?: boolean } = {}): Flat {
  migrateToGroups(root);
  migrateAccounts(root);
  migrateWholeTaka(root);
  const flat = flatOfMember(root, actorId);
  if (!flat) fail("Please log in first.");
  const state = flat as Flat;
  const actor = requireMember(state, actorId);
  if (!actor.isAdmin) fail("Only a manager can download the backup.");
  if (opts.managerMode !== true)
    fail("Manager mode is off. Turn on Manager mode in More first.");
  pruneHistory(root);
  ensureMainAdmin(state);
  return state;
}

export function buildBackupJson(root: State, actorId: string | null,
  opts: { managerMode?: boolean } = {}): string {
  const state = managerFlat(root, actorId, opts);
  const nameOf = (id: string | null) => id ? memberName(state, id) : null;
  const backup: BackupFile & { app: string } = {
    app: "Flat Manager",
    signature: BACKUP_SIGNATURE,
    version: BACKUP_VERSION,
    flatName: state.name,
    exportedAt: nowISO(),
    members: state.members.filter((m) => m.active).map((m) => ({
      name: m.name,
      role: isMainAdmin(m) ? "Main manager" : m.isAdmin ? "Manager" : "Member",
    })),
    purchases: state.expenses.map((e) => ({
      product: e.product, priceCents: e.priceCents,
      payerName: memberName(state, e.payerId),
      participants: (e.participants ?? e.shares.map((x) => x.memberId))
        .map((id) => memberName(state, id)),
      shares: e.shares.map((x) => ({
        name: memberName(state, x.memberId), shareCents: x.shareCents,
      })),
      date: e.date, addedByName: memberName(state, e.addedBy),
      createdAt: e.createdAt, updatedAt: e.updatedAt,
    })),
    payments: state.payments.map((p) => ({
      fromName: memberName(state, p.fromId), toName: memberName(state, p.toId),
      amountCents: p.amountCents, note: p.note, method: p.method ?? "cash", status: p.status,
      addedByName: memberName(state, p.addedBy), createdAt: p.createdAt,
      decidedByName: nameOf(p.decidedBy), decidedAt: p.decidedAt,
    })),
    history: state.history.map((h) => ({
      text: h.text, actorName: nameOf(h.actorId), createdAt: h.createdAt,
    })),
  };
  return JSON.stringify(backup, null, 2) + "\n";
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
function backupName(v: unknown): string {
  const n = clean(v, 40);
  if (!n || typeof v !== "string") fail(BAD_BACKUP);
  return n;
}
function backupDate(v: unknown): string {
  const d = clean(v, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) ||
      Number.isNaN(new Date(d + "T12:00:00").getTime())) fail(BAD_BACKUP);
  return d;
}
function backupTime(v: unknown): string {
  if (typeof v !== "string" || Number.isNaN(new Date(v).getTime())) fail(BAD_BACKUP);
  return new Date(v).toISOString();
}
function backupCents(v: unknown, allowZero = false): number {
  if (typeof v !== "number" || !Number.isInteger(v) ||
      v < (allowZero ? 0 : 1) || v > 100_000_000) fail(BAD_BACKUP);
  return v;
}
function backupArray(v: unknown, max: number): unknown[] {
  if (!Array.isArray(v) || v.length > max) fail(BAD_BACKUP);
  return v;
}

/** Check a backup file fully. Throws easy words; changes nothing. */
export function parseBackup(raw: unknown): BackupFile {
  let data: unknown = raw;
  if (typeof raw === "string") {
    if (raw.length > BACKUP_MAX_CHARS)
      fail("This backup file is too big. Please choose a correct Flat Manager backup file.");
    try { data = JSON.parse(raw); } catch { fail(BAD_BACKUP); }
  } else if (JSON.stringify(raw ?? "").length > BACKUP_MAX_CHARS) {
    fail("This backup file is too big. Please choose a correct Flat Manager backup file.");
  }
  if (!isObj(data)) fail(BAD_BACKUP);
  const b = data as Record<string, unknown>;
  if (b.signature !== BACKUP_SIGNATURE || b.version !== BACKUP_VERSION)
    fail(BAD_BACKUP);

  const seenNames = new Set<string>();
  const members = backupArray(b.members, 500).map((m) => {
    if (!isObj(m)) fail(BAD_BACKUP);
    const name = backupName((m as Record<string, unknown>).name);
    const key = name.toLowerCase();
    if (seenNames.has(key)) fail(BAD_BACKUP);
    seenNames.add(key);
    return { name, role: clean((m as Record<string, unknown>).role, 20) || "Member" };
  });

  const purchases = backupArray(b.purchases, 10000).map((e) => {
    if (!isObj(e)) fail(BAD_BACKUP);
    const x = e as Record<string, unknown>;
    const product = clean(x.product, 80);
    if (!product || typeof x.product !== "string") fail(BAD_BACKUP);
    const priceCents = backupCents(x.priceCents);
    const shares = backupArray(x.shares, 500).map((sh) => {
      if (!isObj(sh)) fail(BAD_BACKUP);
      const s2 = sh as Record<string, unknown>;
      return { name: backupName(s2.name), shareCents: backupCents(s2.shareCents, true) };
    });
    if (shares.length === 0 ||
        shares.reduce((sum, sh) => sum + sh.shareCents, 0) !== priceCents)
      fail(BAD_BACKUP);
    const shareNames = shares.map((sh) => sh.name.toLowerCase());
    if (new Set(shareNames).size !== shareNames.length) fail(BAD_BACKUP);
    const participants = x.participants === undefined
      ? shares.map((sh) => sh.name)
      : backupArray(x.participants, 500).map((n) => backupName(n));
    const partNames = participants.map((n) => n.toLowerCase());
    if (partNames.length !== shareNames.length ||
        !partNames.every((n) => shareNames.includes(n)))
      fail(BAD_BACKUP);
    return {
      product, priceCents, payerName: backupName(x.payerName),
      participants, shares, date: backupDate(x.date),
      addedByName: backupName(x.addedByName),
      createdAt: backupTime(x.createdAt), updatedAt: backupTime(x.updatedAt),
    };
  });

  const payments = backupArray(b.payments, 10000).map((p) => {
    if (!isObj(p)) fail(BAD_BACKUP);
    const x = p as Record<string, unknown>;
    const fromName = backupName(x.fromName);
    const toName = backupName(x.toName);
    if (fromName.toLowerCase() === toName.toLowerCase()) fail(BAD_BACKUP);
    if (x.status !== "waiting" && x.status !== "confirmed" && x.status !== "rejected")
      fail(BAD_BACKUP);
    if (x.method !== undefined && x.method !== "cash" && x.method !== "bkash" && x.method !== "nagad")
      fail(BAD_BACKUP);
    return {
      fromName, toName, amountCents: backupCents(x.amountCents),
      note: clean(x.note, 160), method: (x.method as PaymentMethod | undefined) ?? "cash",
      status: x.status as Payment["status"],
      addedByName: backupName(x.addedByName),
      createdAt: backupTime(x.createdAt),
      decidedByName: x.decidedByName == null ? null : backupName(x.decidedByName),
      decidedAt: x.decidedAt == null ? null : backupTime(x.decidedAt),
    };
  });

  const history = backupArray(b.history, 20000).map((h) => {
    if (!isObj(h)) fail(BAD_BACKUP);
    const x = h as Record<string, unknown>;
    const text = clean(x.text, 500);
    if (!text || typeof x.text !== "string") fail(BAD_BACKUP);
    return {
      text,
      actorName: x.actorName == null ? null : backupName(x.actorName),
      createdAt: backupTime(x.createdAt),
    };
  });

  return {
    signature: BACKUP_SIGNATURE, version: BACKUP_VERSION,
    flatName: backupName(b.flatName), exportedAt: backupTime(b.exportedAt),
    members, purchases, payments, history,
  };
}

export function backupPreview(backup: BackupFile): BackupPreview {
  return {
    flatName: backup.flatName, exportedAt: backup.exportedAt,
    members: backup.members.length,
    memberNames: backup.members.map((m) => m.name),
    purchases: backup.purchases.length,
    payments: backup.payments.length, history: backup.history.length,
  };
}

/**
 * Replace this flat's purchases/payments/history from a checked backup.
 * Members are matched by name (big/small letters do not matter). A name
 * that is not in the flat becomes a normal Member with no account.
 * Existing accounts, roles, sessions and the invite code never change.
 */
function restoreBackupInto(state: Flat, actor: Member, backup: BackupFile): void {
  const byName = new Map<string, Member>();
  for (const m of state.members) byName.set(m.name.toLowerCase(), m);
  const memberFor = (name: string): Member => {
    const key = name.toLowerCase();
    let m = byName.get(key);
    if (!m) {
      m = {
        id: uid(), name, isAdmin: false, active: true,
        email: null, passwordHash: null, createdAt: nowISO(),
      };
      state.members.push(m);
      byName.set(key, m);
    }
    m.active = true;
    return m;
  };
  // Make every named person first, so nothing half-restores.
  for (const m of backup.members) memberFor(m.name);
  // An old backup may hold poisha amounts: round to whole taka and
  // re-split, so restored dues are whole taka like everything else.
  const expenses: Expense[] = backup.purchases.map((e) => ({
    id: uid(), product: e.product, priceCents: roundTakaCents(e.priceCents),
    payerId: memberFor(e.payerName).id,
    participants: e.participants.map((n) => memberFor(n).id),
    shares: splitShares(roundTakaCents(e.priceCents),
      e.shares.map((sh) => memberFor(sh.name).id)),
    date: e.date, addedBy: memberFor(e.addedByName).id,
    createdAt: e.createdAt, updatedAt: e.updatedAt,
  }));
  const payments: Payment[] = backup.payments.map((p) => ({
    id: uid(), fromId: memberFor(p.fromName).id, toId: memberFor(p.toName).id,
    amountCents: roundTakaCents(p.amountCents), note: p.note, method: p.method ?? "cash", status: p.status,
    addedBy: memberFor(p.addedByName).id, createdAt: p.createdAt,
    decidedBy: p.decidedByName ? memberFor(p.decidedByName).id : null,
    decidedAt: p.decidedAt,
  }));
  const history: HistoryItem[] = backup.history.map((h) => ({
    id: uid(), text: roundHistoryText(h.text),
    actorId: h.actorName ? memberFor(h.actorName).id : null,
    createdAt: h.createdAt,
  }));
  state.expenses = expenses;
  state.payments = payments;
  state.history = history;
  addHistory(state, actor.id,
    `${actor.name} (manager) restored a backup from ${backup.exportedAt.slice(0, 10)} (${backup.purchases.length} purchases, ${backup.payments.length} payments). Members and accounts stayed the same.`);
}

/**
 * Backup download (manager / main manager only): one Excel-openable CSV
 * with members, purchases, payments and history. Never includes
 * passwords/hashes, sessions, the invite code or emails. Authorization
 * is enforced here on the server, not just by hiding the button.
 */
export function buildBackupCsv(root: State, actorId: string | null,
  opts: { managerMode?: boolean } = {}): string {
  migrateToGroups(root);
  migrateAccounts(root);
  migrateWholeTaka(root);
  const flat = flatOfMember(root, actorId);
  if (!flat) fail("Please log in first.");
  const state = flat as Flat;
  const actor = requireMember(state, actorId);
  if (!actor.isAdmin) fail("Only a manager can download the backup.");
  if (opts.managerMode !== true)
    fail("Manager mode is off. Turn on Manager mode in More first.");
  pruneHistory(root);
  ensureMainAdmin(state);
  const bal = balances(state);
  const taka = (cents: number) => String(roundTakaCents(cents) / 100);
  const cell = (v: string | number): string => {
    let s = String(v ?? "");
    // Stop spreadsheet formula tricks from typed names/products/notes.
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const row = (cells: (string | number)[]) => cells.map(cell).join(",");
  const day = (iso: string) => iso.slice(0, 10);
  const lines: string[] = [];

  lines.push(row(["Flat Manager backup", state.name]));
  lines.push(row(["Downloaded on",
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date())]));
  lines.push("");

  lines.push(row(["Members"]));
  lines.push(row(["Name", "Role", "Paid (৳)", "Share (৳)", "Balance"]));
  for (const m of state.members.filter((x) => x.active)) {
    const paid = state.expenses.filter((e) => e.payerId === m.id)
      .reduce((s, e) => s + e.priceCents, 0);
    const share = state.expenses
      .reduce((s, e) => s + (e.shares.find((x) => x.memberId === m.id)?.shareCents ?? 0), 0);
    const b = bal.get(m.id) ?? 0;
    lines.push(row([
      m.name,
      isMainAdmin(m) ? "Main manager" : m.isAdmin ? "Manager" : "Member",
      taka(paid), taka(share),
      b > 0 ? `Will get back ${money(b)}` : b < 0 ? `Has due ${money(-b)}` : "All clear",
    ]));
  }
  lines.push("");

  lines.push(row(["Purchases"]));
  lines.push(row(["Date", "Item", "Price (৳)", "Paid by", "Split between"]));
  for (const e of state.expenses) {
    lines.push(row([
      e.date, e.product, taka(e.priceCents), memberName(state, e.payerId),
      e.shares.map((x) => memberName(state, x.memberId)).join("; "),
    ]));
  }
  lines.push("");

  lines.push(row(["Payments"]));
  lines.push(row(["Date", "From", "To", "Amount (৳)", "Method", "Status", "Comment"]));
  for (const p of state.payments) {
    lines.push(row([
      day(p.createdAt), memberName(state, p.fromId), memberName(state, p.toId),
      taka(p.amountCents), paymentMethodLabel(p.method),
      p.status === "confirmed" ? "Confirmed"
        : p.status === "waiting" ? "Waiting for confirmation" : "Rejected",
      p.note,
    ]));
  }
  lines.push("");

  lines.push(row(["History"]));
  lines.push(row(["Date", "Who", "What"]));
  for (const h of state.history) {
    lines.push(row([day(h.createdAt), h.actorId ? memberName(state, h.actorId) : "", h.text]));
  }

  // UTF-8 BOM so Excel shows ৳ and names correctly.
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

/** Safe view for the browser: only the member's own flat, never password
 *  hashes or other people's emails. Logged out: no flat data at all. */
export function publicView(
  root: State, me: Member | null,
  opts: { vapidPublicKey?: string | null; account?: Account | null } = {},
) {
  migrateToGroups(root);
  migrateAccounts(root);
  migrateWholeTaka(root);
  pruneHistory(root);
  for (const g of root.groups) ensureMainAdmin(g);
  const orig = originalFlat(root);
  const adminNeedsSetup = !!orig?.original &&
    !orig.members.find((m) => isMainAdmin(m))?.passwordHash;
  if (!me && opts.account) {
    // Signed in, but in no flat (left/deleted the last one): only
    // his own account basics, so the app shows create/join.
    const a = opts.account;
    return {
      me: {
        id: "", name: a.name ?? a.email.split("@")[0], isAdmin: false,
        isMainAdmin: false, email: a.email,
        mustChangePassword: a.mustChangePassword === true,
        bkashNumber: a.bkashNumber ?? null, nagadNumber: a.nagadNumber ?? null,
      },
      noFlat: true, adminNeedsSetup, pushPublicKey: opts.vapidPublicKey ?? null,
      flatName: null, flatId: null, myFlats: [], inviteCode: null,
      members: [], expenses: [], payments: [], history: [], dues: [],
      myTotalSpentCents: 0, flatTotalSpentCents: 0, totalSpentCents: 0,
    };
  }
  if (!me) return { me: null, adminNeedsSetup };
  const flat = flatOfMember(root, me.id);
  if (!flat) return { me: null, adminNeedsSetup };
  const bal = balances(flat);
  const numbersOf = (m: Member) => {
    const a = m.accountId
      ? (root.accounts ?? []).find((x) => x.id === m.accountId) : null;
    return {
      bkashNumber: a?.bkashNumber ?? m.bkashNumber ?? null,
      nagadNumber: a?.nagadNumber ?? m.nagadNumber ?? null,
    };
  };
  return {
    // bKash/Nagad numbers: only members of THIS flat, only when logged
    // in. Logged-out view above has no members at all.
    members: flat.members.map((m) => ({
      id: m.id, name: m.name, isAdmin: m.isAdmin, isMainAdmin: isMainAdmin(m), active: m.active,
      hasAccount: !!m.passwordHash || !!m.accountId,
      balanceCents: bal.get(m.id) ?? 0,
      totalShareCents: memberTotalShareCents(flat, m.id),
      ...numbersOf(m),
    })),
    adminNeedsSetup,
    // Web Push public key (public by design; the private key never
    // leaves the server). Null when push is not configured, so the
    // app hides the Remind buttons and shows notifications as
    // not ready instead of breaking.
    pushPublicKey: opts.vapidPublicKey ?? null,
    // Remind countdown: only MY cooldowns in THIS flat (I am the
    // receiver), so refresh / another device shows the same live
    // countdown. serverNow lets the phone correct its own clock.
    serverNow: new Date().toISOString(),
    remindCooldowns: (root.remindLog ?? [])
      .filter((r) => r.flatId === flat.id && r.receiverMemberId === me.id &&
        (r.kind ?? "due") === "due")
      .map((r) => ({
        debtorMemberId: r.debtorMemberId,
        until: new Date(new Date(r.at).getTime() + REMIND_COOLDOWN_MS).toISOString(),
      }))
      .filter((r) => new Date(r.until).getTime() > Date.now()),
    confirmCooldowns: (root.remindLog ?? [])
      .filter((r) => r.flatId === flat.id && r.receiverMemberId === me.id &&
        r.kind === "confirm" && r.paymentId)
      .map((r) => ({
        paymentId: r.paymentId as string,
        until: new Date(new Date(r.at).getTime() + REMIND_COOLDOWN_MS).toISOString(),
      }))
      .filter((r) => new Date(r.until).getTime() > Date.now()),
    flatName: flat.name,
    flatId: flat.id,
    // Flats this one account belongs to, for the Switch flat menu.
    // Only his own flats, with his role in each. Nothing else leaks.
    myFlats: membershipsOf(root, me.accountId).map((x) => ({
      id: x.flat.id, name: x.flat.name,
      role: isMainAdmin(x.member) ? "Main manager" : x.member.isAdmin ? "Manager" : "Member",
      isAdmin: x.member.isAdmin, isMainAdmin: isMainAdmin(x.member),
      current: x.flat.id === flat.id,
    })),
    me: { id: me.id, name: me.name, isAdmin: me.isAdmin, isMainAdmin: isMainAdmin(me), email: me.email,
      mustChangePassword: me.mustChangePassword === true, ...numbersOf(me) },
    inviteCode: me.isAdmin ? flat.inviteCode : null,
    expenses: flat.expenses,
    payments: flat.payments,
    history: flat.history,
    dues: whoWillPayWhom(flat),
    // Own total = viewer's shares. Flat total = full amounts of
    // only the purchases the viewer is part of; a split he is not
    // in adds nothing to either total in his account.
    myTotalSpentCents: memberTotalShareCents(flat, me.id),
    flatTotalSpentCents: flat.expenses.reduce((s, e) =>
      e.shares.some((x) => x.memberId === me.id)
        ? s + e.priceCents : s, 0),
    totalSpentCents: flat.expenses.reduce((s, e) =>
      e.shares.some((x) => x.memberId === me.id)
        ? s + e.priceCents : s, 0),
  };
}
