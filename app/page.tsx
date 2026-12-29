"use client";
import { useCallback, useEffect, useMemo, useState } from "react";

/* eslint-disable @typescript-eslint/no-explicit-any */
type View = any;
const money = (c: number) =>
  "৳" + (c / 100).toLocaleString("en-US", { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 });
const fmtDate = (iso: string) =>
  new Date(iso.length === 10 ? iso + "T12:00:00" : iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const fmtTime = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const todayStr = () => new Date().toLocaleDateString("en-CA");

const NAV = [
  { id: "home", label: "Home", icon: "⌂" },
  { id: "add", label: "Add purchase", icon: "+" },
  { id: "purchases", label: "Purchases", icon: "🧾" },
  { id: "due", label: "Due money", icon: "⇄" },
  { id: "monthly", label: "Monthly", icon: "▦" },
  { id: "history", label: "History", icon: "↺" },
  { id: "members", label: "Members", icon: "👥" },
];

export default function Page() {
  const [view, setView] = useState<View>(null);
  const [section, setSection] = useState("home");
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [payPrefill, setPayPrefill] = useState<any>(null);

  const show = (text: string, error = false) => {
    setToast({ text, error });
    setTimeout(() => setToast(null), 4200);
  };
  const load = useCallback(async () => {
    const r = await fetch("/api/state", { cache: "no-store" });
    setView(await r.json());
  }, []);
  useEffect(() => { load(); }, [load]);

  const act = useCallback(async (action: string, args: any = {}): Promise<boolean> => {
    setBusy(true);
    try {
      const r = await fetch("/api/action", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, args }),
      });
      const data = await r.json();
      if (!data.ok) { show(data.message, true); return false; }
      setView(data.view);
      show(data.message);
      return true;
    } catch {
      show("No internet connection. Please try again.", true);
      return false;
    } finally { setBusy(false); }
  }, []);

  if (!view) return <div className="auth-wrap"><p className="muted">Loading Meal Manager…</p></div>;
  if (!view.me) return (
    <>
      <Auth view={view} act={act} busy={busy} />
      {toast && <div className={"toast" + (toast.error ? " error" : "")}>{toast.text}</div>}
    </>
  );

  const name = (id: string) => view.members.find((m: any) => m.id === id)?.name ?? "Removed flatmate";
  const goPay = (line: any) => { setPayPrefill(line); setSection("due"); };

  return (
    <div className="shell">
      <aside className="side">
        <div className="logo">Meal Manager</div>
        <div className="logo-sub">Flat meal &amp; money</div>
        {NAV.map((n) => (
          <button key={n.id} className={"nav-btn" + (section === n.id ? " on" : "")} onClick={() => setSection(n.id)}>
            <span className="nav-ico">{n.icon}</span><span className="nav-label">{n.label}</span>
          </button>
        ))}
        <div className="spacer" />
        <div className="who" style={{ padding: "0 12px" }}>
          <div style={{ color: "#fff", fontWeight: 700 }}>{view.me.name}{view.me.isAdmin ? " (Admin)" : ""}</div>
          <button className="nav-btn" onClick={() => act("logout")}><span className="nav-ico">⏻</span><span className="nav-label">Log out</span></button>
        </div>
      </aside>
      <main className="main">
        {section === "home" && <Home view={view} name={name} go={setSection} goPay={goPay} act={act} busy={busy} />}
        {section === "add" && <AddPurchase view={view} act={act} busy={busy} done={() => setSection("purchases")} />}
        {section === "purchases" && <Purchases view={view} name={name} act={act} busy={busy} />}
        {section === "due" && <DueMoney view={view} name={name} act={act} busy={busy} prefill={payPrefill} clearPrefill={() => setPayPrefill(null)} />}
        {section === "monthly" && <Monthly view={view} name={name} />}
        {section === "history" && <History view={view} />}
        {section === "members" && <Members view={view} act={act} busy={busy} show={show} />}
      </main>
      {toast && <div className={"toast" + (toast.error ? " error" : "")}>{toast.text}</div>}
    </div>
  );
}

function Avatar({ name }: { name: string }) {
  return <div className="avatar">{name.slice(0, 1).toUpperCase()}</div>;
}
function BalanceText({ cents }: { cents: number }) {
  if (cents < 0) return <span style={{ color: "var(--danger)", fontWeight: 700 }}>Due {money(-cents)}</span>;
  if (cents > 0) return <span style={{ color: "var(--brand-dark)", fontWeight: 700 }}>Will get back {money(cents)}</span>;
  return <span className="muted">No due</span>;
}

function Auth({ view, act, busy }: any) {
  const [tab, setTab] = useState<"login" | "create">("login");
  const [email, setEmail] = useState(""); const [password, setPassword] = useState("");
  const [picked, setPicked] = useState<string>(""); const [newName, setNewName] = useState("");
  const [code, setCode] = useState("");
  const pickedMember = view.members.find((m: any) => m.id === picked);
  return (
    <div className="auth-wrap"><div className="auth-box">
      <h1>Meal Manager</h1>
      <p className="sub">Add what you bought. The price is split equally. See who will pay whom.</p>
      <div className="tabs">
        <button className={tab === "login" ? "on" : ""} onClick={() => setTab("login")}>Log in</button>
        <button className={tab === "create" ? "on" : ""} onClick={() => setTab("create")}>Create account</button>
      </div>
      <div className="card">
        {tab === "create" && (
          <>
            <h3>Who are you?</h3>
            <p className="sub">Choose your name. New flatmate? Choose “+ New flatmate”.</p>
            {view.members.filter((m: any) => m.active).map((m: any) => (
              <button key={m.id} disabled={m.hasAccount}
                className={"choice" + (picked === m.id ? " picked" : "")}
                onClick={() => setPicked(m.id)}>
                <Avatar name={m.name} />
                <span>{m.name}{m.isAdmin ? " [Admin]" : ""}</span>
                <span className="spacer" />
                {m.hasAccount && <span className="pill">✓ Account created</span>}
              </button>
            ))}
            <button className={"choice" + (picked === "new" ? " picked" : "")} onClick={() => setPicked("new")}>
              <div className="avatar" style={{ background: "var(--muted)" }}>+</div><span>New flatmate</span>
            </button>
            {picked === "new" && (<><label>Your name</label>
              <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Write your name" /></>)}
            <label>{pickedMember?.isAdmin ? "Admin setup code (only Shouvik knows this)" : "Flat invite code (ask Shouvik)"}</label>
            <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Write the code" autoCapitalize="characters" />
          </>
        )}
        <label>Email</label>
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" />
        <label>Password</label>
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Your password"
          autoComplete={tab === "login" ? "current-password" : "new-password"} />
        <div style={{ height: 18 }} />
        {tab === "login" ? (
          <button className="btn" style={{ width: "100%" }} disabled={busy}
            onClick={() => act("login", { email, password })}>Log in</button>
        ) : (
          <button className="btn" style={{ width: "100%" }} disabled={busy || !picked}
            onClick={() => act("createAccount", {
              email, password, code,
              memberId: picked === "new" ? "" : picked,
              name: picked === "new" ? newName : "",
            })}>Create my account</button>
        )}
      </div>
    </div></div>
  );
}

function Home({ view, name, go, goPay, act, busy }: any) {
  const me = view.members.find((m: any) => m.id === view.me.id);
  const waitingForMe = view.payments.filter((p: any) => p.status === "waiting" && (p.toId === view.me.id || view.me.isAdmin));
  const myDues = view.dues.filter((d: any) => d.fromId === view.me.id);
  return (
    <>
      <h1>Hello, {view.me.name}</h1>
      <p className="sub">Here is your flat money today.</p>
      <div className="grid">
        <div className="card"><div className="muted">Total spent (all time)</div><div className="big">{money(view.totalSpentCents)}</div></div>
        <div className="card"><div className="muted">Your money</div><div className="big"><BalanceText cents={me?.balanceCents ?? 0} /></div></div>
        <div className="card"><div className="muted">Flatmates</div><div className="big">{view.members.filter((m: any) => m.active).length}</div></div>
      </div>
      {waitingForMe.length > 0 && (
        <div className="card">
          <h2>Please confirm</h2>
          <p className="sub">Did you get this money?</p>
          {waitingForMe.map((p: any) => (
            <div className="list-item" key={p.id}>
              <Avatar name={name(p.fromId)} />
              <div><b>{name(p.fromId)}</b> said: I paid you <b>{money(p.amountCents)}</b>
                {p.note && <div className="muted">{p.note}</div>}</div>
              <span className="spacer" />
              <button className="btn small" disabled={busy} onClick={() => act("decidePayment", { id: p.id, confirm: true })}>I got the money</button>
              <button className="btn danger-ghost" disabled={busy} onClick={() => act("decidePayment", { id: p.id, confirm: false })}>I did not get the money</button>
            </div>
          ))}
        </div>
      )}
      <div className="card">
        <h2>Who will pay whom</h2>
        {view.dues.length === 0 && <p className="sub" style={{ margin: 0 }}>All settled. Nobody has any due. 🎉</p>}
        {[...myDues, ...view.dues.filter((d: any) => d.fromId !== view.me.id)].map((d: any, i: number) => (
          <DueRow key={i} view={view} name={name} line={d} goPay={goPay} />
        ))}
      </div>
      <div className="card">
        <h2>Everyone</h2>
        {view.members.filter((m: any) => m.active).map((m: any) => (
          <div className="list-item" key={m.id}>
            <Avatar name={m.name} /><b>{m.name}</b>
            {m.isAdmin && <span className="pill admin">Admin</span>}
            <span className="spacer" /><BalanceText cents={m.balanceCents} />
          </div>
        ))}
      </div>
      <button className="btn" onClick={() => go("add")}>+ Add what you bought</button>
    </>
  );
}

function DueRow({ view, name, line, goPay }: any) {
  const waiting = view.payments.filter((p: any) => p.status === "waiting" && p.fromId === line.fromId && p.toId === line.toId);
  const canPay = line.fromId === view.me.id || view.me.isAdmin;
  return (
    <div className="list-item">
      <div className="due-card">
        <Avatar name={name(line.fromId)} /><b>{name(line.fromId)}</b>
        <span className="arrow">→</span>
        <Avatar name={name(line.toId)} /><b>{name(line.toId)}</b>
      </div>
      <div>
        <div className="due-amount">{money(line.amountCents)}</div>
        <div className="muted">{name(line.fromId)} will pay {name(line.toId)}</div>
        {waiting.map((p: any) => (
          <div key={p.id} style={{ marginTop: 6 }}>
            <span className="pill wait">Waiting for {name(p.toId)} to confirm he got {money(p.amountCents)}</span>
          </div>
        ))}
      </div>
      <span className="spacer" />
      {canPay && <button className="btn small" onClick={() => goPay(line)}>Pay {name(line.toId)}</button>}
    </div>
  );
}

function AddPurchase({ view, act, busy, done }: any) {
  const [product, setProduct] = useState(""); const [price, setPrice] = useState("");
  const [date, setDate] = useState(todayStr()); const [payerId, setPayerId] = useState(view.me.id);
  const active = view.members.filter((m: any) => m.active);
  const each = price && Number(price) > 0 ? money(Math.round((Number(price) * 100) / active.length)) : null;
  return (
    <>
      <h1>Add what you bought</h1>
      <p className="sub">Write the product and price. It is split equally between {active.length} flatmates.</p>
      <div className="card" style={{ maxWidth: 560 }}>
        <label>What did you buy?</label>
        <input value={product} onChange={(e) => setProduct(e.target.value)} placeholder="Example: Rice, Chicken, Oil" />
        <label>Price (৳)</label>
        <input type="number" inputMode="decimal" min="0" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Example: 600" />
        {each && <p className="muted" style={{ marginTop: 8 }}>Each person pays {each}</p>}
        <label>Date</label>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <label>Who paid?</label>
        {view.me.isAdmin ? (
          <select value={payerId} onChange={(e) => setPayerId(e.target.value)}>
            {active.map((m: any) => <option key={m.id} value={m.id}>{m.name}{m.id === view.me.id ? " (you)" : ""}</option>)}
          </select>
        ) : (
          <div className="row" style={{ padding: "6px 0" }}><Avatar name={view.me.name} /><b>Paid by you ({view.me.name})</b></div>
        )}
        <div style={{ height: 18 }} />
        <button className="btn" style={{ width: "100%" }} disabled={busy}
          onClick={async () => { if (await act("addExpense", { product, price, date, payerId })) done(); }}>
          Add purchase
        </button>
      </div>
    </>
  );
}

function Purchases({ view, name, act, busy }: any) {
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState<any>({});
  const canTouch = (e: any) => view.me.isAdmin || e.addedBy === view.me.id;
  return (
    <>
      <h1>Purchases</h1>
      <p className="sub">Everything the flat bought. Total: <b>{money(view.totalSpentCents)}</b></p>
      <div className="card">
        {view.expenses.length === 0 && <p className="sub" style={{ margin: 0 }}>Nothing bought yet. Add your first purchase.</p>}
        {view.expenses.map((e: any) => (
          <div className="list-item" key={e.id}>
            <Avatar name={name(e.payerId)} />
            <div style={{ minWidth: 180 }}>
              <b>{e.product}</b> · {money(e.priceCents)}
              <div className="muted">Paid by {name(e.payerId)} · {fmtDate(e.date)} · Each person pays {money(e.shares[0]?.shareCents ?? 0)}</div>
            </div>
            <span className="spacer" />
            {canTouch(e) && editId !== e.id && (
              <>
                <button className="btn ghost small" onClick={() => { setEditId(e.id); setForm({ product: e.product, price: e.priceCents / 100, date: e.date, payerId: e.payerId }); }}>Change</button>
                <button className="btn danger-ghost" disabled={busy}
                  onClick={() => confirm(`Delete ${e.product} ${money(e.priceCents)}?`) && act("deleteExpense", { id: e.id })}>Delete</button>
              </>
            )}
            {editId === e.id && (
              <div style={{ width: "100%" }}>
                <label>What was bought?</label>
                <input value={form.product} onChange={(ev) => setForm({ ...form, product: ev.target.value })} />
                <label>Price (৳)</label>
                <input type="number" inputMode="decimal" value={form.price} onChange={(ev) => setForm({ ...form, price: ev.target.value })} />
                <label>Date</label>
                <input type="date" value={form.date} onChange={(ev) => setForm({ ...form, date: ev.target.value })} />
                {view.me.isAdmin && (<><label>Who paid?</label>
                  <select value={form.payerId} onChange={(ev) => setForm({ ...form, payerId: ev.target.value })}>
                    {view.members.filter((m: any) => m.active).map((m: any) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select></>)}
                <div className="row" style={{ marginTop: 16 }}>
                  <button className="btn small" disabled={busy}
                    onClick={async () => { if (await act("editExpense", { id: e.id, ...form })) setEditId(null); }}>Save</button>
                  <button className="btn ghost small" onClick={() => setEditId(null)}>Cancel</button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </>
  );
}

function DueMoney({ view, name, act, busy, prefill, clearPrefill }: any) {
  const myDues = view.dues.filter((d: any) => d.fromId === view.me.id);
  const [toId, setToId] = useState(""); const [amount, setAmount] = useState(""); const [note, setNote] = useState("");
  const [fromId, setFromId] = useState(view.me.id);
  useEffect(() => {
    if (prefill) {
      setFromId(prefill.fromId); setToId(prefill.toId); setAmount(String(prefill.amountCents / 100));
      clearPrefill();
    }
  }, [prefill, clearPrefill]);
  const payerDues = view.dues.filter((d: any) => d.fromId === fromId);
  useEffect(() => {
    if (payerDues.length === 1 && !toId) { setToId(payerDues[0].toId); setAmount(String(payerDues[0].amountCents / 100)); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromId]);
  const chosenDue = payerDues.find((d: any) => d.toId === toId);
  return (
    <>
      <h1>Due money</h1>
      <p className="sub">A due clears only when the other person says: “I got the money.”</p>
      <div className="card">
        <h2>Who will pay whom</h2>
        {view.dues.length === 0 && <p className="sub" style={{ margin: 0 }}>All settled. Nobody has any due. 🎉</p>}
        {view.dues.map((d: any, i: number) => (
          <DueRow key={i} view={view} name={name} line={d}
            goPay={(l: any) => { setFromId(l.fromId); setToId(l.toId); setAmount(String(l.amountCents / 100)); window.scrollTo({ top: 99999, behavior: "smooth" }); }} />
        ))}
      </div>
      <div className="card" style={{ maxWidth: 560 }}>
        <h2>Record a payment</h2>
        <p className="sub">Paid part of your due? Change only the amount. The rest stays as due.</p>
        {view.me.isAdmin && (<><label>Who paid?</label>
          <select value={fromId} onChange={(e) => { setFromId(e.target.value); setToId(""); setAmount(""); }}>
            {view.members.filter((m: any) => m.active).map((m: any) => <option key={m.id} value={m.id}>{m.name}{m.id === view.me.id ? " (you)" : ""}</option>)}
          </select></>)}
        {payerDues.length === 0 ? (
          <p className="sub" style={{ margin: 0 }}>{fromId === view.me.id ? "You have no due. Nothing to pay." : `${name(fromId)} has no due.`}</p>
        ) : (
          <>
            <label>Paid to</label>
            <select value={toId} onChange={(e) => {
              setToId(e.target.value);
              const d = payerDues.find((x: any) => x.toId === e.target.value);
              if (d) setAmount(String(d.amountCents / 100));
            }}>
              <option value="">Choose a person</option>
              {payerDues.map((d: any) => <option key={d.toId} value={d.toId}>{name(d.toId)} — due {money(d.amountCents)}</option>)}
            </select>
            <label>Amount (৳)</label>
            <input type="number" inputMode="decimal" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} />
            {chosenDue && Number(amount) > 0 && Number(amount) * 100 < chosenDue.amountCents &&
              <p className="muted" style={{ marginTop: 8 }}>After this, {money(chosenDue.amountCents - Math.round(Number(amount) * 100))} due will stay.</p>}
            <label>Note / bKash TrxID (if you want)</label>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Example: bKash TrxID 9HX7…" />
            <div style={{ height: 16 }} />
            <button className="btn" style={{ width: "100%" }} disabled={busy || !toId}
              onClick={async () => { if (await act("recordPayment", { fromId, toId, amount, note })) { setAmount(""); setNote(""); setToId(""); } }}>
              I paid{toId ? ` ${name(toId)}` : ""}
            </button>
          </>
        )}
      </div>
      <div className="card">
        <h2>Due money paid</h2>
        <p className="sub">A finished payment cannot be deleted by flatmates. Only Shouvik (Admin) can delete it if needed.</p>
        {view.payments.length === 0 && <p className="sub" style={{ margin: 0 }}>No payment yet.</p>}
        {view.payments.map((p: any) => (
          <div className="list-item" key={p.id}>
            <div style={{ minWidth: 200 }}>
              <b>{name(p.fromId)}</b> paid <b>{name(p.toId)}</b> <b>{money(p.amountCents)}</b>{" "}
              {p.status === "confirmed" && <span className="pill">✓ He got the money</span>}
              {p.status === "waiting" && <span className="pill wait">Waiting for {name(p.toId)} to confirm he got the money</span>}
              {p.status === "rejected" && <span className="pill" style={{ background: "var(--danger-soft)", color: "var(--danger)" }}>He did not get the money</span>}
              <div className="muted">{fmtDate(p.createdAt)}{p.decidedBy ? ` · Confirmed by ${name(p.decidedBy)}` : ""}{p.note ? ` · ${p.note}` : ""}</div>
            </div>
            <span className="spacer" />
            {p.status === "waiting" && (p.toId === view.me.id || view.me.isAdmin) && p.fromId !== view.me.id && (
              <>
                <button className="btn small" disabled={busy} onClick={() => act("decidePayment", { id: p.id, confirm: true })}>I got the money</button>
                <button className="btn danger-ghost" disabled={busy} onClick={() => act("decidePayment", { id: p.id, confirm: false })}>I did not get the money</button>
              </>
            )}
            {((p.status === "confirmed" && view.me.isAdmin) ||
              (p.status !== "confirmed" && (view.me.isAdmin || p.addedBy === view.me.id))) && (
              <button className="btn danger-ghost" disabled={busy}
                onClick={() => confirm(p.status === "confirmed"
                  ? "If you delete this, the due will come back. Delete this finished payment?"
                  : "Delete this payment?") && act("deletePayment", { id: p.id })}>Delete</button>
            )}
          </div>
        ))}
      </div>
    </>
  );
}

function Monthly({ view, name }: any) {
  const now = new Date();
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const [pickedDay, setPickedDay] = useState<number | null>(now.getDate());
  const first = new Date(ym.y, ym.m, 1);
  const daysInMonth = new Date(ym.y, ym.m + 1, 0).getDate();
  const startBlank = (first.getDay() + 6) % 7; // Monday first
  const byDay = useMemo(() => {
    const map: Record<number, { total: number; items: any[] }> = {};
    for (const e of view.expenses) {
      const d = new Date(e.date + "T12:00:00");
      if (d.getFullYear() === ym.y && d.getMonth() === ym.m) {
        const day = d.getDate();
        map[day] = map[day] ?? { total: 0, items: [] };
        map[day].total += e.priceCents; map[day].items.push(e);
      }
    }
    return map;
  }, [view.expenses, ym]);
  const monthTotal = Object.values(byDay).reduce((s, d) => s + d.total, 0);
  const move = (dir: number) => {
    const d = new Date(ym.y, ym.m + dir, 1);
    setYm({ y: d.getFullYear(), m: d.getMonth() }); setPickedDay(null);
  };
  const picked = pickedDay ? byDay[pickedDay] : null;
  const isThisMonth = ym.y === now.getFullYear() && ym.m === now.getMonth();
  return (
    <>
      <h1>Monthly</h1>
      <p className="sub">No monthly reset. Totals keep going. Tap a day to see that day&apos;s purchases.</p>
      <div className="grid">
        <div className="card"><div className="muted">Spent this month</div><div className="big">{money(monthTotal)}</div></div>
        <div className="card"><div className="muted">Total spent (all time)</div><div className="big">{money(view.totalSpentCents)}</div></div>
      </div>
      <div className="card">
        <div className="row">
          <button className="btn ghost small" onClick={() => move(-1)}>← Before</button>
          <h2 style={{ margin: 0 }}>{first.toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</h2>
          <span className="spacer" />
          <button className="btn ghost small" onClick={() => move(1)}>Next →</button>
        </div>
        <div style={{ height: 14 }} />
        <div className="cal">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div className="cal-head" key={d}>{d}</div>)}
          {Array.from({ length: startBlank }).map((_, i) => <div className="cal-day empty" key={"b" + i} />)}
          {Array.from({ length: daysInMonth }).map((_, i) => {
            const day = i + 1;
            const info = byDay[day];
            return (
              <button key={day} onClick={() => setPickedDay(day)}
                className={"cal-day" + (isThisMonth && day === now.getDate() ? " today" : "") + (pickedDay === day ? " picked" : "")}>
                <span className="cal-num">{day}</span>
                {info && <span className="cal-total">{money(info.total)}</span>}
              </button>
            );
          })}
        </div>
      </div>
      {pickedDay && (
        <div className="card">
          <h2>{pickedDay} {first.toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</h2>
          {!picked && <p className="sub" style={{ margin: 0 }}>Nothing bought this day.</p>}
          {picked && (
            <>
              <p className="sub">Day total: <b>{money(picked.total)}</b></p>
              {picked.items.map((e: any) => (
                <div className="list-item" key={e.id}>
                  <Avatar name={name(e.payerId)} />
                  <div><b>{e.product}</b> · {money(e.priceCents)}
                    <div className="muted">Paid by {name(e.payerId)}</div></div>
                </div>
              ))}
            </>
          )}
        </div>
      )}
      <div className="card">
        <h2>This month, person by person</h2>
        {view.members.filter((m: any) => m.active).map((m: any) => {
          const paid = view.expenses
            .filter((e: any) => { const d = new Date(e.date + "T12:00:00"); return e.payerId === m.id && d.getFullYear() === ym.y && d.getMonth() === ym.m; })
            .reduce((s: number, e: any) => s + e.priceCents, 0);
          return (
            <div className="list-item" key={m.id}>
              <Avatar name={m.name} /><b>{m.name}</b><span className="spacer" />
              <span className="muted">Paid this month</span><b>{money(paid)}</b>
            </div>
          );
        })}
      </div>
    </>
  );
}

function History({ view }: any) {
  return (
    <>
      <h1>History</h1>
      <p className="sub">Everything that changed, who did it, and when. History older than 2 months is removed automatically.</p>
      <div className="card">
        {view.history.length === 0 && <p className="sub" style={{ margin: 0 }}>Nothing yet.</p>}
        {view.history.map((h: any) => (
          <div className="list-item" key={h.id}>
            <div>{h.text}<div className="muted">{fmtTime(h.createdAt)}</div></div>
          </div>
        ))}
      </div>
    </>
  );
}

function Members({ view, act, busy, show }: any) {
  const copyCode = async () => {
    try { await navigator.clipboard.writeText(view.inviteCode); show("Invite code copied."); }
    catch { show("Long-press the code to copy it.", true); }
  };
  return (
    <>
      <h1>Members</h1>
      <p className="sub">Shouvik is the Admin. Everyone else is a normal member.</p>
      {view.me.isAdmin && view.inviteCode && (
        <div className="card">
          <h2>Flat invite code</h2>
          <p className="sub">Give this code to a new flatmate. He needs it to create his account.</p>
          <div className="row">
            <span className="big" style={{ letterSpacing: 2 }}>{view.inviteCode}</span>
            <button className="btn ghost small" onClick={copyCode}>Copy code</button>
            <button className="btn ghost small" disabled={busy}
              onClick={() => confirm("Make a new invite code? The old code will not work.") && act("newInviteCode")}>
              Make new code
            </button>
          </div>
        </div>
      )}
      <div className="card">
        {view.members.map((m: any) => (
          <div className="list-item" key={m.id}>
            <Avatar name={m.name} />
            <div>
              <b>{m.name}</b>{m.id === view.me.id ? " (you)" : ""}{" "}
              {m.isAdmin && <span className="pill admin">Admin</span>}{" "}
              {!m.active && <span className="pill wait">Removed</span>}{" "}
              {m.active && !m.hasAccount && <span className="pill wait">No account yet</span>}
              <div className="muted"><BalanceText cents={m.balanceCents} /></div>
            </div>
            <span className="spacer" />
            {view.me.isAdmin && m.active && !m.isAdmin && (
              <button className="btn danger-ghost" disabled={busy}
                onClick={() => confirm(
                  `Remove ${m.name} from the flat?\n` +
                  (m.balanceCents < 0 ? `He still has ${money(-m.balanceCents)} due.\n` : m.balanceCents > 0 ? `He will still get back ${money(m.balanceCents)}.\n` : "") +
                  "Old purchases and payments stay with his name. He cannot log in or share new purchases.")
                  && act("removeMember", { id: m.id })}>
                Remove flatmate
              </button>
            )}
          </div>
        ))}
      </div>
      <div className="card">
        <h2>Your account</h2>
        <p className="sub" style={{ margin: 0 }}>{view.me.name} · {view.me.email}</p>
        <div style={{ height: 14 }} />
        <button className="btn ghost" onClick={() => act("logout")}>Log out</button>
      </div>
    </>
  );
}
