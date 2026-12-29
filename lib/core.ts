import { randomBytes, scryptSync, timingSafeEqual, createHash } from "node:crypto";

export type Member = {
  id: string; name: string; isAdmin: boolean; isMainAdmin?: boolean; active: boolean;
  email: string | null; passwordHash: string | null; createdAt: string;
};
export type Share = { memberId: string; shareCents: number };
export type Expense = {
  id: string; product: string; priceCents: number; payerId: string;
  shares: Share[]; date: string; addedBy: string; createdAt: string; updatedAt: string;
};
export type Payment = {
  id: string; fromId: string; toId: string; amountCents: number; note: string;
  status: "waiting" | "confirmed" | "rejected"; addedBy: string;
  createdAt: string; decidedBy: string | null; decidedAt: string | null;
};
export type HistoryItem = { id: string; text: string; actorId: string | null; createdAt: string };
export type Session = { tokenHash: string; memberId: string; expiresAt: string };
export type State = {
  members: Member[]; expenses: Expense[]; payments: Payment[];
  history: HistoryItem[]; sessions: Session[]; inviteCode: string;
  /** Marker for the one-time fresh-start reset below. Absent in older data. */
  resetEpoch?: string;
};

/**
 * One-time fresh start (requested 2026-12-29, before giving the app to the
 * flatmates): on the first state load after deploy, all purchases, payments
 * and history are cleared and every due/balance goes back to zero, while
 * members, accounts, roles, sessions and the invite code are kept. The
 * epoch is then stored, so it never runs again. To reset again in future,
 * change this value to a new unique string.
 */
export const RESET_EPOCH = "fresh-start-2026-12-29";

/** Runs the one-time reset if needed. Returns true when state changed. */
export function applyOneTimeReset(state: State): boolean {
  if (state.resetEpoch === RESET_EPOCH) return false;
  state.expenses = [];
  state.payments = [];
  state.history = [];
  state.resetEpoch = RESET_EPOCH;
  return true;
}

export const uid = (): string => randomBytes(9).toString("hex");
/** Fresh invite code, always different from the current one. */
function freshInviteCode(state: State): string {
  let code = randomBytes(4).toString("hex").toUpperCase();
  while (code === state.inviteCode.toUpperCase()) code = randomBytes(4).toString("hex").toUpperCase();
  return code;
}
const BAD_CODE = "This code is not working. Ask manager for the new flat invite code.";
export const nowISO = (): string => new Date().toISOString();
export const money = (cents: number): string =>
  "৳" + (cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 });

export function seedState(): State {
  const names = ["Shouvik", "Shihan", "Siam", "Kamal"];
  return {
    members: names.map((name, i) => ({
      id: uid(), name, isAdmin: i === 0, isMainAdmin: i === 0, active: true,
      email: null, passwordHash: null, createdAt: nowISO(),
    })),
    expenses: [], payments: [], history: [], sessions: [],
    inviteCode: randomBytes(4).toString("hex").toUpperCase(),
    resetEpoch: RESET_EPOCH,
  };
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  return salt + ":" + scryptSync(password, salt, 64).toString("hex");
}
export function checkPassword(password: string, stored: string | null): boolean {
  if (!stored) return false;
  const [salt, hash] = stored.split(":");
  const calc = scryptSync(password, salt, 64);
  const orig = Buffer.from(hash, "hex");
  return calc.length === orig.length && timingSafeEqual(calc, orig);
}
export const tokenHash = (token: string): string => createHash("sha256").update(token).digest("hex");

export function pruneHistory(state: State, now: Date = new Date()): void {
  const cut = new Date(now);
  cut.setMonth(cut.getMonth() - 2);
  state.history = state.history.filter((h) => new Date(h.createdAt) >= cut);
  state.sessions = state.sessions.filter((s) => new Date(s.expiresAt) > now);
}

/** Shouvik is the main manager. Older saved data has no flag: mark the first admin. */
export function ensureMainAdmin(state: State): void {
  if (state.members.some((m) => m.isMainAdmin)) return;
  const first = state.members.find((m) => m.isAdmin) ?? state.members[0];
  if (first) { first.isMainAdmin = true; first.isAdmin = true; }
}
export const isMainAdmin = (m: Member): boolean => m.isMainAdmin === true;

export function memberName(state: State, id: string): string {
  return state.members.find((m) => m.id === id)?.name ?? "Removed flatmate";
}
function addHistory(state: State, actorId: string | null, text: string): void {
  state.history.unshift({ id: uid(), text, actorId, createdAt: nowISO() });
}

export function splitShares(priceCents: number, memberIds: string[]): Share[] {
  const base = Math.floor(priceCents / memberIds.length);
  let rest = priceCents - base * memberIds.length;
  return memberIds.map((memberId) => {
    const extra = rest > 0 ? 1 : 0;
    if (rest > 0) rest--;
    return { memberId, shareCents: base + extra };
  });
}

/** Net cents per member: positive = will get back, negative = has due. */
export function balances(state: State): Map<string, number> {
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

export type DueLine = {
  fromId: string; toId: string; amountCents: number;
  /** Total of payment requests already sent and waiting for the receiver. */
  waitingCents: number;
  /** What can be paid now: due − already waiting (never below 0). */
  payableCents: number;
};

/** Total waiting payment requests from one flatmate to another. */
export function waitingCents(state: State, fromId: string, toId: string): number {
  return state.payments
    .filter((p) => p.status === "waiting" && p.fromId === fromId && p.toId === toId)
    .reduce((s, p) => s + p.amountCents, 0);
}

export function whoWillPayWhom(state: State): DueLine[] {
  const bal = balances(state);
  const debtors = [...bal.entries()].filter(([, v]) => v < 0).map(([id, v]) => ({ id, amt: -v })).sort((a, b) => b.amt - a.amt);
  const creditors = [...bal.entries()].filter(([, v]) => v > 0).map(([id, v]) => ({ id, amt: v })).sort((a, b) => b.amt - a.amt);
  const lines: DueLine[] = [];
  let i = 0, j = 0;
  while (i < debtors.length && j < creditors.length) {
    const amt = Math.min(debtors[i].amt, creditors[j].amt);
    if (amt > 0) {
      const waiting = waitingCents(state, debtors[i].id, creditors[j].id);
      lines.push({
        fromId: debtors[i].id, toId: creditors[j].id, amountCents: amt,
        waitingCents: waiting,
        payableCents: Math.max(0, amt - waiting),
      });
    }
    debtors[i].amt -= amt; creditors[j].amt -= amt;
    if (debtors[i].amt === 0) i++;
    if (creditors[j].amt === 0) j++;
  }
  return lines;
}

export function calendarMonth(state: State, year: number, month: number) {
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

function requireMember(state: State, actorId: string | null): Member {
  const m = state.members.find((x) => x.id === actorId && x.active);
  if (!m) fail("Please log in first.");
  return m as Member;
}
const clean = (v: unknown, max = 120): string => String(v ?? "").trim().slice(0, max);
function toCents(v: unknown): number {
  const n = Math.round(Number(v) * 100);
  if (!Number.isFinite(n) || n <= 0) fail("Please write a correct price.");
  return n;
}

export type AuthOptions = {
  /** Main admin email (ADMIN_EMAIL env). Creating/logging in with it = main admin. */
  adminEmail?: string;
  /** Fallback one-time code, used only when ADMIN_EMAIL is not set. */
  setupCode?: string;
  /** Local dev without a database: allow claiming main admin with no email/code set. */
  localDev?: boolean;
};

/** Names a new flatmate may claim. Only ever sent after a correct invite code. */
export function joinOptions(state: State): { id: string; name: string }[] {
  return state.members
    .filter((m) => m.active && !m.passwordHash && !isMainAdmin(m))
    .map((m) => ({ id: m.id, name: m.name }));
}

/** All write actions. Returns { sessionToken? } for login/create. Throws AppError with easy words. */
export function applyAction(
  state: State, actorId: string | null, action: string,
  args: Record<string, unknown>, opts: AuthOptions = {},
): { sessionToken?: string; message: string; joinOptions?: { id: string; name: string }[] } {
  const adminEmail = (opts.adminEmail ?? "").trim().toLowerCase();
  pruneHistory(state);
  ensureMainAdmin(state);

  if (action === "checkInviteCode") {
    // Logged-out visitors see no names until the flat invite code is correct.
    if (clean(args.code).toUpperCase() !== state.inviteCode.toUpperCase())
      fail(BAD_CODE);
    return { message: "Code is correct. Choose your name.", joinOptions: joinOptions(state) };
  }

  if (action === "createAccount") {
    const email = clean(args.email).toLowerCase();
    const password = String(args.password ?? "");
    const code = clean(args.code).toUpperCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail("Please write a correct email.");
    if (password.length < 6) fail("Password must be at least 6 letters or numbers.");
    if (state.members.some((m) => m.email === email && m.passwordHash)) fail("This email already has an account. Please log in.");

    let member: Member | undefined;
    const claimId = args.mainManager === true
      ? (state.members.find((m) => isMainAdmin(m))?.id ?? "")
      : clean(args.memberId);
    const newName = clean(args.name, 40);
    if (claimId) {
      member = state.members.find((m) => m.id === claimId);
      if (!member) fail("This name was not found.");
      if (member.passwordHash) fail("This person already has an account. Please log in.");
      if (isMainAdmin(member)) {
        if (adminEmail) {
          if (email !== adminEmail)
            fail("This name is for the main manager. Use the main manager email.");
        } else if (opts.setupCode) {
          if (code !== opts.setupCode.toUpperCase())
            fail("Admin secret code is not correct.");
        } else if (!opts.localDev) {
          fail("Main manager is not ready yet. Please set the main manager email (ADMIN_EMAIL) on Vercel.");
        }
      } else if (code !== state.inviteCode.toUpperCase()) {
        fail(BAD_CODE);
      }
    } else {
      if (!newName) fail("Please write your name.");
      if (code !== state.inviteCode.toUpperCase()) fail(BAD_CODE);
      const removed = state.members.find((m) => !m.active && m.name.toLowerCase() === newName.toLowerCase());
      if (removed) { member = removed; member.active = true; }
      else {
        if (state.members.some((m) => m.active && m.name.toLowerCase() === newName.toLowerCase()))
          fail("This name is already in the flat. Choose your name from the list.");
        member = { id: uid(), name: newName, isAdmin: false, active: true, email: null, passwordHash: null, createdAt: nowISO() };
        state.members.push(member);
      }
    }
    member.email = email;
    member.passwordHash = hashPassword(password);
    member.active = true;
    // One-time invite code: a successful join burns the code and a new one
    // is made automatically for the manager. Checking the code does not burn it.
    if (!isMainAdmin(member)) state.inviteCode = freshInviteCode(state);
    addHistory(state, member.id, `${member.name} created an account and joined the flat.`);
    return { sessionToken: startSession(state, member.id), message: `Welcome, ${member.name}.` };
  }

  if (action === "login") {
    const email = clean(args.email).toLowerCase();
    const member = state.members.find((m) => m.email === email && m.active);
    if (!member || !checkPassword(String(args.password ?? ""), member.passwordHash))
      fail("Email or password is not correct.");
    const m = member as Member;
    if (adminEmail && email === adminEmail && !isMainAdmin(m)) {
      for (const x of state.members) x.isMainAdmin = false;
      m.isMainAdmin = true; m.isAdmin = true;
      addHistory(state, m.id, `${m.name} is the main manager.`);
    }
    return { sessionToken: startSession(state, m.id), message: `Welcome back, ${m.name}.` };
  }

  const actor = requireMember(state, actorId);

  if (action === "logout") {
    state.sessions = state.sessions.filter((s) => s.memberId !== actor.id);
    return { message: "You are logged out." };
  }

  if (action === "addExpense" || action === "editExpense") {
    const product = clean(args.product, 80);
    if (!product) fail("Please write what you bought.");
    const priceCents = toCents(args.price);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(clean(args.date)) ? clean(args.date) : nowISO().slice(0, 10);
    if (action === "addExpense") {
      let payerId = actor.id; // normal member: always paid by you
      if (actor.isAdmin && clean(args.payerId)) {
        const p = state.members.find((m) => m.id === clean(args.payerId) && m.active);
        if (!p) fail("Please choose who paid.");
        payerId = (p as Member).id;
      }
      const splitIds = state.members.filter((m) => m.active).map((m) => m.id);
      const e: Expense = {
        id: uid(), product, priceCents, payerId, shares: splitShares(priceCents, splitIds),
        date, addedBy: actor.id, createdAt: nowISO(), updatedAt: nowISO(),
      };
      state.expenses.unshift(e);
      addHistory(state, actor.id, `${actor.name} added ${product} ${money(priceCents)} (paid by ${memberName(state, payerId)}). Each person pays ${money(Math.round(priceCents / splitIds.length))}.`);
      return { message: `${product} added.` };
    }
    const e = state.expenses.find((x) => x.id === clean(args.id));
    if (!e) fail("This purchase was not found.");
    const exp = e as Expense;
    if (!actor.isAdmin && exp.addedBy !== actor.id) fail("You can change only your own entry.");
    const changes: string[] = [];
    if (exp.product !== product) changes.push(`Name: ${exp.product} → ${product}`);
    if (exp.priceCents !== priceCents) changes.push(`Price: ${money(exp.priceCents)} → ${money(priceCents)}`);
    if (exp.date !== date) changes.push(`Date: ${exp.date} → ${date}`);
    if (actor.isAdmin && clean(args.payerId) && clean(args.payerId) !== exp.payerId) {
      const p = state.members.find((m) => m.id === clean(args.payerId));
      if (!p) fail("Please choose who paid.");
      changes.push(`Paid by: ${memberName(state, exp.payerId)} → ${(p as Member).name}`);
      exp.payerId = (p as Member).id;
    }
    exp.product = product; exp.priceCents = priceCents; exp.date = date;
    exp.shares = splitShares(priceCents, exp.shares.map((s) => s.memberId));
    exp.updatedAt = nowISO();
    addHistory(state, actor.id, `${actor.name} changed a purchase. ${changes.join(". ") || "No change."}`);
    return { message: "Purchase saved." };
  }

  if (action === "deleteExpense") {
    const idx = state.expenses.findIndex((x) => x.id === clean(args.id));
    if (idx < 0) fail("This purchase was not found.");
    const e = state.expenses[idx];
    if (!actor.isAdmin && e.addedBy !== actor.id) fail("You can delete only your own entry.");
    state.expenses.splice(idx, 1);
    addHistory(state, actor.id, `${actor.name} deleted ${e.product} ${money(e.priceCents)} (paid by ${memberName(state, e.payerId)}).`);
    return { message: "Purchase deleted." };
  }

  if (action === "recordPayment") {
    const toId = clean(args.toId);
    let fromId = actor.id; // normal member pays from own account
    if (actor.isAdmin && clean(args.fromId)) fromId = clean(args.fromId);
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
    // time. Together they must not pass the current due, so what can be
    // paid now is: current due − already waiting. New purchases raise
    // the due, so more can be paid while old requests still wait.
    const line = due as DueLine;
    if (line.payableCents <= 0)
      fail(mine
        ? `All your due is waiting for ${toName} to confirm.`
        : `All of ${fromName}'s due is waiting for ${toName} to confirm.`);
    if (amountCents > line.payableCents)
      fail(mine
        ? `You can pay now ${money(line.payableCents)} only. Your due to ${toName} is ${money(line.amountCents)}${waiting ? `, and ${money(waiting)} is already waiting for ${toName} to confirm` : ""}.`
        : `${fromName} can pay now ${money(line.payableCents)} only. The due to ${toName} is ${money(line.amountCents)}${waiting ? `, and ${money(waiting)} is already waiting for ${toName} to confirm` : ""}.`);
    const p: Payment = {
      id: uid(), fromId, toId, amountCents, note: clean(args.note, 80),
      status: "waiting", addedBy: actor.id, createdAt: nowISO(), decidedBy: null, decidedAt: null,
    };
    state.payments.unshift(p);
    addHistory(state, actor.id, `${memberName(state, fromId)} said: I paid ${memberName(state, toId)} ${money(amountCents)}${p.note ? ` (${p.note})` : ""}. Waiting for ${memberName(state, toId)} to confirm he got the money.`);
    return { message: `Waiting for ${memberName(state, toId)} to confirm he got the money.` };
  }

  if (action === "decidePayment") {
    const p = state.payments.find((x) => x.id === clean(args.id));
    if (!p) fail("This payment was not found.");
    const pay = p as Payment;
    if (pay.status !== "waiting") fail("This payment is already finished. It cannot be changed.");
    if (pay.fromId === actor.id) fail("You cannot confirm your own payment.");
    if (pay.toId !== actor.id && !actor.isAdmin) fail("Only the person who got the money can confirm it.");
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
    if (p.status === "confirmed" && !actor.isAdmin)
      fail("A finished payment cannot be deleted by flatmates. Only a manager can delete it if needed.");
    if (p.status !== "confirmed" && !actor.isAdmin && p.addedBy !== actor.id)
      fail("You can delete only your own entry.");
    state.payments.splice(idx, 1);
    addHistory(state, actor.id, `${actor.name} deleted a payment: ${memberName(state, p.fromId)} paid ${memberName(state, p.toId)} ${money(p.amountCents)} (${p.status === "confirmed" ? "was finished, so the due came back" : p.status}).`);
    return { message: "Payment deleted." };
  }

  if (action === "setAdminRole") {
    if (!actor.isAdmin) fail("Only a manager can make another flatmate a manager.");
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
    if (!actor.isAdmin) fail("Only a manager can remove a flatmate.");
    const target = state.members.find((m) => m.id === clean(args.id));
    if (!target) fail("This flatmate was not found.");
    const t = target as Member;
    if (isMainAdmin(t)) fail(`${t.name} is the main manager. He cannot be removed.`);
    if (t.id === actor.id) fail("You cannot remove yourself.");
    // Full delete: member, account, sessions, his purchases, payments
    // involving him, his shares (remaining purchases re-split equally
    // among their remaining participants) and his history all go.
    state.expenses = state.expenses
      .filter((e) => e.payerId !== t.id)
      .flatMap((e) => {
        const rest = e.shares.filter((x) => x.memberId !== t.id).map((x) => x.memberId);
        if (rest.length === 0) return [];
        return [{
          ...e,
          shares: splitShares(e.priceCents, rest),
          addedBy: e.addedBy === t.id ? actor.id : e.addedBy,
        }];
      });
    state.payments = state.payments
      .filter((pay) => pay.fromId !== t.id && pay.toId !== t.id)
      .map((pay) => ({
        ...pay,
        addedBy: pay.addedBy === t.id ? actor.id : pay.addedBy,
        decidedBy: pay.decidedBy === t.id ? null : pay.decidedBy,
      }));
    state.history = state.history.filter(
      (h) => h.actorId !== t.id && !h.text.includes(t.name));
    state.sessions = state.sessions.filter((x) => x.memberId !== t.id);
    state.members = state.members.filter((m) => m.id !== t.id);
    return { message: `${t.name} removed. All his information is deleted.` };
  }

  if (action === "newInviteCode") {
    if (!actor.isAdmin) fail("Only a manager can do this.");
    state.inviteCode = freshInviteCode(state);
    addHistory(state, actor.id, `${actor.name} (manager) made a new flat invite code.`);
    return { message: "New invite code made." };
  }

  return fail("This action was not found.");
}

function startSession(state: State, memberId: string): string {
  const token = randomBytes(32).toString("hex");
  state.sessions.push({
    tokenHash: tokenHash(token), memberId,
    expiresAt: new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString(),
  });
  return token;
}

export function memberForToken(state: State, token: string | null): Member | null {
  if (!token) return null;
  const s = state.sessions.find((x) => x.tokenHash === tokenHash(token) && new Date(x.expiresAt) > new Date());
  if (!s) return null;
  return state.members.find((m) => m.id === s.memberId && m.active) ?? null;
}

/** Safe view for the browser: never sends password hashes or other people's emails. */
export function publicView(state: State, me: Member | null) {
  pruneHistory(state);
  ensureMainAdmin(state);
  const bal = balances(state);
  const adminNeedsSetup = !state.members.find((m) => isMainAdmin(m))?.passwordHash;
  // Logged-out visitors get no member names, balances or flat data at all.
  if (!me) return { me: null, adminNeedsSetup };
  const base = {
    members: state.members.map((m) => ({
      id: m.id, name: m.name, isAdmin: m.isAdmin, isMainAdmin: isMainAdmin(m), active: m.active,
      hasAccount: !!m.passwordHash,
      balanceCents: bal.get(m.id) ?? 0,
    })),
    adminNeedsSetup,
  };
  return {
    ...base,
    me: { id: me.id, name: me.name, isAdmin: me.isAdmin, isMainAdmin: isMainAdmin(me), email: me.email },
    inviteCode: me.isAdmin ? state.inviteCode : null,
    expenses: state.expenses,
    payments: state.payments,
    history: state.history,
    dues: whoWillPayWhom(state),
    totalSpentCents: state.expenses.reduce((s, e) => s + e.priceCents, 0),
  };
}
