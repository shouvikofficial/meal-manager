import assert from "node:assert";
import {
  seedState, applyAction, balances, whoWillPayWhom, calendarMonth,
  pruneHistory, memberForToken, publicView, AppError,
  applyOneTimeReset, RESET_EPOCH,
} from "../lib/core.ts";

const SETUP = { adminEmail: "main-admin@example.com" };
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
  const res = applyAction(p, null, "checkInviteCode", { code: p.inviteCode }, SETUP);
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
    { memberId: opt.id, email: "f@example.com", password: "secret1", code: p.inviteCode }, SETUP);
  const res2 = applyAction(p, null, "checkInviteCode", { code: p.inviteCode }, SETUP);
  assert(!res2.joinOptions.some((o) => o.id === opt.id), "claimed name no longer listed");
  ok("privacy: no names logged out; names only after correct invite code; manager by email");
}

// One-time invite code: check does not burn it; one join burns it; new code auto-made
{
  const q = seedState();
  const code1 = q.inviteCode;
  applyAction(q, null, "checkInviteCode", { code: code1 }, SETUP);
  applyAction(q, null, "checkInviteCode", { code: code1 }, SETUP);
  assert.equal(q.inviteCode, code1, "checking the code must not burn it");
  const first = q.members[1];
  applyAction(q, null, "createAccount",
    { memberId: first.id, email: "one@example.com", password: "secret1", code: code1 }, SETUP);
  assert.notEqual(q.inviteCode, code1, "new code made automatically after one join");
  // Old code fails at both check and claim steps
  throws(() => applyAction(q, null, "checkInviteCode", { code: code1 }, SETUP), "not working");
  throws(() => applyAction(q, null, "createAccount",
    { memberId: q.members[2].id, email: "two@example.com", password: "secret1", code: code1 }, SETUP), "not working");
  // New code works for the next flatmate, then burns too
  const code2 = q.inviteCode;
  applyAction(q, null, "checkInviteCode", { code: code2 }, SETUP);
  applyAction(q, null, "createAccount",
    { memberId: q.members[2].id, email: "two@example.com", password: "secret1", code: code2 }, SETUP);
  assert.notEqual(q.inviteCode, code2);
  throws(() => applyAction(q, null, "checkInviteCode", { code: code2 }, SETUP), "not working");
  ok("one-time invite code: check keeps it, one join burns it, new code auto-made");
}

const s = seedState();
const [shouvik, shihan, siam, kamal] = s.members;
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
  { memberId: shihan.id, email: "shihan@example.com", password: "secret1", code: s.inviteCode }, SETUP);
applyAction(s, null, "createAccount",
  { memberId: siam.id, email: "siam@example.com", password: "secret1", code: s.inviteCode }, SETUP);
ok("accounts: manager email (no code) + invite code, hashed password login session");

// Equal split: Shihan buys Rice ৳900 for 4 -> each ৳225
applyAction(s, shihan.id, "addExpense", { product: "Rice", price: 900, date: "2026-12-29" }, SETUP);
let bal = balances(s);
assert.equal(bal.get(shihan.id), 67500);
assert.equal(bal.get(shouvik.id), -22500);
let dues = whoWillPayWhom(s);
assert.equal(dues.length, 3);
assert(dues.every((d) => d.toId === shihan.id && d.amountCents === 22500));
ok("equal split + who will pay whom");

// Normal member cannot choose another payer (forced to self)
applyAction(s, siam.id, "addExpense", { product: "Oil", price: 400, date: "2026-12-29", payerId: kamal.id }, SETUP);
assert.equal(s.expenses[0].payerId, siam.id);
ok("normal member purchase is always paid by you");

// Own-entry rule
const rice = s.expenses.find((e) => e.product === "Rice");
throws(() => applyAction(s, siam.id, "editExpense", { id: rice.id, product: "Rice", price: 1, date: "2026-12-29" }, SETUP), "only your own");
throws(() => applyAction(s, siam.id, "deleteExpense", { id: rice.id }, SETUP), "only your own");
// Admin can edit anyone, history shows old -> new
applyAction(s, shouvik.id, "editExpense", { id: rice.id, product: "Rice", price: 990, date: "2026-12-29", payerId: shihan.id }, SETUP);
assert(s.history.some((h) => h.text.includes("Price: ৳900 → ৳990")));
ok("own-entry rule + admin edit with old → new in history");

// Partial payment + receiver confirmation
// Balances now: Rice 990/4=247.50 each; Oil 400/4=100 each.
// Shouvik: -347.50, Shihan: 990-247.50-100=642.50, Siam: 400-100-247.50=52.50, Kamal: -347.50
bal = balances(s);
assert.equal(bal.get(shouvik.id), -34750);
assert.equal(bal.get(shihan.id), 64250);
throws(() => applyAction(s, shouvik.id, "recordPayment", { toId: kamal.id, amount: 10 }, SETUP), "no due");
throws(() => applyAction(s, shouvik.id, "recordPayment", { toId: shihan.id, amount: 9999 }, SETUP), "You can pay now");
applyAction(s, shouvik.id, "recordPayment", { toId: shihan.id, amount: 100, note: "bKash TrxID TEST1" }, SETUP);
const pay = s.payments[0];
assert.equal(pay.status, "waiting");
assert.equal(balances(s).get(shouvik.id), -34750, "waiting payment must not clear due");
throws(() => applyAction(s, shouvik.id, "decidePayment", { id: pay.id, confirm: true }, SETUP), "own payment");
throws(() => applyAction(s, siam.id, "decidePayment", { id: pay.id, confirm: true }, SETUP), "Only the person");
applyAction(s, shihan.id, "decidePayment", { id: pay.id, confirm: true }, SETUP);
assert.equal(balances(s).get(shouvik.id), -24750, "partial payment leaves remaining due");
ok("partial payment waits, receiver confirms, remaining due stays");

// Confirmed payment is locked: cannot claim again, cannot delete by flatmate, cannot re-decide
throws(() => applyAction(s, shihan.id, "deletePayment", { id: pay.id }, SETUP), "cannot be deleted by flatmates");
throws(() => applyAction(s, shihan.id, "decidePayment", { id: pay.id, confirm: true }, SETUP), "already finished");
ok("confirmed payment locked for flatmates");

// Reject path: due stays
applyAction(s, kamal.id, "recordPayment", { toId: shihan.id, amount: 50 }, SETUP);
const pay2 = s.payments[0];
applyAction(s, shihan.id, "decidePayment", { id: pay2.id, confirm: false }, SETUP);
assert.equal(balances(s).get(kamal.id), -34750);
ok("rejected payment keeps the due");

// Calendar totals for Dec 2026: Rice 990 + Oil 400 on 29th
const cal = calendarMonth(s, 2026, 11);
assert.equal(cal.monthTotalCents, 139000);
assert.equal(cal.days[29].totalCents, 139000);
assert.equal(cal.days[29].expenses.length, 2);
ok("monthly calendar day + month totals");

// New flatmate joins with invite code; split adapts, old purchases keep old split
applyAction(s, null, "createAccount", { name: "Rahim", email: "r@example.com", password: "secret1", code: s.inviteCode }, SETUP);
const rahim = s.members.find((m) => m.name === "Rahim");
applyAction(s, rahim.id, "addExpense", { product: "Egg", price: 500, date: "2026-12-30" }, SETUP);
assert.equal(s.expenses[0].shares.length, 5);
assert.equal(rice.shares.length, 4);
ok("new flatmate joins; split adapts; old split kept");

// Remove flatmate: ALL his information/calculations are deleted, rest re-split
throws(() => applyAction(s, shihan.id, "removeMember", { id: kamal.id }, SETUP), "Only a manager");
applyAction(s, null, "createAccount", { memberId: kamal.id, email: "k@example.com", password: "secret1", code: s.inviteCode }, SETUP);
applyAction(s, shouvik.id, "removeMember", { id: kamal.id }, SETUP);
assert(!s.members.some((m) => m.id === kamal.id), "member record deleted");
assert(!JSON.stringify(s).includes("Kamal"), "name absent from state/history");
assert(!s.payments.some((p) => p.fromId === kamal.id || p.toId === kamal.id), "payments involving him deleted");
assert(!s.expenses.some((e) => e.payerId === kamal.id || e.shares.some((x) => x.memberId === kamal.id)), "purchases/shares deleted");
const riceAfter = s.expenses.find((e) => e.product === "Rice");
assert.equal(riceAfter.shares.length, 3);
assert.equal(riceAfter.shares.reduce((a, x) => a + x.shareCents, 0), 99000, "remaining purchase re-split");
// Rice 990/3, Oil 400/3, Egg 500/4 (Rahim not in Rice/Oil), Shouvik paid Shihan 100
bal = balances(s);
assert.equal(bal.get(shouvik.id), -48834);
assert.equal(bal.get(shihan.id), 30167);
assert.equal(bal.get(siam.id), -18833);
assert.equal(bal.get(rahim.id), 37500);
throws(() => applyAction(s, null, "login", { email: "k@example.com", password: "secret1" }, SETUP), "not correct");
// Rejoining starts fresh as a new flatmate
applyAction(s, null, "createAccount", { name: "Kamal", email: "k@example.com", password: "secret1", code: s.inviteCode }, SETUP);
const kamalNew = s.members.find((m) => m.name === "Kamal");
assert(kamalNew && kamalNew.id !== kamal.id);
assert.equal(balances(s).get(kamalNew.id), 0);
applyAction(s, shihan.id, "addExpense", { product: "Milk", price: 300, date: "2026-12-30" }, SETUP);
assert(!s.expenses[0].shares.some((x) => x.memberId === kamal.id));
ok("remove flatmate deletes all his info/calculations; rest re-split; rejoin fresh");

// No-history member fully deleted
applyAction(s, null, "createAccount", { name: "Temp", email: "t@example.com", password: "secret1", code: s.inviteCode }, SETUP);
const temp = s.members.find((m) => m.name === "Temp");
applyAction(s, shouvik.id, "removeMember", { id: temp.id }, SETUP);
assert(!s.members.some((m) => m.id === temp.id));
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
assert(s.history.some((h) => h.text.includes("Shouvik made Shihan a manager.")));
// Promoted admin can do admin actions: edit someone else's entry + see/make invite code
const oil = s.expenses.find((e) => e.product === "Oil");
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
assert(s.history.some((h) => h.text.includes("Shouvik removed Shihan's manager role.")));
throws(() => applyAction(s, shihan.id, "newInviteCode", {}, SETUP), "Only a manager");
ok("admin removes another admin role; main admin Shouvik is protected");

// Logging in with the main admin email is the main admin
const relogin = applyAction(s, null, "login", { email: "main-admin@example.com", password: "secret1" }, SETUP);
assert.equal(memberForToken(s, relogin.sessionToken)?.isMainAdmin, true);
ok("login with manager email = manager");

// History pruning: older than 2 months removed, purchases/dues stay
s.history.push({ id: "old", text: "Very old thing", actorId: null, createdAt: "2026-09-01T00:00:00Z" });
s.history.push({ id: "recent", text: "Recent thing", actorId: null, createdAt: "2026-12-01T00:00:00Z" });
const totalBefore = s.expenses.reduce((a, e) => a + e.priceCents, 0);
pruneHistory(s, new Date("2026-12-29T00:00:00Z"));
assert(!s.history.some((h) => h.id === "old"));
assert(s.history.some((h) => h.id === "recent"));
assert.equal(s.expenses.reduce((a, e) => a + e.priceCents, 0), totalBefore);
ok("history older than 2 months removed; money data stays");

// Multiple waiting payment requests, one amount at a time:
// Shihan pays Shouvik, Shouvik buys more before confirming, Shihan pays again.
{
  const t = seedState();
  const [tShouvik, tShihan] = t.members;
  applyAction(t, null, "createAccount",
    { memberId: tShouvik.id, email: "main-admin@example.com", password: "secret1" }, SETUP);
  applyAction(t, null, "createAccount",
    { memberId: tShihan.id, email: "shihan2@example.com", password: "secret1", code: t.inviteCode }, SETUP);
  // Shouvik buys ৳772 for 4 -> each ৳193, so Shihan's due to Shouvik is ৳193
  applyAction(t, tShouvik.id, "addExpense", { product: "Chicken", price: 772, date: "2026-12-29" }, SETUP);
  let line = whoWillPayWhom(t).find((d) => d.fromId === tShihan.id && d.toId === tShouvik.id);
  assert.equal(line.amountCents, 19300);
  assert.equal(line.waitingCents, 0);
  assert.equal(line.payableCents, 19300);
  // First request: full ৳193, now waiting for Shouvik to confirm
  applyAction(t, tShihan.id, "recordPayment", { toId: tShouvik.id, amount: 193, note: "bKash 1" }, SETUP);
  const first = t.payments[0];
  assert.equal(first.status, "waiting");
  line = whoWillPayWhom(t).find((d) => d.fromId === tShihan.id && d.toId === tShouvik.id);
  assert.equal(line.amountCents, 19300, "waiting does not clear the due");
  assert.equal(line.waitingCents, 19300);
  assert.equal(line.payableCents, 0);
  // Nothing more can be paid until the due grows
  throws(() => applyAction(t, tShihan.id, "recordPayment", { toId: tShouvik.id, amount: 1 }, SETUP),
    "All your due is waiting for Shouvik to confirm.");
  // Before Shouvik confirms, he buys ৳240 more -> each ৳60, due grows to ৳253
  applyAction(t, tShouvik.id, "addExpense", { product: "Rice", price: 240, date: "2026-12-29" }, SETUP);
  line = whoWillPayWhom(t).find((d) => d.fromId === tShihan.id && d.toId === tShouvik.id);
  assert.equal(line.amountCents, 25300);
  assert.equal(line.waitingCents, 19300);
  assert.equal(line.payableCents, 6000, "payable now = due 253 − waiting 193");
  // More than payable now is refused with easy words
  throws(() => applyAction(t, tShihan.id, "recordPayment", { toId: tShouvik.id, amount: 61 }, SETUP),
    "You can pay now ৳60 only");
  // Second separate request for the new ৳60 is allowed while the first waits
  applyAction(t, tShihan.id, "recordPayment", { toId: tShouvik.id, amount: 60, note: "bKash 2" }, SETUP);
  const second = t.payments[0];
  assert.notEqual(second.id, first.id);
  assert.equal(t.payments.filter((p) => p.status === "waiting").length, 2);
  line = whoWillPayWhom(t).find((d) => d.fromId === tShihan.id && d.toId === tShouvik.id);
  assert.equal(line.waitingCents, 25300);
  assert.equal(line.payableCents, 0);
  throws(() => applyAction(t, tShihan.id, "recordPayment", { toId: tShouvik.id, amount: 1 }, SETUP),
    "All your due is waiting");
  // Receiver confirms the first, rejects the second: each decided separately
  applyAction(t, tShouvik.id, "decidePayment", { id: first.id, confirm: true }, SETUP);
  assert.equal(balances(t).get(tShihan.id), -6000, "only the confirmed 193 cleared");
  line = whoWillPayWhom(t).find((d) => d.fromId === tShihan.id && d.toId === tShouvik.id);
  assert.equal(line.amountCents, 6000);
  assert.equal(line.waitingCents, 6000, "second request still waiting on its own");
  assert.equal(line.payableCents, 0);
  // Confirmed payment stays locked: no re-decide, no flatmate delete, no re-claim
  throws(() => applyAction(t, tShouvik.id, "decidePayment", { id: first.id, confirm: true }, SETUP), "already finished");
  throws(() => applyAction(t, tShihan.id, "deletePayment", { id: first.id }, SETUP), "cannot be deleted by flatmates");
  applyAction(t, tShouvik.id, "decidePayment", { id: second.id, confirm: false }, SETUP);
  assert.equal(balances(t).get(tShihan.id), -6000, "rejected request keeps the 60 due");
  line = whoWillPayWhom(t).find((d) => d.fromId === tShihan.id && d.toId === tShouvik.id);
  assert.equal(line.amountCents, 6000);
  assert.equal(line.waitingCents, 0);
  assert.equal(line.payableCents, 6000, "after rejection he can pay the 60 again");
  // Pay it again and confirm: fully settled
  applyAction(t, tShihan.id, "recordPayment", { toId: tShouvik.id, amount: 60 }, SETUP);
  applyAction(t, tShouvik.id, "decidePayment", { id: t.payments[0].id, confirm: true }, SETUP);
  assert.equal(balances(t).get(tShihan.id), 0);
  assert(!whoWillPayWhom(t).some((d) => d.fromId === tShihan.id && d.toId === tShouvik.id));
  // The browser view carries the same waiting/payable numbers
  const view = publicView(t, tShihan);
  assert(view.dues.every((d) => typeof d.waitingCents === "number" && typeof d.payableCents === "number"));
  ok("multiple waiting payments: due grows, second request allowed, over-payable refused, confirm/reject separately");
}

// One-time fresh-start reset: clear records once, keep members/accounts/invite
{
  const r = seedState();
  const [rShouvik, rShihan] = r.members;
  const adminRes = applyAction(r, null, "createAccount",
    { memberId: rShouvik.id, email: "main-admin@example.com", password: "secret1" }, SETUP);
  applyAction(r, null, "createAccount",
    { memberId: rShihan.id, email: "shihan3@example.com", password: "secret1", code: r.inviteCode }, SETUP);
  // Records of every kind: purchase, waiting payment, confirmed payment, history
  applyAction(r, rShouvik.id, "addExpense", { product: "Rice", price: 800, date: "2026-12-29" }, SETUP);
  applyAction(r, rShihan.id, "recordPayment", { toId: rShouvik.id, amount: 100 }, SETUP);
  applyAction(r, rShouvik.id, "decidePayment", { id: r.payments[0].id, confirm: true }, SETUP);
  applyAction(r, rShihan.id, "recordPayment", { toId: rShouvik.id, amount: 50 }, SETUP);
  assert(r.expenses.length && r.payments.some((p) => p.status === "confirmed")
    && r.payments.some((p) => p.status === "waiting") && r.history.length);
  assert([...balances(r).values()].some((v) => v !== 0));

  // Simulate old saved data from before the reset existed, then a state
  // load (JSON round-trip = what the database stores and returns).
  delete r.resetEpoch;
  const membersBefore = JSON.parse(JSON.stringify(r.members));
  const sessionsBefore = JSON.parse(JSON.stringify(r.sessions));
  const inviteBefore = r.inviteCode;
  const loaded = JSON.parse(JSON.stringify(r));
  assert.equal(applyOneTimeReset(loaded), true, "first load runs the reset");
  assert.deepEqual(loaded.expenses, []);
  assert.deepEqual(loaded.payments, []);
  assert.deepEqual(loaded.history, []);
  assert.equal(loaded.resetEpoch, RESET_EPOCH);
  assert([...balances(loaded).values()].every((v) => v === 0), "all dues/balances zero");
  assert.deepEqual(whoWillPayWhom(loaded), []);
  // Members, accounts, roles, sessions and invite code are untouched
  assert.deepEqual(loaded.members, membersBefore);
  assert.deepEqual(loaded.sessions, sessionsBefore);
  assert.equal(loaded.inviteCode, inviteBefore);
  assert.equal(memberForToken(loaded, adminRes.sessionToken)?.id, rShouvik.id,
    "existing login session still works after reset");
  const view = publicView(loaded, loaded.members[0]);
  assert.equal(view.totalSpentCents, 0);
  assert(view.members.every((m) => m.balanceCents === 0));

  // New records after the reset survive the next load (reset runs once only)
  applyAction(loaded, rShouvik.id, "addExpense", { product: "Egg", price: 400, date: "2026-12-30" }, SETUP);
  const reloaded = JSON.parse(JSON.stringify(loaded));
  assert.equal(applyOneTimeReset(reloaded), false, "second load must not reset again");
  assert.equal(reloaded.expenses.length, 1);
  assert.equal(reloaded.expenses[0].product, "Egg");
  assert(reloaded.history.length > 0, "new history kept");
  assert([...balances(reloaded).values()].some((v) => v !== 0), "new dues kept");

  // A mismatched (older) epoch also resets; fresh seed data is already marked
  const stale = JSON.parse(JSON.stringify(reloaded));
  stale.resetEpoch = "some-older-epoch";
  assert.equal(applyOneTimeReset(stale), true);
  assert.deepEqual(stale.expenses, []);
  assert.equal(applyOneTimeReset(seedState()), false, "fresh seed needs no reset");
  ok("one-time reset clears purchases/payments/history once; members/accounts/sessions/invite kept; new records survive");
}

console.log(`\nAll ${passed} core checks passed.`);
