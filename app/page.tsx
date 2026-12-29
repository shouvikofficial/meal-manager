"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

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
  { id: "home", label: "Home", icon: "home" },
  { id: "add", label: "Add purchase", icon: "plus" },
  { id: "purchases", label: "Purchases", icon: "receipt" },
  { id: "due", label: "Due money", icon: "swap" },
  { id: "monthly", label: "Monthly", icon: "calendar" },
  { id: "history", label: "History", icon: "history" },
  { id: "members", label: "Members", icon: "users" },
] as const;

const ICON_PATHS: Record<string, React.ReactNode> = {
  home: <><path d="m3 10.5 9-7.5 9 7.5" /><path d="M5 9.5V21h14V9.5" /><path d="M9.5 21v-6h5v6" /></>,
  plus: <><circle cx="12" cy="12" r="9" /><path d="M12 8v8M8 12h8" /></>,
  receipt: <><path d="M5 3h14v18l-2.3-1.6L14.4 21l-2.4-1.6L9.6 21l-2.3-1.6L5 21z" /><path d="M8.5 8h7M8.5 12h7" /></>,
  swap: <><path d="M4 7h13l-3.5-3.5M20 17H7l3.5 3.5" /></>,
  calendar: <><rect x="3.5" y="5" width="17" height="16" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
  history: <><path d="M3.5 12a8.5 8.5 0 1 1 2.5 6" /><path d="M3.5 12H8M3.5 12l2-4.5" /><path d="M12 8v4.5l3 2" /></>,
  users: <><circle cx="9" cy="8.5" r="3.5" /><path d="M3 20c.6-3.2 3-5 6-5s5.4 1.8 6 5" /><path d="M15.5 5.6a3.5 3.5 0 0 1 0 5.9M17.8 15.4c1.7.7 2.8 2.2 3.2 4.6" /></>,
  wallet: <><path d="M3.5 7A2.5 2.5 0 0 1 6 4.5h12A2.5 2.5 0 0 1 20.5 7v10a2.5 2.5 0 0 1-2.5 2.5H6A2.5 2.5 0 0 1 3.5 17z" /><path d="M16 12.5h.01" /><path d="M3.5 7h17" /></>,
  scale: <><path d="M12 4v16M6 20h12" /><path d="M12 6 5 7m7-1 7 1" /><path d="m5 7-2.5 5a3.4 3.4 0 0 0 5 0L5 7ZM19 7l-2.5 5a3.4 3.4 0 0 0 5 0L19 7Z" /></>,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  arrow: <path d="M4 12h15m-6-6 6 6-6 6" />,
  chevL: <path d="m14.5 5.5-6.5 6.5 6.5 6.5" />,
  chevR: <path d="m9.5 5.5 6.5 6.5-6.5 6.5" />,
  logout: <><path d="M9 21H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3" /><path d="m16 17 5-5-5-5M21 12H9" /></>,
  shield: <><path d="M12 3 5 5.8v5.4c0 4.6 3 7.7 7 9.3 4-1.6 7-4.7 7-9.3V5.8z" /><path d="m9 11.8 2.2 2.2L15.5 9.7" /></>,
  split: <><circle cx="6" cy="6" r="3" /><circle cx="18" cy="18" r="3" /><path d="M8.5 8.5 15.5 15.5M18 5v4h-4M6 19v-4h4" /></>,
  bell: <><path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 3h-15z" /><path d="M10 21a2.2 2.2 0 0 0 4 0" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></>,
  mail: <><rect x="3" y="5.5" width="18" height="13" rx="2.5" /><path d="m4 7.5 8 6 8-6" /></>,
  x: <path d="m6 6 12 12M18 6 6 18" />,
  alert: <><circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16.5h.01" /></>,
  trash: <><path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13" /><path d="M10 11v5M14 11v5" /></>,
};
function Icon({ name, size = 21 }: { name: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICON_PATHS[name]}</svg>
  );
}
function BrandMark({ size = 48 }: { size?: number }) {
  return (
    <div className="brand-mark" style={{ width: size, height: size }}>
      <svg width={size * 0.58} height={size * 0.58} viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 17.5h16" /><path d="M5.5 17.5a6.5 6.5 0 0 1 13 0" />
        <path d="M12 8V6.2" /><circle cx="12" cy="5" r="1.1" fill="currentColor" stroke="none" />
        <path d="M3 20.5h18" />
      </svg>
    </div>
  );
}
function PageHead({ eyebrow, title, sub }: { eyebrow: string; title: React.ReactNode; sub: React.ReactNode }) {
  return (
    <div className="page-head">
      <span className="eyebrow">{eyebrow}</span>
      <h1>{title}</h1>
      <p className="sub">{sub}</p>
    </div>
  );
}
function Empty({ icon, title, text }: { icon: string; title: string; text: string }) {
  return (
    <div className="empty">
      <div className="empty-ico"><Icon name={icon} size={27} /></div>
      <h3>{title}</h3><p>{text}</p>
    </div>
  );
}

export default function Page() {
  const [view, setView] = useState<View>(null);
  const [section, setSection] = useState("home");
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [payPrefill, setPayPrefill] = useState<any>(null);
  const [splashDone, setSplashDone] = useState(false);
  const [confirmBox, setConfirmBox] = useState<any>(null);
  const confirmResolve = useRef<((v: boolean) => void) | null>(null);
  const askConfirm = useCallback((opts: any) => new Promise<boolean>((resolve) => {
    confirmResolve.current = resolve;
    setConfirmBox(opts);
  }), []);
  const closeConfirm = useCallback((value: boolean) => {
    setConfirmBox(null);
    confirmResolve.current?.(value);
    confirmResolve.current = null;
  }, []);

  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = (text: string, error = false) => {
    setToast({ text, error });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), error ? 5200 : 4200);
  };
  const load = useCallback(async () => {
    const r = await fetch("/api/state", { cache: "no-store" });
    setView(await r.json());
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t = setTimeout(() => setSplashDone(true), reduce ? 0 : 600);
    return () => clearTimeout(t);
  }, []);

  const act = useCallback(async (action: string, args: any = {}): Promise<any> => {
    setBusy(true);
    try {
      const r = await fetch("/api/action", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, args }),
      });
      const data = await r.json();
      if (!data.ok) { show(data.message, true); return false; }
      // After login / account creation always land on Home, whatever
      // section was open before logout.
      if (action === "login" || action === "createAccount" || action === "logout") setSection("home");
      setView(data.view);
      show(data.message);
      return data;
    } catch {
      show("No internet connection. Please try again.", true);
      return false;
    } finally { setBusy(false); }
  }, []);

  if (!view || !splashDone) return (
    <div className="splash" role="status" aria-label="Loading Meal Manager">
      <div className="splash-inner">
        <div className="splash-mark"><BrandMark size={84} /></div>
        <div className="splash-name">Meal Manager</div>
        <p className="splash-tag">Flat meal &amp; money, made easy</p>
        <div className="splash-bar"><span /></div>
      </div>
    </div>
  );
  if (!view.me) return (
    <>
      <Auth view={view} act={act} busy={busy} />
      {toast && <Toast toast={toast} onClose={() => setToast(null)} />}
    </>
  );

  const name = (id: string) => view.members.find((m: any) => m.id === id)?.name ?? "Removed flatmate";
  const goPay = (line: any) => { setPayPrefill(line); setSection("due"); };

  return (
    <div className="shell">
      <aside className="side">
        <div className="brand">
          <BrandMark />
          <div className="brand-text">
            <div className="brand-name">Meal Manager</div>
            <div className="brand-sub">Flat meal &amp; money</div>
          </div>
        </div>
        {NAV.map((n) => (
          <button key={n.id} className={"nav-btn" + (section === n.id ? " on" : "")} onClick={() => setSection(n.id)}>
            <span className="nav-ico"><Icon name={n.icon} /></span><span className="nav-label">{n.label}</span>
          </button>
        ))}
        <div className="spacer" />
        <div className="side-foot">
          <div className="who-card">
            <Avatar name={view.me.name} />
            <div className="who-text">
              <div className="who-name">{view.me.name}</div>
              <div className="who-role">{view.me.isMainAdmin ? "Main manager" : view.me.isAdmin ? "Manager" : "Member"}</div>
            </div>
          </div>
          <button className="nav-btn" onClick={() => act("logout")}>
            <span className="nav-ico"><Icon name="logout" /></span><span className="nav-label">Log out</span>
          </button>
        </div>
      </aside>
      <main className="main"><div className="fade-in" key={section}>
        {section === "home" && <Home view={view} name={name} go={setSection} goPay={goPay} act={act} busy={busy} askConfirm={askConfirm} />}
        {section === "add" && <AddPurchase view={view} act={act} busy={busy} done={() => setSection("purchases")} />}
        {section === "purchases" && <Purchases view={view} name={name} act={act} busy={busy} askConfirm={askConfirm} />}
        {section === "due" && <DueMoney view={view} name={name} act={act} busy={busy} prefill={payPrefill} clearPrefill={() => setPayPrefill(null)} askConfirm={askConfirm} />}
        {section === "monthly" && <Monthly view={view} name={name} />}
        {section === "history" && <History view={view} />}
        {section === "members" && <Members view={view} act={act} busy={busy} show={show} askConfirm={askConfirm} />}
      </div></main>
      {toast && <Toast toast={toast} onClose={() => setToast(null)} />}
      {confirmBox && <ConfirmDialog box={confirmBox} onClose={closeConfirm} />}
    </div>
  );
}

function Toast({ toast, onClose }: any) {
  return (
    <div className={"toast" + (toast.error ? " error" : "")} role={toast.error ? "alert" : "status"}>
      <span className="toast-ico"><Icon name={toast.error ? "alert" : "check"} size={19} /></span>
      <span className="toast-text">{toast.text}</span>
      <button type="button" className="toast-close" aria-label="Close message" onClick={onClose}>
        <Icon name="x" size={16} />
      </button>
    </div>
  );
}

function ConfirmDialog({ box, onClose }: any) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const passRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<1 | 2>(1);
  const [password, setPassword] = useState("");
  useEffect(() => {
    if (step === 2) passRef.current?.focus();
    else cancelRef.current?.focus();
  }, [step]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(false); };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [onClose]);
  return (
    <div className="modal-backdrop" onClick={() => onClose(false)}>
      <div className="modal-card" role="alertdialog" aria-modal="true" aria-label={box.title}
        onClick={(e) => e.stopPropagation()}>
        <div className={"modal-ico" + (box.danger ? " danger" : "")}>
          <Icon name={box.danger ? "trash" : "shield"} size={26} />
        </div>
        {step === 1 ? (
          <>
            <h2 className="modal-title">{box.title}</h2>
            {box.message && <p className="modal-msg">{box.message}</p>}
            <div className="modal-actions">
              <button ref={cancelRef} className="btn ghost" onClick={() => onClose(false)}>Cancel</button>
              <button className={"btn" + (box.danger ? " danger" : "")}
                onClick={() => box.passwordPrompt ? setStep(2) : onClose(true)}>
                {box.actionLabel || "Yes"}
              </button>
            </div>
          </>
        ) : (
          <>
            <h2 className="modal-title">{box.passwordPrompt}</h2>
            <p className="modal-msg">For safety, write your own login password. Only then this will be done.</p>
            <label className="modal-label">Your password</label>
            <input ref={passRef} type="password" value={password} autoComplete="current-password"
              placeholder="Write your password"
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && password) onClose(password); }} />
            <div className="modal-actions">
              <button className="btn ghost" onClick={() => onClose(false)}>Cancel</button>
              <button className="btn" disabled={!password} onClick={() => onClose(password)}>
                {box.actionLabel || "Yes"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

const AVATAR_COLORS = [
  "linear-gradient(140deg,#0a9d74,#075c45)", "linear-gradient(140deg,#3b6fd4,#274b96)",
  "linear-gradient(140deg,#8a5cf6,#5b3bb8)", "linear-gradient(140deg,#d97742,#a34d1f)",
  "linear-gradient(140deg,#c94f7c,#93304f)", "linear-gradient(140deg,#0e8fa8,#0a5f73)",
];
function Avatar({ name, small }: { name: string; small?: boolean }) {
  const sum = [...name].reduce((a, c) => a + c.charCodeAt(0), 0);
  return (
    <div className={"avatar" + (small ? " sm" : "")} style={{ background: AVATAR_COLORS[sum % AVATAR_COLORS.length] }}>
      {name.slice(0, 1).toUpperCase()}
    </div>
  );
}
function BalanceText({ cents }: { cents: number }) {
  if (cents < 0) return <span style={{ color: "var(--danger)", fontWeight: 700 }}>Due {money(-cents)}</span>;
  if (cents > 0) return <span style={{ color: "var(--brand-dark)", fontWeight: 700 }}>Will get back {money(cents)}</span>;
  return <span className="muted">No due</span>;
}

function Auth({ view, act, busy }: any) {
  const [tab, setTab] = useState<"login" | "create">("login");
  const [email, setEmail] = useState(""); const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"code" | "names" | "manager">("code");
  const [options, setOptions] = useState<any[] | null>(null);
  const [picked, setPicked] = useState<string>(""); const [newName, setNewName] = useState("");
  const [code, setCode] = useState("");
  const checkCode = async () => {
    const data = await act("checkInviteCode", { code });
    if (data) { setOptions(data.joinOptions ?? []); setMode("names"); }
  };
  return (
    <div className={"auth-wrap" + (tab === "create" && mode === "names" ? " auth-tall" : "")}><div className="auth-split">
      <section className="auth-hero">
        <div className="brand">
          <BrandMark />
          <div>
            <div className="brand-name">Meal Manager</div>
            <div className="brand-sub">Flat meal &amp; money</div>
          </div>
        </div>
        <h1>Flat money, <em>clear and fair</em> for everyone.</h1>
        <p className="lede">Add what you bought. The price is split equally. See who will pay whom — no confusion, no notebook.</p>
        <div className="auth-hero-foot">Private for your flat. Only flatmates with the invite code can join.</div>
      </section>
      <section className="auth-panel">
      <h2>{tab === "login" ? "Welcome back" : "Create your account"}</h2>
      <p className="sub">{tab === "login"
        ? "Log in with your email and password."
        : mode === "manager"
          ? "Main manager account — no code needed. Use the main manager email."
          : mode === "names"
            ? "Choose your name, then write your email and password."
            : "First write the flat invite code. Ask manager for the code."}</p>
      <div className="auth-tabs" role="tablist" aria-label="Log in or create account">
        <button type="button" role="tab" aria-selected={tab === "login"}
          className={tab === "login" ? "on" : ""} onClick={() => setTab("login")}>Log in</button>
        <button type="button" role="tab" aria-selected={tab === "create"}
          className={tab === "create" ? "on" : ""} onClick={() => setTab("create")}>Create account</button>
      </div>
      <div>
        {tab === "create" && mode === "code" && (
          <>
            <label>Flat invite code</label>
            <input value={code} onChange={(e) => setCode(e.target.value)}
              placeholder="Write the code here" autoCapitalize="characters"
              onKeyDown={(e) => { if (e.key === "Enter") checkCode(); }} />
            <p className="muted code-hint" style={{ marginTop: 7 }}>Ask manager for the flat invite code. You need it one time to join the flat.</p>
            <div style={{ height: 8 }} />
            <button className="btn" style={{ width: "100%" }} disabled={busy || !code.trim()}
              onClick={checkCode}>Continue</button>
            {view.adminNeedsSetup && (
              <button className="btn ghost" style={{ width: "100%", marginTop: 10 }} disabled={busy}
                onClick={() => setMode("manager")}>I am the main manager</button>
            )}
          </>
        )}
        {tab === "create" && mode === "names" && (
          <>
            <h3>Choose your name</h3>
            <p className="sub choose-sub">Tap your name below. New flatmate? Tap “New flatmate”.</p>
            <div className="choice-grid">
            {(options ?? []).map((m: any) => (
              <button key={m.id}
                className={"choice" + (picked === m.id ? " picked" : "")}
                onClick={() => setPicked(m.id)}>
                <Avatar name={m.name} />
                <span>{m.name}</span>
                <span className="spacer" />
                <span className="check">{picked === m.id && <Icon name="check" size={14} />}</span>
              </button>
            ))}
            {(options ?? []).length === 0 && (
              <p className="sub">Everyone in the flat already has an account. New flatmate? Tap “New flatmate” below.</p>
            )}
            <button className={"choice" + (picked === "new" ? " picked" : "")} onClick={() => setPicked("new")}>
              <div className="avatar plus">+</div><span>New flatmate</span><span className="spacer" /><span className="check">{picked === "new" && <Icon name="check" size={14} />}</span>
            </button>
            </div>
            {picked === "new" && (<><label>Your name</label>
              <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Write your name" /></>)}
          </>
        )}
        {(tab === "login" || (tab === "create" && mode !== "code")) && (
          <>
            <label>{tab === "create" && mode === "manager" ? "Your email (main manager email)" : "Your email"}</label>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Example: you@example.com" autoComplete="email" />
            <label>{tab === "login" ? "Your password" : "Create a password"}</label>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)}
              placeholder={tab === "login" ? "Write your password" : "Make a password only you know"}
              autoComplete={tab === "login" ? "current-password" : "new-password"} />
            <div style={{ height: 8 }} />
            {tab === "login" ? (
              <button className="btn" style={{ width: "100%" }} disabled={busy}
                onClick={() => act("login", { email, password })}>Log in</button>
            ) : mode === "manager" ? (
              <button className="btn" style={{ width: "100%" }} disabled={busy}
                onClick={() => act("createAccount", { email, password, mainManager: true })}>Create my account</button>
            ) : (
              <button className="btn" style={{ width: "100%" }} disabled={busy || !picked}
                onClick={() => act("createAccount", {
                  email, password, code,
                  memberId: picked === "new" ? "" : picked,
                  name: picked === "new" ? newName : "",
                })}>Create my account</button>
            )}
            {tab === "create" && (
              <button className="btn ghost" style={{ width: "100%", marginTop: 10 }} disabled={busy}
                onClick={() => { setMode("code"); setOptions(null); setPicked(""); }}>
                {mode === "manager" ? "I have a flat invite code" : "Use a different code"}
              </button>
            )}
          </>
        )}
      </div>
      <div className="auth-foot">Meal Manager <span aria-hidden="true">·</span> Flat meal &amp; money, made easy</div>
      </section>
    </div></div>
  );
}

/* A flatmate can send many payment requests, one amount at a time.
   Payable now = current due − already waiting for confirmation. */
const waitingOf = (view: any, line: any): number =>
  line.waitingCents ?? view.payments
    .filter((p: any) => p.status === "waiting" && p.fromId === line.fromId && p.toId === line.toId)
    .reduce((s: number, p: any) => s + p.amountCents, 0);
const payableOf = (view: any, line: any): number =>
  line.payableCents ?? Math.max(0, line.amountCents - waitingOf(view, line));

function Home({ view, name, go, goPay, act, busy, askConfirm }: any) {
  const me = view.members.find((m: any) => m.id === view.me.id);
  const waitingForMe = view.payments.filter((p: any) => p.status === "waiting" && (p.toId === view.me.id || view.me.isAdmin));
  const myDues = view.dues.filter((d: any) => d.fromId === view.me.id);
  return (
    <>
      <PageHead eyebrow="Home" title={<>Hello, {view.me.name}</>} sub="Here is your flat money today." />
      <div className="grid">
        <div className="card stat hero">
          <div className="stat-top"><span className="stat-ico"><Icon name="wallet" size={19} /></span><span className="muted">Total spent (all time)</span></div>
          <div className="big">{money(view.totalSpentCents)}</div>
          <div className="stat-note">No monthly reset. The total keeps going.</div>
        </div>
        <div className="card stat">
          <div className="stat-top"><span className="stat-ico"><Icon name="scale" size={19} /></span><span className="muted">Your money</span></div>
          <div className="big"><BalanceText cents={me?.balanceCents ?? 0} /></div>
          <div className="stat-note">{(me?.balanceCents ?? 0) < 0 ? "Pay from the Due money section." : (me?.balanceCents ?? 0) > 0 ? "Your flatmates will pay you back." : "You are fully settled."}</div>
        </div>
        <div className="card stat">
          <div className="stat-top"><span className="stat-ico"><Icon name="users" size={19} /></span><span className="muted">Flatmates</span></div>
          <div className="big">{view.members.filter((m: any) => m.active).length}</div>
          <div className="stat-note">Every purchase is split equally.</div>
        </div>
      </div>
      {waitingForMe.length > 0 && (
        <div className="card attn">
          <div className="card-head"><div>
            <h2><span className="attn-dot" />Please confirm</h2>
            <p className="sub">Did you get this money?</p>
          </div></div>
          {waitingForMe.map((p: any) => (
            <div className="list-item" key={p.id}>
              <Avatar name={name(p.fromId)} />
              <div><b>{name(p.fromId)}</b> said: I paid {p.toId === view.me.id ? "you" : name(p.toId)} <b>{money(p.amountCents)}</b>
                <div className="muted">{fmtTime(p.createdAt)}{p.note ? ` · ${p.note}` : ""}</div></div>
              <span className="spacer" />
              <button className="btn small" disabled={busy} onClick={() => act("decidePayment", { id: p.id, confirm: true })}>I got the money</button>
              <button className="btn danger-ghost" disabled={busy} onClick={async () => { if (await askConfirm({ title: "You did not get the money?", message: "The due will stay. The other person can pay again.", actionLabel: "Yes, I did not get it", danger: true })) act("decidePayment", { id: p.id, confirm: false }); }}>I did not get the money</button>
            </div>
          ))}
        </div>
      )}
      <div className="card">
        <div className="card-head"><div>
          <h2>Who will pay whom</h2>
          <p className="sub">Your dues come first. Tap Pay when you have paid.</p>
        </div></div>
        {view.dues.length === 0 && <Empty icon="check" title="All settled" text="Nobody has any due. Great — the flat money is fully clear." />}
        {[...myDues, ...view.dues.filter((d: any) => d.fromId !== view.me.id)].map((d: any, i: number) => (
          <DueRow key={i} view={view} name={name} line={d} goPay={goPay} />
        ))}
      </div>
      <div className="card">
        <div className="card-head"><div><h2>Everyone</h2>
        <p className="sub">Each flatmate&apos;s money right now.</p></div></div>
        {view.members.filter((m: any) => m.active).map((m: any) => (
          <div className="member-row" key={m.id}>
            <Avatar name={m.name} />
            <div className="member-row-id">
              <b className="member-row-name">{m.name}</b>
              {m.isMainAdmin ? <span className="pill admin">Main manager</span> : m.isAdmin && <span className="pill admin">Manager</span>}
            </div>
            <div className="member-row-money"><BalanceText cents={m.balanceCents} /></div>
          </div>
        ))}
      </div>
      <button className="btn" onClick={() => go("add")}><Icon name="plus" size={19} />Add what you bought</button>
    </>
  );
}

function DueRow({ view, name, line, goPay }: any) {
  const waitingList = view.payments.filter((p: any) => p.status === "waiting" && p.fromId === line.fromId && p.toId === line.toId);
  const waiting = waitingOf(view, line);
  const payable = payableOf(view, line);
  const canPay = line.fromId === view.me.id || view.me.isAdmin;
  const mine = line.fromId === view.me.id;
  const from = name(line.fromId); const to = name(line.toId);
  return (
    <div className={"due-row" + (waiting > 0 ? " has-status" : "")}>
      <div className="due-people">
        <span className="due-person"><Avatar name={from} /><span>{from}</span></span>
        <span className="due-arrow"><Icon name="arrow" size={16} /></span>
        <span className="due-person"><Avatar name={to} /><span>{to}</span></span>
      </div>
      <div className="due-meta">
        <div className="due-amount">{money(line.amountCents)}</div>
        <div className="muted">{from} will pay {to}</div>
      </div>
      {canPay && (payable > 0
        ? <button className="btn small due-pay" onClick={() => goPay(line)}>Pay</button>
        : <button className="btn small due-pay" disabled>Waiting</button>)}
      {waiting > 0 && (
        <div className="due-status">
          <span className="due-status-ico"><Icon name="clock" size={17} /></span>
          <div className="due-status-main">
            <div className="due-status-title">
              Waiting for {to} to confirm
              {waitingList.length > 1 ? ` · ${waitingList.length} payments` : ""}
            </div>
            <div className="due-status-sub">
              {mine ? `Your due to ${to}` : `${from}'s due to ${to}`} {money(line.amountCents)}
              {" · "}Waiting {money(waiting)}
              {payable > 0
                ? <>{" · "}<b>{mine ? "You" : from} can pay now {money(payable)}</b></>
                : <>{" · "}{mine ? "All your due is waiting." : `All of ${from}'s due is waiting.`}</>}
            </div>
          </div>
          <div className="due-status-amount">{money(waiting)}</div>
        </div>
      )}
    </div>
  );
}

function AddPurchase({ view, act, busy, done }: any) {
  const [product, setProduct] = useState(""); const [price, setPrice] = useState("");
  const [date, setDate] = useState(todayStr()); const [payerId, setPayerId] = useState(view.me.id);
  const active = view.members.filter((m: any) => m.active);
  const each = price && Number(price) > 0 ? money(Math.round((Number(price) * 100) / active.length)) : null;
  const today = todayStr();
  const yesterday = new Date(Date.now() - 24 * 3600 * 1000).toLocaleDateString("en-CA");
  const commonItems = ["Rice", "Chicken", "Oil", "Egg", "Vegetables", "Gas", "Water", "Internet"];
  return (
    <>
      <PageHead eyebrow="Add purchase" title="Add what you bought"
        sub={<>Write the product and price. It is split equally between {active.length} flatmates.</>} />
      <div className="card" style={{ maxWidth: 560 }}>
        <label>What did you buy?</label>
        <input value={product} onChange={(e) => setProduct(e.target.value)} placeholder="Example: Rice, Chicken, Oil" />
        <div className="chip-row" aria-label="Common items">
          {commonItems.map((item) => (
            <button type="button" key={item}
              className={"item-chip" + (product.trim().toLowerCase() === item.toLowerCase() ? " on" : "")}
              onClick={() => setProduct(item)}>{item}</button>
          ))}
        </div>
        <label>Price</label>
        <div className="price-wrap">
          <span className="price-prefix" aria-hidden="true">৳</span>
          <input type="number" inputMode="decimal" min="0" value={price}
            onChange={(e) => setPrice(e.target.value)} placeholder="Example: 600" />
        </div>
        {each && (
          <div className="split-preview">
            <span className="split-preview-ico"><Icon name="split" size={17} /></span>
            <span>Each person pays <b>{each}</b> · split between {active.length} flatmates</span>
          </div>
        )}
        <label>Date</label>
        <div className="date-quick" role="group" aria-label="Quick date">
          <button type="button" className={date === today ? "on" : ""} onClick={() => setDate(today)}>Today</button>
          <button type="button" className={date === yesterday ? "on" : ""} onClick={() => setDate(yesterday)}>Yesterday</button>
        </div>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <label>Who paid?</label>
        {view.me.isAdmin ? (
          <select value={payerId} onChange={(e) => setPayerId(e.target.value)}>
            {active.map((m: any) => <option key={m.id} value={m.id}>{m.name}{m.id === view.me.id ? " (you)" : ""}</option>)}
          </select>
        ) : (
          <div className="paid-by-box">
            <Avatar name={view.me.name} small />
            <span>Paid by you <b>({view.me.name})</b></span>
          </div>
        )}
        <div style={{ height: 8 }} />
        <button className="btn" style={{ width: "100%" }} disabled={busy}
          onClick={async () => { if (await act("addExpense", { product, price, date, payerId })) done(); }}>
          Add purchase
        </button>
      </div>
    </>
  );
}

function Purchases({ view, name, act, busy, askConfirm }: any) {
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState<any>({});
  const canTouch = (e: any) => view.me.isAdmin || e.addedBy === view.me.id;
  return (
    <>
      <PageHead eyebrow="Purchases" title="Purchases"
        sub={<>Everything the flat bought. Total: <b>{money(view.totalSpentCents)}</b></>} />
      <div className="card">
        {view.expenses.length === 0 && <Empty icon="receipt" title="Nothing bought yet" text="Add your first purchase from the Add purchase section." />}
        {view.expenses.map((e: any) => (
          <div className="list-item" key={e.id}>
            <Avatar name={name(e.payerId)} />
            <div className="item-main">
              <span className="item-title">{e.product}</span> · <span className="item-price">{money(e.priceCents)}</span>
              <div className="muted">Paid by {name(e.payerId)} · {fmtDate(e.date)} · Each person pays {money(e.shares[0]?.shareCents ?? 0)}</div>
            </div>
            <span className="spacer" />
            {canTouch(e) && editId !== e.id && (
              <>
                <button className="btn ghost small" onClick={() => { setEditId(e.id); setForm({ product: e.product, price: e.priceCents / 100, date: e.date, payerId: e.payerId }); }}>Change</button>
                <button className="btn danger-ghost" disabled={busy}
                  onClick={async () => { if (await askConfirm({ title: `Delete ${e.product}?`, message: `Price ${money(e.priceCents)}. This purchase will be removed for everyone.`, actionLabel: "Delete", danger: true })) act("deleteExpense", { id: e.id }); }}>Delete</button>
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

function DueMoney({ view, name, act, busy, prefill, clearPrefill, askConfirm }: any) {
  const myDues = view.dues.filter((d: any) => d.fromId === view.me.id);
  const [toId, setToId] = useState(""); const [amount, setAmount] = useState(""); const [note, setNote] = useState("");
  const [fromId, setFromId] = useState(view.me.id);
  useEffect(() => {
    if (prefill) {
      setFromId(prefill.fromId); setToId(prefill.toId);
      setAmount(String(payableOf(view, prefill) / 100));
      clearPrefill();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill, clearPrefill]);
  const payerDues = view.dues.filter((d: any) => d.fromId === fromId);
  useEffect(() => {
    if (payerDues.length === 1 && !toId) { setToId(payerDues[0].toId); setAmount(String(payableOf(view, payerDues[0]) / 100)); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromId]);
  const chosenDue = payerDues.find((d: any) => d.toId === toId);
  const chosenWaiting = chosenDue ? waitingOf(view, chosenDue) : 0;
  const chosenPayable = chosenDue ? payableOf(view, chosenDue) : 0;
  const amountCents = Math.round(Number(amount) * 100);
  const amountTooMuch = !!chosenDue && Number(amount) > 0 && amountCents > chosenPayable;
  const mine = fromId === view.me.id;
  return (
    <>
      <PageHead eyebrow="Due money" title="Due money"
        sub={<>A due clears only when the other person says: “I got the money.”</>} />
      <div className="card">
        <div className="card-head"><div>
          <h2>Who will pay whom</h2>
          <p className="sub">Tap Pay on your due. The receiver is filled in for you.</p>
        </div></div>
        {view.dues.length === 0 && <Empty icon="check" title="All settled" text="Nobody has any due. Great — the flat money is fully clear." />}
        {view.dues.map((d: any, i: number) => (
          <DueRow key={i} view={view} name={name} line={d}
            goPay={(l: any) => { setFromId(l.fromId); setToId(l.toId); setAmount(String(payableOf(view, l) / 100)); window.scrollTo({ top: 99999, behavior: "smooth" }); }} />
        ))}
      </div>
      <div className="card" style={{ maxWidth: 560 }}>
        <div className="card-head"><div>
          <h2>Record a payment</h2>
          <p className="sub">Paid part of your due? Change only the amount. The rest stays as due.</p>
        </div></div>
        {view.me.isAdmin && (<><label>Who paid?</label>
          <select value={fromId} onChange={(e) => { setFromId(e.target.value); setToId(""); setAmount(""); }}>
            {view.members.filter((m: any) => m.active).map((m: any) => <option key={m.id} value={m.id}>{m.name}{m.id === view.me.id ? " (you)" : ""}</option>)}
          </select></>)}
        {payerDues.length === 0 ? (
          <Empty icon="check" title="No due" text={fromId === view.me.id ? "You have no due. Nothing to pay." : `${name(fromId)} has no due.`} />
        ) : (
          <>
            <label>Paid to</label>
            <select value={toId} onChange={(e) => {
              setToId(e.target.value);
              const d = payerDues.find((x: any) => x.toId === e.target.value);
              if (d) setAmount(String(payableOf(view, d) / 100));
            }}>
              <option value="">Choose a person</option>
              {payerDues.map((d: any) => (
                <option key={d.toId} value={d.toId}>
                  {name(d.toId)} — due {money(d.amountCents)}
                  {waitingOf(view, d) > 0 ? `, can pay now ${money(payableOf(view, d))}` : ""}
                </option>
              ))}
            </select>
            {chosenDue && (
              <div className="pay-breakdown">
                <div><span>{mine ? `Your due to ${name(toId)}` : `${name(fromId)}'s due to ${name(toId)}`}</span><b>{money(chosenDue.amountCents)}</b></div>
                {chosenWaiting > 0 && (
                  <div><span>Waiting for {name(toId)} to confirm</span><b>{money(chosenWaiting)}</b></div>
                )}
                <div className="pay-breakdown-now">
                  <span>{mine ? "You can pay now" : `${name(fromId)} can pay now`}</span><b>{money(chosenPayable)}</b>
                </div>
              </div>
            )}
            {chosenDue && chosenPayable <= 0 ? (
              <p className="pay-all-waiting">
                {mine
                  ? `All your due is waiting for ${name(toId)} to confirm.`
                  : `All of ${name(fromId)}'s due is waiting for ${name(toId)} to confirm.`}
              </p>
            ) : (
              <>
                <label>Amount (৳)</label>
                <input type="number" inputMode="decimal" min="0"
                  max={chosenDue ? chosenPayable / 100 : undefined}
                  value={amount} onChange={(e) => setAmount(e.target.value)} />
                {amountTooMuch && (
                  <p className="pay-error">
                    {mine ? "You" : name(fromId)} can pay now {money(chosenPayable)} only.
                    {chosenWaiting > 0 ? ` ${money(chosenWaiting)} is already waiting for ${name(toId)} to confirm.` : ""}
                  </p>
                )}
                {chosenDue && Number(amount) > 0 && !amountTooMuch && amountCents < chosenPayable &&
                  <p style={{ marginTop: 10 }}><span className="pill wait">After this, {mine ? "you" : name(fromId)} can still pay {money(chosenPayable - amountCents)}.</span></p>}
                <label>Note / bKash TrxID (if you want)</label>
                <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Example: bKash TrxID 9HX7…" />
                <div style={{ height: 16 }} />
                <button className="btn" style={{ width: "100%" }}
                  disabled={busy || !toId || amountTooMuch || !(Number(amount) > 0)}
                  onClick={async () => { if (await act("recordPayment", { fromId, toId, amount, note })) { setAmount(""); setNote(""); setToId(""); } }}>
                  I paid{toId ? ` ${name(toId)}` : ""}
                </button>
              </>
            )}
          </>
        )}
      </div>
      <div className="card">
        <div className="card-head"><div>
          <h2>Due money paid</h2>
          <p className="sub">A finished payment cannot be deleted by flatmates. Only a manager can delete it if needed.</p>
        </div></div>
        {view.payments.length === 0 && <Empty icon="swap" title="No payment yet" text="When someone pays a due, it will show here." />}
        {view.payments.map((p: any) => (
          <div className="list-item" key={p.id}>
            <div className="item-main">
              <b>{name(p.fromId)}</b> paid <b>{name(p.toId)}</b> <b>{money(p.amountCents)}</b>{" "}
              {p.status === "confirmed" && <span className="pill">✓ He got the money</span>}
              {p.status === "waiting" && <span className="wait-tag"><Icon name="clock" size={14} />Waiting for {name(p.toId)} to confirm he got the money</span>}
              {p.status === "rejected" && <span className="pill bad">He did not get the money</span>}
              <div className="muted">{fmtTime(p.createdAt)}{p.decidedBy ? ` · Confirmed by ${name(p.decidedBy)}` : ""}{p.note ? ` · ${p.note}` : ""}</div>
            </div>
            <span className="spacer" />
            {p.status === "waiting" && (p.toId === view.me.id || view.me.isAdmin) && p.fromId !== view.me.id && (
              <>
                <button className="btn small" disabled={busy} onClick={() => act("decidePayment", { id: p.id, confirm: true })}>I got the money</button>
                <button className="btn danger-ghost" disabled={busy} onClick={async () => { if (await askConfirm({ title: "You did not get the money?", message: "The due will stay. The other person can pay again.", actionLabel: "Yes, I did not get it", danger: true })) act("decidePayment", { id: p.id, confirm: false }); }}>I did not get the money</button>
              </>
            )}
            {((p.status === "confirmed" && view.me.isAdmin) ||
              (p.status !== "confirmed" && (view.me.isAdmin || p.addedBy === view.me.id))) && (
              <button className="btn danger-ghost" disabled={busy}
                onClick={async () => { if (await askConfirm(p.status === "confirmed"
                  ? { title: "Delete this finished payment?", message: "If you delete this, the due will come back.", actionLabel: "Delete", danger: true }
                  : { title: "Delete this payment?", message: "This payment record will be removed.", actionLabel: "Delete", danger: true })) act("deletePayment", { id: p.id }); }}>Delete</button>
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
      <PageHead eyebrow="Monthly" title="Monthly"
        sub="No monthly reset. Totals keep going. Tap a day to see that day's purchases." />
      <div className="grid">
        <div className="card stat hero">
          <div className="stat-top"><span className="stat-ico"><Icon name="calendar" size={19} /></span><span className="muted">Spent this month</span></div>
          <div className="big">{money(monthTotal)}</div>
          <div className="stat-note">{first.toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</div>
        </div>
        <div className="card stat">
          <div className="stat-top"><span className="stat-ico"><Icon name="wallet" size={19} /></span><span className="muted">Total spent (all time)</span></div>
          <div className="big">{money(view.totalSpentCents)}</div>
          <div className="stat-note">From the first purchase until today.</div>
        </div>
      </div>
      <div className="card">
        <div className="month-nav">
          <h2>{first.toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</h2>
          <span className="spacer" />
          <button className="btn ghost small" onClick={() => move(-1)}>Before</button>
          <button className="btn ghost small" onClick={() => move(1)}>Next</button>
        </div>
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
                {info && <><span className="cal-total">{money(info.total)}</span><span className="cal-dot" /></>}
              </button>
            );
          })}
        </div>
      </div>
      {pickedDay && (
        <div className="card">
          <div className="card-head"><div><h2>{pickedDay} {first.toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</h2></div></div>
          {!picked && <Empty icon="receipt" title="Nothing bought this day" text="No purchase on this day." />}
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
        <div className="card-head"><div><h2>This month, person by person</h2>
        <p className="sub">How much each flatmate paid this month.</p></div></div>
        {view.members.filter((m: any) => m.active).map((m: any) => {
          const paid = view.expenses
            .filter((e: any) => { const d = new Date(e.date + "T12:00:00"); return e.payerId === m.id && d.getFullYear() === ym.y && d.getMonth() === ym.m; })
            .reduce((s: number, e: any) => s + e.priceCents, 0);
          return (
            <div className="member-row" key={m.id}>
              <Avatar name={m.name} />
              <div className="member-row-id"><b className="member-row-name">{m.name}</b></div>
              <div className="member-row-money">
                <span className="muted">Paid this month</span> <b>{money(paid)}</b>
              </div>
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
      <PageHead eyebrow="History" title="History"
        sub="Everything that changed, who did it, and when. History older than 2 months is removed automatically." />
      <div className="card">
        {view.history.length === 0 && <Empty icon="history" title="Nothing yet" text="Every change will show here, openly for all flatmates." />}
        <div className="timeline">
          {view.history.map((h: any) => (
            <div className="tl-item" key={h.id}>
              <span className="tl-dot" />
              <div className="tl-text">{h.text}</div>
              <div className="tl-time">{fmtTime(h.createdAt)}</div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

function Members({ view, act, busy, show, askConfirm }: any) {
  const copyCode = async () => {
    try { await navigator.clipboard.writeText(view.inviteCode); show("Invite code copied."); }
    catch { show("Long-press the code to copy it.", true); }
  };
  return (
    <>
      <PageHead eyebrow="Members" title="Members"
        sub="The main manager can never be removed. A manager can manage members, see the invite code, and fix any entry." />
      {view.me.isAdmin && view.inviteCode && (
        <div className="invite-card">
          <div className="invite-text">
            <h2>Flat invite code</h2>
            <p>Give this code to a new flatmate. One code works for one flatmate only. After they join, a new code comes automatically.</p>
          </div>
          <div className="invite-code">{view.inviteCode}</div>
          <div className="invite-actions">
            <button className="btn gold" onClick={copyCode}>Copy code</button>
            <button className="btn invite-ghost" disabled={busy}
              onClick={async () => { if (await askConfirm({ title: "Make a new invite code?", message: "The old code will not work. Give the new code to new flatmates.", actionLabel: "Make new code" })) act("newInviteCode"); }}>
              Make new code
            </button>
          </div>
        </div>
      )}
      <div className="card-head members-head"><div>
        <h2>Flatmates</h2>
        <p className="sub">{view.me.isAdmin
          ? "You are a manager. You can make a flatmate a manager, or remove his manager role."
          : "Managers can manage the flat. Normal members manage only their own entries."}</p>
      </div></div>
      <div className="member-grid">
        {view.members.filter((m: any) => m.active).map((m: any) => (
          <div className="member-card" key={m.id}>
            <div className="member-top">
              <span className="member-avatar"><Avatar name={m.name} /></span>
              <div className="member-id">
                <div className="member-name">{m.name}{m.id === view.me.id ? " (you)" : ""}</div>
                <div className="member-pills">
                  {m.isMainAdmin ? <span className="pill admin">Main manager</span>
                    : m.isAdmin ? <span className="pill admin">Manager</span>
                    : <span className="pill">Member</span>}
                  {!m.hasAccount && <span className="pill wait">No account yet</span>}
                </div>
              </div>
            </div>
            <div className={"member-money " + (m.balanceCents < 0 ? "due" : m.balanceCents > 0 ? "back" : "clear")}>
              <span>{m.balanceCents < 0 ? "Has due" : m.balanceCents > 0 ? "Will get back" : "All clear"}</span>
              <b>{m.balanceCents === 0 ? "✓" : money(Math.abs(m.balanceCents))}</b>
            </div>
            {view.me.isAdmin && !m.isMainAdmin && m.id !== view.me.id && (
              <div className="member-actions">
                {!m.isAdmin ? (
                  <button className="btn ghost small" disabled={busy}
                    onClick={async () => { const pw = await askConfirm({
                      title: `Make ${m.name} a manager?`,
                      message: `${m.name} will become a manager. He can do everything a manager can do: manage members, see the invite code, fix any entry, and make or remove other managers.`,
                      actionLabel: "Make manager",
                      passwordPrompt: `Write your password to make ${m.name} a manager`,
                    }); if (pw) act("setAdminRole", { id: m.id, makeAdmin: true, password: pw }); }}>
                    <Icon name="shield" size={17} />Make manager
                  </button>
                ) : (
                  <button className="btn ghost small" disabled={busy}
                    onClick={async () => { if (await askConfirm({
                      title: `Remove ${m.name}'s manager role?`,
                      message: `${m.name} will become a normal member. He can still use the app and manage his own entries.`,
                      actionLabel: "Remove manager", danger: true,
                    })) act("setAdminRole", { id: m.id, makeAdmin: false }); }}>
                    Remove manager
                  </button>
                )}
                <button className="btn danger-ghost" disabled={busy}
                  onClick={async () => { if (await askConfirm({
                    title: `Remove ${m.name}?`,
                    message: `All of ${m.name}'s information and calculations will be deleted. His purchases and payments will be removed and everyone's due will be calculated again. This cannot be undone.`,
                    actionLabel: "Remove", danger: true,
                  })) act("removeMember", { id: m.id }); }}>
                  Remove flatmate
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="account-card">
        <div className="account-head"><h2>Your account</h2></div>
        <div className="account-main">
          <span className="member-avatar account-avatar"><Avatar name={view.me.name} /></span>
          <div className="account-id">
            <div className="member-name">{view.me.name}</div>
            <div className="member-pills">
              {view.me.isMainAdmin ? <span className="pill admin">Main manager</span>
                : view.me.isAdmin ? <span className="pill admin">Manager</span>
                : <span className="pill">Member</span>}
            </div>
          </div>
          <div className="account-email">
            <span className="account-email-ico"><Icon name="mail" size={17} /></span>
            <span>{view.me.email}</span>
          </div>
          <button className="btn ghost account-logout" onClick={() => act("logout")}>
            <Icon name="logout" size={18} />Log out
          </button>
        </div>
      </div>
    </>
  );
}
