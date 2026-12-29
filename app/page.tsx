"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { smartItemSuggestions, suggestionFor } from "../lib/suggestions";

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
// Phone bottom bar: five clean tabs only, Add raised in the centre.
// Monthly, History and Members live in the "More" bottom sheet.
const PHONE_TABS = [
  { id: "home", label: "Home", icon: "home" },
  { id: "purchases", label: "Purchases", icon: "receipt" },
  { id: "add", label: "Add", icon: "plus" },
  { id: "due", label: "Due", icon: "swap" },
  { id: "more", label: "More", icon: "more" },
] as const;
const MORE_TABS = [
  { id: "monthly", label: "Monthly", icon: "calendar", text: "See this month, day by day" },
  { id: "history", label: "History", icon: "history", text: "Who did what, and when" },
  { id: "members", label: "Members", icon: "users", text: "Flatmates, invite code and backup" },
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
  download: <><path d="M12 4v11m0 0 4.5-4.5M12 15 7.5 10.5" /><path d="M4 17v1.5A2.5 2.5 0 0 0 6.5 21h11A2.5 2.5 0 0 0 20 18.5V17" /></>,
  upload: <><path d="M12 15V4m0 0L7.5 8.5M12 4l4.5 4.5" /><path d="M4 17v1.5A2.5 2.5 0 0 0 6.5 21h11A2.5 2.5 0 0 0 20 18.5V17" /></>,
  dots: <><circle cx="12" cy="5" r="1.6" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" /><circle cx="12" cy="19" r="1.6" fill="currentColor" stroke="none" /></>,
  more: <><rect x="4" y="4" width="7" height="7" rx="2" /><rect x="13" y="4" width="7" height="7" rx="2" /><rect x="4" y="13" width="7" height="7" rx="2" /><rect x="13" y="13" width="7" height="7" rx="2" /></>,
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
  const [moreOpen, setMoreOpen] = useState(false);
  const [resetCodeFor, setResetCodeFor] = useState<any>(null);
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
    if (!moreOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMoreOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [moreOpen]);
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
      if (action === "login" || action === "createAccount" || action === "createFlat" || action === "restoreAsNewFlat" || action === "logout") setSection("home");
      setView(data.view);
      show(data.message);
      return data;
    } catch {
      show("No internet connection. Please try again.", true);
      return false;
    } finally { setBusy(false); }
  }, []);

  const confirmLogout = useCallback(async () => {
    if (await askConfirm({
      title: "Log out?",
      message: "You will need your email and password to log in again.",
      actionLabel: "Log out", danger: true, icon: "logout",
    })) act("logout");
  }, [askConfirm, act]);

  if (!view || !splashDone) return (
    <div className="splash" role="status" aria-label="Loading Flat Manager">
      <div className="splash-inner">
        <div className="splash-mark"><BrandMark size={84} /></div>
        <div className="splash-name">Flat Manager</div>
        <p className="splash-tag">Flat money, clear and fair for everyone</p>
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
  if (view.me.mustChangePassword) return (
    <>
      <SetNewPassword view={view} act={act} busy={busy} confirmLogout={confirmLogout} />
      {toast && <Toast toast={toast} onClose={() => setToast(null)} />}
      {confirmBox && <ConfirmDialog box={confirmBox} onClose={closeConfirm} />}
    </>
  );

  const name = (id: string) => view.members.find((m: any) => m.id === id)?.name ?? "Removed flatmate";
  const goPay = (line: any) => { setPayPrefill(line); setSection("due"); };
  // Nav badges: payments waiting for me to confirm, and my own due.
  const waitingForMe = (view.payments ?? []).filter(
    (p: any) => p.status === "waiting" && p.toId === view.me.id).length;
  const myDue = (view.dues ?? []).some(
    (d: any) => d.fromId === view.me.id && d.payableCents > 0);
  const navIndex = NAV.findIndex((n) => n.id === section);
  const moreActive = MORE_TABS.some((n) => n.id === section);
  const phoneIndex = moreActive ? 4
    : PHONE_TABS.findIndex((n) => n.id === section);

  return (
    <div className="shell">
      <aside className="side">
        <div className="brand">
          <BrandMark />
          <div className="brand-text">
            <div className="brand-name">Flat Manager</div>
            <div className="brand-sub">{view.flatName ?? "Flat money, made easy"}</div>
          </div>
        </div>
        <nav className="nav-list" aria-label="Main"
          style={{ "--nav-i": navIndex } as React.CSSProperties}>
          <span className="nav-indicator" aria-hidden="true" />
          {NAV.map((n) => (
            <button key={n.id} title={n.label} aria-label={n.label}
              aria-current={section === n.id ? "page" : undefined}
              className={`nav-btn nav-${n.id}` + (section === n.id ? " on" : "")}
              onClick={() => setSection(n.id)}>
              <span className="nav-ico"><Icon name={n.icon} /></span>
              <span className="nav-label">{n.label}</span>
              {n.id === "due" && waitingForMe > 0 && (
                <span className="nav-badge" aria-label={`${waitingForMe} payment${waitingForMe > 1 ? "s" : ""} waiting for you`}>
                  {waitingForMe > 9 ? "9+" : waitingForMe}
                </span>
              )}
              {n.id === "due" && waitingForMe === 0 && myDue && (
                <span className="nav-badge dot" aria-label="You have due money" />
              )}
            </button>
          ))}
        </nav>

        {/* Phone only: five clean tabs. Tablet/desktop use the list above. */}
        <nav className="phone-nav" aria-label="Main"
          style={{ "--nav-pi": phoneIndex } as React.CSSProperties}>
          <span className="phone-nav-indicator" aria-hidden="true" />
          {PHONE_TABS.map((n) => {
            const isMore = n.id === "more";
            const on = isMore ? moreActive || moreOpen : section === n.id;
            return (
              <button key={n.id} aria-label={isMore ? "More sections" : n.label}
                aria-current={!isMore && section === n.id ? "page" : undefined}
                aria-haspopup={isMore ? "dialog" : undefined}
                aria-expanded={isMore ? moreOpen : undefined}
                className={`phone-tab phone-tab-${n.id}` + (on ? " on" : "")}
                onClick={() => isMore ? setMoreOpen((v) => !v)
                  : (setSection(n.id), setMoreOpen(false))}>
                <span className="phone-tab-ico"><Icon name={n.icon} size={22} /></span>
                <span className="phone-tab-label">{n.label}</span>
                {n.id === "due" && waitingForMe > 0 && (
                  <span className="nav-badge phone-badge" aria-label={`${waitingForMe} payment${waitingForMe > 1 ? "s" : ""} waiting for you`}>
                    {waitingForMe > 9 ? "9+" : waitingForMe}
                  </span>
                )}
                {n.id === "due" && waitingForMe === 0 && myDue && (
                  <span className="nav-badge dot phone-badge" aria-label="You have due money" />
                )}
              </button>
            );
          })}
        </nav>
        <div className="spacer" />
        <div className="side-foot">
          <div className="who-card">
            <Avatar name={view.me.name} />
            <div className="who-text">
              <div className="who-name">{view.me.name}</div>
              <div className="who-role">{view.me.isMainAdmin ? "Main manager" : view.me.isAdmin ? "Manager" : "Member"}</div>
            </div>
          </div>
          <button className="nav-btn logout-nav" onClick={confirmLogout}>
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
        {section === "members" && <Members view={view} act={act} busy={busy} show={show} askConfirm={askConfirm} setResetCodeFor={setResetCodeFor} confirmLogout={confirmLogout} />}
      </div></main>

      {moreOpen && (
        <div className="more-backdrop" onClick={() => setMoreOpen(false)}>
          <div className="more-sheet" role="dialog" aria-modal="true" aria-label="More sections"
            onClick={(e) => e.stopPropagation()}>
            <div className="more-grab" aria-hidden="true" />
            <div className="more-head">
              <div>
                <h2>More</h2>
                <p>Monthly, history and your flatmates.</p>
              </div>
              <button type="button" className="more-close" aria-label="Close"
                onClick={() => setMoreOpen(false)}><Icon name="x" size={18} /></button>
            </div>
            {MORE_TABS.map((n) => (
              <button key={n.id} type="button"
                aria-current={section === n.id ? "page" : undefined}
                className={"more-item" + (section === n.id ? " on" : "")}
                onClick={() => { setSection(n.id); setMoreOpen(false); }}>
                <span className="more-item-ico"><Icon name={n.icon} size={22} /></span>
                <span className="more-item-text"><b>{n.label}</b><span>{n.text}</span></span>
                {section === n.id
                  ? <span className="more-item-check"><Icon name="check" size={16} /></span>
                  : <span className="more-item-chev"><Icon name="chevR" size={17} /></span>}
              </button>
            ))}
            <div className="more-sep" aria-hidden="true" />
            <button type="button" className="more-item more-logout"
              onClick={() => { setMoreOpen(false); confirmLogout(); }}>
              <span className="more-item-ico"><Icon name="logout" size={22} /></span>
              <span className="more-item-text"><b>Log out</b><span>Leave this account on this phone</span></span>
            </button>
          </div>
        </div>
      )}
      {toast && <Toast toast={toast} onClose={() => setToast(null)} />}
      {confirmBox && <ConfirmDialog box={confirmBox} onClose={closeConfirm} />}
      {resetCodeFor && (
        <div className="modal-backdrop" onClick={() => setResetCodeFor(null)}>
          <div className="modal-card" role="alertdialog" aria-modal="true"
            aria-label={`One-time code for ${resetCodeFor.name}`}
            onClick={(e) => e.stopPropagation()}>
            <div className="modal-ico"><Icon name="shield" size={26} /></div>
            <h2 className="modal-title">One-time code for {resetCodeFor.name}</h2>
            <p className="modal-msg">Give this code to {resetCodeFor.name}. It works one time only, for 24 hours. He logs in with his email and this code instead of his password.</p>
            <div className="reset-code">{resetCodeFor.code}</div>
            <div className="modal-actions">
              <button className="btn ghost" onClick={async () => {
                try { await navigator.clipboard.writeText(resetCodeFor.code); show("Code copied."); }
                catch { show("Long-press the code to copy it.", true); }
              }}>Copy code</button>
              <button className="btn" onClick={() => setResetCodeFor(null)}>Done</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* After logging in with a one-time code: set a new password, then Home. */
function SetNewPassword({ view, act, busy, confirmLogout }: any) {
  const [password, setPassword] = useState(""); const [confirm, setConfirm] = useState("");
  return (
    <div className="auth-wrap"><div className="auth-split">
      <section className="auth-hero">
        <div className="brand">
          <BrandMark />
          <div>
            <div className="brand-name">Flat Manager</div>
            <div className="brand-sub">{view.flatName ?? "Flat money, made easy"}</div>
          </div>
        </div>
        <h1>Flat money, <em>clear and fair</em> for everyone.</h1>
        <p className="lede">Add what you bought. The price is split equally. See who will pay whom — no confusion, no notebook.</p>
        <div className="auth-hero-foot">Private for your flat. Only flatmates with the invite code can join.</div>
      </section>
      <section className="auth-panel">
        <h2>Set a new password</h2>
        <p className="sub">Hello, {view.me.name}. Your one-time code worked. Now make a new password only you know.</p>
        <div>
          <label>New password</label>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)}
            placeholder="Make a password only you know" autoComplete="new-password" />
          <label>Write the new password again</label>
          <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)}
            placeholder="Same password again" autoComplete="new-password" />
          <div style={{ height: 8 }} />
          <button className="btn" style={{ width: "100%" }} disabled={busy}
            onClick={() => act("setNewPassword", { password, confirm })}>Save new password</button>
          <button className="btn logout-btn" style={{ width: "100%", marginTop: 10 }} disabled={busy}
            onClick={confirmLogout}><Icon name="logout" size={17} />Log out</button>
        </div>
        <div className="auth-foot">Flat Manager <span aria-hidden="true">·</span> Flat money, clear and fair for everyone</div>
      </section>
    </div></div>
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
          <Icon name={box.icon ?? (box.danger ? "trash" : "shield")} size={26} />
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
  const [mode, setMode] = useState<"choice" | "createFlat" | "code" | "names" | "manager" | "forgot" | "restore">("choice");
  const [options, setOptions] = useState<any[] | null>(null);
  const [picked, setPicked] = useState<string>(""); const [newName, setNewName] = useState("");
  const [code, setCode] = useState("");
  const [flatName, setFlatName] = useState(""); const [joinFlatName, setJoinFlatName] = useState("");
  const checkCode = async () => {
    const data = await act("checkInviteCode", { code });
    if (data) { setOptions(data.joinOptions ?? []); setJoinFlatName(data.flatName ?? ""); setMode("names"); }
  };
  const [restoreText, setRestoreText] = useState("");
  const [restorePreview, setRestorePreview] = useState<any>(null);
  const restoreFileRef = useRef<HTMLInputElement>(null);
  const pickRestoreFile = async (file: File) => {
    if (file.size > 2_000_000) return;
    const text = await file.text().catch(() => "");
    if (!text) return;
    const data = await act("checkBackupFile", { backup: text });
    if (data?.backupPreview) { setRestoreText(text); setRestorePreview(data.backupPreview); }
  };
  const backToChoice = () => {
    setMode("choice"); setOptions(null); setPicked("");
    setRestoreText(""); setRestorePreview(null);
  };
  const tall = tab === "create" && (mode === "names" || mode === "createFlat" || (mode === "restore" && !!restorePreview));
  return (
    <div className={"auth-wrap" + (tall ? " auth-tall" : "")}><div className="auth-split">
      <section className="auth-hero">
        <div className="brand">
          <BrandMark />
          <div>
            <div className="brand-name">Flat Manager</div>
            <div className="brand-sub">Flat money, made easy</div>
          </div>
        </div>
        <h1>Flat money, <em>clear and fair</em> for everyone.</h1>
        <p className="lede">Add what you bought. The price is split equally. See who will pay whom — no confusion, no notebook.</p>
        <div className="auth-hero-foot">Private for your flat. Only flatmates with the invite code can join.</div>
      </section>
      <section className="auth-panel">
      <h2>{tab === "login" && mode === "forgot" ? "Forgot password?"
        : tab === "login" ? "Welcome back"
        : mode === "createFlat" ? "Create a new flat"
        : mode === "restore" ? "Restore from backup"
        : mode === "names" && joinFlatName ? `Join ${joinFlatName}`
        : "Create your account"}</h2>
      <p className="sub">{tab === "login" && mode === "forgot"
        ? "No problem. Your flat manager can help you."
        : tab === "login"
        ? "Log in with your email and password."
        : mode === "choice"
          ? "Start your own flat, join with an invite code, or restore a backup."
          : mode === "createFlat"
            ? "You will be the main manager. Then invite your flatmates with a code."
            : mode === "restore"
              ? "Your backup becomes a new flat. You will be the main manager."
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
        {tab === "create" && mode === "choice" && (
          <>
            <button type="button" className="flat-choice" disabled={busy} onClick={() => setMode("createFlat")}>
              <span className="flat-choice-ico"><Icon name="plus" size={22} /></span>
              <span className="flat-choice-text">
                <b>Create a new flat</b>
                <span>For you and your flatmates. You are the main manager.</span>
              </span>
              <Icon name="chevR" size={19} />
            </button>
            <button type="button" className="flat-choice primary" disabled={busy} onClick={() => setMode("code")}>
              <span className="flat-choice-ico"><Icon name="users" size={22} /></span>
              <span className="flat-choice-text">
                <b>Join a flat with invite code <span className="flat-choice-badge">Most used</span></b>
                <span>Your flat is already here. Ask manager for the code.</span>
              </span>
              <Icon name="chevR" size={19} />
            </button>
            <button type="button" className="flat-choice" disabled={busy} onClick={() => setMode("restore")}>
              <span className="flat-choice-ico"><Icon name="upload" size={22} /></span>
              <span className="flat-choice-text">
                <b>Restore from backup</b>
                <span>Start a new flat from your backup file.</span>
              </span>
              <Icon name="chevR" size={19} />
            </button>
            {view.adminNeedsSetup && (
              <button className="btn ghost" style={{ width: "100%", marginTop: 10 }} disabled={busy}
                onClick={() => setMode("manager")}>I am the main manager</button>
            )}
          </>
        )}
        {tab === "create" && mode === "createFlat" && (
          <>
            <label>Flat name</label>
            <input value={flatName} onChange={(e) => setFlatName(e.target.value)}
              placeholder="Example: Dhaka Flat, Sunrise Mess" />
            <label>Your name</label>
            <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Write your name" />
          </>
        )}
        {tab === "create" && mode === "restore" && (
          <>
            <input ref={restoreFileRef} type="file" accept=".json,application/json"
              aria-label="Choose backup file" style={{ display: "none" }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) pickRestoreFile(f);
              }} />
            {!restorePreview ? (
              <>
                <div className="forgot-box">
                  <span className="backup-ico"><Icon name="upload" size={24} /></span>
                  <p>Choose the backup file you downloaded from Flat Manager.</p>
                  <p>It becomes a new flat. No other flat will change.</p>
                </div>
                <button className="btn" style={{ width: "100%" }} disabled={busy}
                  onClick={() => restoreFileRef.current?.click()}>Choose backup file</button>
                <button className="btn ghost" style={{ width: "100%", marginTop: 10 }} disabled={busy}
                  onClick={backToChoice}>Back</button>
              </>
            ) : (
              <>
                <div className="restore-preview">
                  <b>{restorePreview.flatName}</b>
                  <span>Backup from {fmtDate(restorePreview.exportedAt)} · {restorePreview.purchases} purchases · {restorePreview.payments} payments</span>
                  <span>Members: {restorePreview.memberNames.join(", ") || "none"}</span>
                </div>
                <label>Your name</label>
                <input value={newName} onChange={(e) => setNewName(e.target.value)}
                  placeholder="Write your name" />
              </>
            )}
          </>
        )}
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
            <button className="btn ghost" style={{ width: "100%", marginTop: 10 }} disabled={busy}
              onClick={backToChoice}>Back</button>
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
        {tab === "login" && mode === "forgot" && (
          <>
            <div className="forgot-box">
              <span className="backup-ico"><Icon name="shield" size={24} /></span>
              <p>Ask your flat manager. The manager can give you a one-time code from Members.</p>
              <p>Then log in with your email and that code, and set a new password.</p>
            </div>
            <button className="btn" style={{ width: "100%" }} disabled={busy}
              onClick={() => setMode("choice")}>Back to log in</button>
          </>
        )}
        {((tab === "login" && mode !== "forgot") || (tab === "create" && mode !== "code" && mode !== "choice" && !(mode === "restore" && !restorePreview))) && (
          <>
            <label>{tab === "create" && mode === "manager" ? "Your email (main manager email)" : "Your email"}</label>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Example: you@example.com" autoComplete="email" />
            <label>{tab === "login" ? "Your password" : "Create a password"}</label>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)}
              placeholder={tab === "login" ? "Write your password or one-time code" : "Make a password only you know"}
              autoComplete={tab === "login" ? "current-password" : "new-password"}
              onKeyDown={(e) => { if (e.key === "Enter" && tab === "login") act("login", { email, password }); }} />
            <div style={{ height: 8 }} />
            {tab === "login" ? (
              <>
              <button className="btn" style={{ width: "100%" }} disabled={busy}
                onClick={() => act("login", { email, password })}>Log in</button>
              <button type="button" className="forgot-link" disabled={busy}
                onClick={() => setMode("forgot")}>Forgot password?</button>
              </>
            ) : mode === "createFlat" ? (
              <button className="btn" style={{ width: "100%" }} disabled={busy}
                onClick={() => act("createFlat", { flatName, name: newName, email, password })}>Create my flat</button>
            ) : mode === "restore" ? (
              <button className="btn" style={{ width: "100%" }} disabled={busy}
                onClick={() => act("restoreAsNewFlat",
                  { backup: restoreText, name: newName, email, password })}>
                Create my flat from backup</button>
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
                onClick={backToChoice}>
                Back
              </button>
            )}
          </>
        )}
      </div>
      <div className="auth-foot">Flat Manager <span aria-hidden="true">·</span> Flat money, clear and fair for everyone</div>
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
      <PageHead eyebrow={view.flatName ?? "Home"} title={<>Hello, {view.me.name}</>} sub="Here is your flat money today." />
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

/* Split between: All flatmates (normal, no extra taps) or Choose people. */
function SplitChooser({ members, mode, setMode, selected, setSelected, payerId }: any) {
  const toggle = (id: string) => {
    if (selected.includes(id)) {
      if (selected.length === 1) return; // at least one person
      setSelected(selected.filter((x: string) => x !== id));
    } else setSelected([...selected, id]);
  };
  return (
    <>
      <label>Split between</label>
      <div className="date-quick split-mode" role="group" aria-label="Split between">
        <button type="button" className={mode === "all" ? "on" : ""} onClick={() => setMode("all")}>
          All flatmates
        </button>
        <button type="button" className={mode === "choose" ? "on" : ""}
          onClick={() => {
            setMode("choose");
            if (!selected.includes(payerId)) setSelected([payerId, ...selected]);
          }}>
          Choose people
        </button>
      </div>
      {mode === "choose" && (
        <>
          <div className="people-chips" role="group" aria-label="Choose people for the split">
            {members.map((m: any) => {
              const on = selected.includes(m.id);
              return (
                <button type="button" key={m.id} aria-pressed={on}
                  className={"person-chip" + (on ? " on" : "")} onClick={() => toggle(m.id)}>
                  <Avatar name={m.name} small />
                  <span>{m.name}</span>
                  {on && <span className="person-check"><Icon name="check" size={15} /></span>}
                </button>
              );
            })}
          </div>
          <p className="split-hint">
            {selected.length === 1
              ? "Only one person pays for this. Tap a name to add more people."
              : "Tap a name to add or remove that person."}
          </p>
        </>
      )}
    </>
  );
}

function AddPurchase({ view, act, busy, done }: any) {
  const [product, setProduct] = useState(""); const [price, setPrice] = useState("");
  const [date, setDate] = useState(todayStr()); const [payerId, setPayerId] = useState(view.me.id);
  const [splitMode, setSplitMode] = useState("all");
  const [selected, setSelected] = useState<string[]>([view.me.id]);
  const [saved, setSaved] = useState(false);
  const active = view.members.filter((m: any) => m.active);
  const splitCount = splitMode === "all" ? active.length : Math.max(1, selected.length);
  const priceNum = Number(price);
  const each = price && priceNum > 0 ? money(Math.round((priceNum * 100) / splitCount)) : null;
  const today = todayStr();
  const yesterday = new Date(Date.now() - 24 * 3600 * 1000).toLocaleDateString("en-CA");
  // Smart suggestions from this flat's own purchases: most bought first,
  // common items fill the empty places in a new flat.
  const allSuggestions = useMemo(
    () => smartItemSuggestions(view.expenses ?? [], 10000), [view.expenses]);
  const suggestions = allSuggestions.slice(0, 8);
  const hasHistory = suggestions.some((s) => s.count > 0);
  const known = suggestionFor(allSuggestions, product);
  const lastPrice = known?.lastPriceCents ?? null;
  const pick = (s: any) => {
    setProduct(s.name);
    // Last price is filled in ready to change, never forced.
    if (s.lastPriceCents !== null) setPrice(String(s.lastPriceCents / 100));
  };
  const ready = product.trim().length > 0 && priceNum > 0;
  const save = async () => {
    if (saved) return;
    const args: any = { product, price, date, payerId };
    if (splitMode === "choose") args.participantIds = selected;
    if (await act("addExpense", args)) {
      setSaved(true);
      setTimeout(done, 750);
    }
  };
  return (
    <>
      <PageHead eyebrow="Add purchase" title="Add what you bought"
        sub={<>Tap a suggestion or write your own. The price is split equally, or choose some people.</>} />
      <div className="add-layout">
        <div className="card add-card">
          <section className="add-section">
            <div className="add-section-head">
              <span className="add-step" aria-hidden="true">1</span>
              <div>
                <label htmlFor="add-product">What did you buy?</label>
                <p>{hasHistory ? "Most bought in your flat — tap one, or write your own." : "Tap a common item, or write your own."}</p>
              </div>
            </div>
            <input id="add-product" value={product} autoComplete="off"
              onChange={(e) => setProduct(e.target.value)} placeholder="Example: Rice, Chicken, Oil" />
            <div className="chip-row" aria-label={hasHistory ? "Most bought in your flat" : "Common items"}>
              {suggestions.map((s) => (
                <button type="button" key={s.name}
                  className={"item-chip" + (product.trim().toLowerCase() === s.name.toLowerCase() ? " on" : "")}
                  aria-pressed={product.trim().toLowerCase() === s.name.toLowerCase()}
                  title={s.count > 0 ? `Bought ${s.count} ${s.count === 1 ? "time" : "times"} · last time ${money(s.lastPriceCents ?? 0)}` : s.name}
                  onClick={() => pick(s)}>
                  <span>{s.name}</span>
                  {s.lastPriceCents !== null && <span className="item-chip-price">{money(s.lastPriceCents)}</span>}
                </button>
              ))}
            </div>
          </section>

          <section className="add-section">
            <div className="add-section-head">
              <span className="add-step" aria-hidden="true">2</span>
              <div>
                <label htmlFor="add-price">Price</label>
                <p>{lastPrice !== null
                  ? <>Last time <b>{money(lastPrice)}</b> — change it if today is different.</>
                  : "How much did it cost in total?"}</p>
              </div>
            </div>
            <div className="price-wrap">
              <span className="price-prefix" aria-hidden="true">৳</span>
              <input id="add-price" type="number" inputMode="decimal" min="0" value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder={lastPrice !== null ? `Last time ${money(lastPrice)}` : "Example: 600"} />
            </div>
            {each ? (
              <div className="split-preview" role="status">
                <span className="split-preview-ico"><Icon name="split" size={17} /></span>
                <span>Each person pays <b>{each}</b> · split between {splitCount} {splitCount === 1 ? "person" : "people"}</span>
              </div>
            ) : (
              <p className="add-hint">Write the price and you will see each person&apos;s share here.</p>
            )}
          </section>

          <section className="add-section">
            <div className="add-section-head">
              <span className="add-step" aria-hidden="true">3</span>
              <div>
                <label htmlFor={view.me.isAdmin ? "add-payer" : undefined}>Who paid?</label>
                <p>{view.me.isAdmin ? "Choose who gave the money." : "This purchase is saved in your name."}</p>
              </div>
            </div>
            {view.me.isAdmin ? (
              <select id="add-payer" value={payerId} onChange={(e) => {
                setPayerId(e.target.value);
                if (splitMode === "choose" && !selected.includes(e.target.value))
                  setSelected([e.target.value, ...selected]);
              }}>
                {active.map((m: any) => <option key={m.id} value={m.id}>{m.name}{m.id === view.me.id ? " (you)" : ""}</option>)}
              </select>
            ) : (
              <div className="paid-by-box">
                <Avatar name={view.me.name} small />
                <span>Paid by you <b>({view.me.name})</b></span>
              </div>
            )}
            <SplitChooser members={active} mode={splitMode} setMode={setSplitMode}
              selected={selected} setSelected={setSelected} payerId={payerId} />
          </section>

          <section className="add-section add-section-last">
            <div className="add-section-head">
              <span className="add-step" aria-hidden="true">4</span>
              <div>
                <label htmlFor="add-date">Date</label>
                <p>Today is already chosen. Change it only if you bought it earlier.</p>
              </div>
            </div>
            <div className="date-quick" role="group" aria-label="Quick date">
              <button type="button" className={date === today ? "on" : ""} onClick={() => setDate(today)}>Today</button>
              <button type="button" className={date === yesterday ? "on" : ""} onClick={() => setDate(yesterday)}>Yesterday</button>
            </div>
            <input id="add-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </section>
        </div>

        <div className={"add-save-bar" + (saved ? " saved" : "")} role="status">
          <div className="add-save-text">
            {saved ? (
              <><b>Saved.</b><span>{product.trim()} {priceNum > 0 ? money(Math.round(priceNum * 100)) : ""} added for everyone.</span></>
            ) : ready ? (
              <><b>{product.trim()} · {money(Math.round(priceNum * 100))}</b>
              <span>Each pays {each} · {splitCount} {splitCount === 1 ? "person" : "people"}</span></>
            ) : (
              <><b>Almost ready</b><span>Write what you bought and the price.</span></>
            )}
          </div>
          <button className="btn add-save-btn" disabled={busy || saved} onClick={save}>
            {saved ? <><Icon name="check" size={19} />Saved</>
              : busy ? "Saving…"
              : <><Icon name="plus" size={19} />Save purchase</>}
          </button>
        </div>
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
              <div className="muted">Paid by {name(e.payerId)} · {fmtDate(e.date)} · Each person pays {money(e.shares[0]?.shareCents ?? 0)}
                {e.participants && e.participants.length < view.members.filter((m: any) => m.active).length &&
                  <> · Split between {e.participants.map((id: string) => name(id)).join(", ")}</>}
              </div>
            </div>
            <span className="spacer" />
            {canTouch(e) && editId !== e.id && (
              <>
                <button className="btn ghost small" onClick={() => {
                  const ids = e.participants ?? e.shares.map((s: any) => s.memberId);
                  const activeIds = view.members.filter((m: any) => m.active).map((m: any) => m.id);
                  setEditId(e.id);
                  setForm({
                    product: e.product, price: e.priceCents / 100, date: e.date, payerId: e.payerId,
                    splitMode: ids.length < activeIds.length ? "choose" : "all",
                    selected: ids.filter((id: string) => activeIds.includes(id)),
                  });
                }}>Change</button>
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
                <SplitChooser members={view.members.filter((m: any) => m.active)}
                  mode={form.splitMode ?? "all"}
                  setMode={(mode: string) => setForm({ ...form, splitMode: mode })}
                  selected={form.selected ?? []}
                  setSelected={(selected: string[]) => setForm({ ...form, selected })}
                  payerId={form.payerId} />
                {Number(form.price) > 0 && (
                  <div className="split-preview">
                    <span className="split-preview-ico"><Icon name="split" size={17} /></span>
                    <span>Each person pays <b>{money(Math.round((Number(form.price) * 100) /
                      (form.splitMode === "choose" ? Math.max(1, (form.selected ?? []).length)
                        : view.members.filter((m: any) => m.active).length)))}</b> · split between {
                      form.splitMode === "choose" ? Math.max(1, (form.selected ?? []).length)
                        : view.members.filter((m: any) => m.active).length} people</span>
                  </div>
                )}
                <div className="row" style={{ marginTop: 16 }}>
                  <button className="btn small" disabled={busy}
                    onClick={async () => {
                      const { splitMode, selected, ...rest } = form;
                      const args: any = { id: e.id, ...rest };
                      args.participantIds = splitMode === "choose" ? selected
                        : view.members.filter((m: any) => m.active).map((m: any) => m.id);
                      if (await act("editExpense", args)) setEditId(null);
                    }}>Save</button>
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
  const monthExpenses = useMemo(() => view.expenses.filter((e: any) => {
    const d = new Date(e.date + "T12:00:00");
    return d.getFullYear() === ym.y && d.getMonth() === ym.m;
  }), [view.expenses, ym]);
  const byDay = useMemo(() => {
    const map: Record<number, { total: number; items: any[] }> = {};
    for (const e of monthExpenses) {
      const day = new Date(e.date + "T12:00:00").getDate();
      map[day] = map[day] ?? { total: 0, items: [] };
      map[day].total += e.priceCents; map[day].items.push(e);
    }
    return map;
  }, [monthExpenses]);
  const monthTotal = monthExpenses.reduce((s: number, e: any) => s + e.priceCents, 0);
  const activeMembers = view.members.filter((m: any) => m.active);
  const eachShare = activeMembers.length ? Math.round(monthTotal / activeMembers.length) : 0;
  const paidBy = activeMembers.map((m: any) => ({
    member: m,
    paid: monthExpenses.filter((e: any) => e.payerId === m.id)
      .reduce((s: number, e: any) => s + e.priceCents, 0),
  })).sort((x: any, y: any) => y.paid - x.paid);
  const maxPaid = Math.max(1, ...paidBy.map((x: any) => x.paid));
  const topItems = useMemo(() => {
    const map = new Map<string, { label: string; count: number; total: number }>();
    for (const e of monthExpenses) {
      const key = String(e.product).trim().toLowerCase();
      const cur = map.get(key) ?? { label: e.product, count: 0, total: 0 };
      cur.count += 1; cur.total += e.priceCents; map.set(key, cur);
    }
    return [...map.values()].sort((x, y) => y.total - x.total).slice(0, 5);
  }, [monthExpenses]);
  const move = (dir: number) => {
    const d = new Date(ym.y, ym.m + dir, 1);
    setYm({ y: d.getFullYear(), m: d.getMonth() }); setPickedDay(null);
  };
  const picked = pickedDay ? byDay[pickedDay] : null;
  const isThisMonth = ym.y === now.getFullYear() && ym.m === now.getMonth();
  const monthLabel = first.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  return (
    <>
      <PageHead eyebrow="Monthly" title="Monthly"
        sub="No monthly reset. Totals keep going. Tap a day to see that day's purchases." />
      <div className="month-summary">
        <div className="month-nav">
          <button className="icon-btn" aria-label="Month before" onClick={() => move(-1)}>
            <Icon name="chevL" size={19} />
          </button>
          <h2>{monthLabel}</h2>
          <button className="icon-btn" aria-label="Next month" onClick={() => move(1)}>
            <Icon name="chevR" size={19} />
          </button>
          {!isThisMonth && (
            <button className="btn ghost small month-today-btn"
              onClick={() => { setYm({ y: now.getFullYear(), m: now.getMonth() }); setPickedDay(now.getDate()); }}>
              This month
            </button>
          )}
        </div>
        <div className="month-stats">
          <div className="month-stat hero">
            <span>Spent this month</span><b>{money(monthTotal)}</b>
          </div>
          <div className="month-stat">
            <span>Each person share</span><b>{money(eachShare)}</b>
          </div>
          <div className="month-stat">
            <span>Purchases</span><b>{monthExpenses.length}</b>
          </div>
        </div>
        <p className="month-alltime">Total spent all time: <b>{money(view.totalSpentCents)}</b></p>
      </div>
      <div className="month-layout">
        <div className="month-col">
          <div className="card month-card">
            <div className="cal">
              {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div className="cal-head" key={d}>{d}</div>)}
              {Array.from({ length: startBlank }).map((_, i) => <div className="cal-day empty" key={"b" + i} />)}
              {Array.from({ length: daysInMonth }).map((_, i) => {
                const day = i + 1;
                const info = byDay[day];
                return (
                  <button key={day} onClick={() => setPickedDay(day)}
                    aria-label={`${day} ${monthLabel}${info ? `, spent ${money(info.total)}` : ""}`}
                    className={"cal-day" + (isThisMonth && day === now.getDate() ? " today" : "") + (pickedDay === day ? " picked" : "")}>
                    <span className="cal-num">{day}</span>
                    {info && <><span className="cal-total">{info.total >= 100000
                      ? `৳${(info.total / 100000).toFixed(1).replace(/\.0$/, "")}k`
                      : money(info.total)}</span><span className="cal-dot" /></>}
                  </button>
                );
              })}
            </div>
          </div>
          {pickedDay && (
            <div className="card month-card">
              <div className="month-day-head">
                <h2>{pickedDay} {monthLabel}</h2>
                {picked && <b>{money(picked.total)}</b>}
              </div>
              {!picked && <p className="month-empty">Nothing bought this day.</p>}
              {picked?.items.map((e: any) => (
                <div className="month-item-row" key={e.id}>
                  <Avatar name={name(e.payerId)} />
                  <div className="month-item-id">
                    <b>{e.product}</b>
                    <span>Paid by {name(e.payerId)}</span>
                  </div>
                  <b className="month-item-amount">{money(e.priceCents)}</b>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="month-col">
          <div className="card month-card">
            <div className="card-head"><div><h2>This month, person by person</h2>
            <p className="sub">How much each flatmate paid this month.</p></div></div>
            {paidBy.map(({ member: m, paid }: any) => (
              <div className="month-person" key={m.id}>
                <Avatar name={m.name} />
                <div className="month-person-id">
                  <div className="month-person-top">
                    <b>{m.name}</b>
                    <span className="month-person-money">
                      <span>Paid this month</span> <b>{money(paid)}</b>
                    </span>
                  </div>
                  <div className="month-bar" role="img"
                    aria-label={`${m.name} paid ${monthTotal ? Math.round(paid / monthTotal * 100) : 0}% of this month`}>
                    <span style={{ width: `${Math.round(paid / maxPaid * 100)}%` }} />
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="card month-card">
            <div className="card-head"><div><h2>Top items this month</h2>
            <p className="sub">Where the money went most.</p></div></div>
            {topItems.length === 0 && <p className="month-empty">No purchase this month yet.</p>}
            {topItems.map((item, i) => (
              <div className="month-top-row" key={item.label + i}>
                <span className="month-rank">{i + 1}</span>
                <div className="month-item-id">
                  <b>{item.label}</b>
                  <span>{item.count} time{item.count > 1 ? "s" : ""}</span>
                </div>
                <b className="month-item-amount">{money(item.total)}</b>
              </div>
            ))}
          </div>
        </div>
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

function Members({ view, act, busy, show, askConfirm, setResetCodeFor, confirmLogout }: any) {
  const [downloading, setDownloading] = useState(false);
  const [flatNameInput, setFlatNameInput] = useState(view.flatName ?? "");
  const [showChangePw, setShowChangePw] = useState(false);
  const [curPw, setCurPw] = useState(""); const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const copyCode = async () => {
    try { await navigator.clipboard.writeText(view.inviteCode); show("Invite code copied."); }
    catch { show("Long-press the code to copy it.", true); }
  };
  const backupFileRef = useRef<HTMLInputElement>(null);
  const downloadBackup = async (kind: "json" | "excel") => {
    setDownloading(true);
    try {
      const r = await fetch(kind === "excel" ? "/api/backup?format=excel" : "/api/backup",
        { cache: "no-store" });
      if (!r.ok) {
        const data = await r.json().catch(() => null);
        show(data?.message ?? "Backup could not be downloaded. Please try again.", true);
        return;
      }
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `flat-manager-backup-${todayStr()}.${kind === "excel" ? "csv" : "json"}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      show(kind === "excel" ? "Excel file downloaded." : "Backup downloaded. Keep it safe.");
    } catch {
      show("No internet connection. Please try again.", true);
    } finally { setDownloading(false); }
  };
  const restoreFromFile = async (file: File) => {
    if (file.size > 2_000_000) {
      show("This backup file is too big. Please choose a correct Flat Manager backup file.", true);
      return;
    }
    let text = "";
    try { text = await file.text(); }
    catch { show("This file could not be read. Please choose the backup file again.", true); return; }
    // The server checks the file first; nothing changes yet.
    const checked = await act("checkBackup", { backup: text });
    if (!checked?.backupPreview) return;
    const pv = checked.backupPreview;
    const pw = await askConfirm({
      title: "Restore this backup?",
      message: `Backup of ${pv.flatName}, downloaded on ${fmtDate(pv.exportedAt)}. `
        + `It has ${pv.purchases} purchases and ${pv.payments} payments. `
        + "This will replace the purchases, payments and history in this flat. "
        + "Members and accounts will stay.",
      actionLabel: "Restore backup", danger: true,
      passwordPrompt: "Write your password to restore the backup",
    });
    if (pw) act("restoreBackup", { backup: text, password: pw });
  };
  return (
    <>
      <PageHead eyebrow="Members" title={view.flatName ?? "Members"}
        sub="Managers manage the flat. The main manager can never be removed." />
      {view.me.isAdmin && view.inviteCode && (
        <div className="invite-card">
          <div className="invite-text">
            <h2>Flat invite code</h2>
            <p>One code works for one flatmate only. After they join, a new code comes automatically.</p>
          </div>
          <div className="invite-code">{view.inviteCode}</div>
          <div className="invite-actions">
            <button className="btn gold" onClick={copyCode}>Copy code</button>
            <button className="btn invite-ghost" disabled={busy}
              onClick={async () => { if (await askConfirm({ title: "Make a new invite code?", message: "The old code will not work. Give the new code to new flatmates.", actionLabel: "Make new code" })) act("newInviteCode"); }}>
              Make new code
            </button>
          </div>
          {view.me.isMainAdmin && (
            <div className="rename-row">
              <label htmlFor="flat-name-input">Flat name</label>
              <input id="flat-name-input" value={flatNameInput} onChange={(e) => setFlatNameInput(e.target.value)}
                placeholder="Write the flat name" />
              <button className="btn invite-ghost" disabled={busy || !flatNameInput.trim() || flatNameInput.trim() === view.flatName}
                onClick={() => act("renameFlat", { name: flatNameInput })}>Save name</button>
            </div>
          )}
        </div>
      )}
      <div className="card-head members-head"><div>
        <h2>Flatmates</h2>
        <p className="sub">{view.me.isAdmin
          ? "Tap the dots button to manage a flatmate."
          : "Normal members manage only their own entries."}</p>
      </div></div>
      <div className="member-list">
        {view.members.filter((m: any) => m.active).map((m: any) => (
          <div className="member-item" key={m.id}>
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
            <div className={"member-money " + (m.balanceCents < 0 ? "due" : m.balanceCents > 0 ? "back" : "clear")}>
              <span>{m.balanceCents < 0 ? "Has due" : m.balanceCents > 0 ? "Will get back" : "All clear"}</span>
              <b>{m.balanceCents === 0 ? "✓" : money(Math.abs(m.balanceCents))}</b>
            </div>
            {view.me.isAdmin && !m.isMainAdmin && m.id !== view.me.id && (
              <div className="member-menu-wrap">
                <button type="button" className="member-menu-btn" disabled={busy}
                  aria-label={`Manage ${m.name}`} aria-haspopup="menu" aria-expanded={openMenu === m.id}
                  onClick={() => setOpenMenu(openMenu === m.id ? null : m.id)}>
                  <Icon name="dots" size={20} />
                </button>
                {openMenu === m.id && (
                  <>
                    <button type="button" className="menu-catcher" aria-label="Close menu"
                      onClick={() => setOpenMenu(null)} />
                    <div className="member-menu" role="menu">
                      {!m.isAdmin ? (
                        <button type="button" role="menuitem" disabled={busy}
                          onClick={async () => { setOpenMenu(null); const pw = await askConfirm({
                            title: `Make ${m.name} a manager?`,
                            message: `${m.name} will become a manager. He can do everything a manager can do: manage members, see the invite code, fix any entry, and make or remove other managers.`,
                            actionLabel: "Make manager",
                            passwordPrompt: `Write your password to make ${m.name} a manager`,
                          }); if (pw) act("setAdminRole", { id: m.id, makeAdmin: true, password: pw }); }}>
                          <Icon name="shield" size={17} />Make manager
                        </button>
                      ) : (
                        <button type="button" role="menuitem" disabled={busy}
                          onClick={async () => { setOpenMenu(null); if (await askConfirm({
                            title: `Remove ${m.name}'s manager role?`,
                            message: `${m.name} will become a normal member. He can still use the app and manage his own entries.`,
                            actionLabel: "Remove manager", danger: true,
                          })) act("setAdminRole", { id: m.id, makeAdmin: false }); }}>
                          <Icon name="shield" size={17} />Remove manager
                        </button>
                      )}
                      {m.hasAccount && (
                        <button type="button" role="menuitem" disabled={busy}
                          onClick={async () => { setOpenMenu(null);
                            if (await askConfirm({
                              title: `Reset ${m.name}'s password?`,
                              message: `${m.name} will get a one-time code from you. He logs in with his email and the code, then sets a new password. The code works one time only, for 24 hours.`,
                              actionLabel: "Make one-time code",
                            })) {
                              const data = await act("resetPassword", { id: m.id });
                              if (data?.resetCode) setResetCodeFor({ name: m.name, code: data.resetCode });
                            }
                          }}>
                          <Icon name="mail" size={17} />Reset password
                        </button>
                      )}
                      <div className="member-menu-sep" />
                      <button type="button" role="menuitem" className="danger" disabled={busy}
                        onClick={async () => { setOpenMenu(null); if (await askConfirm({
                          title: `Remove ${m.name}?`,
                          message: `All of ${m.name}'s information and calculations will be deleted. His purchases and payments will be removed and everyone's due will be calculated again. This cannot be undone.`,
                          actionLabel: "Remove", danger: true,
                        })) act("removeMember", { id: m.id }); }}>
                        <Icon name="trash" size={17} />Remove flatmate
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
      {view.me.isAdmin && (
        <div className="backup-card">
          <span className="backup-ico"><Icon name="download" size={22} /></span>
          <div className="backup-text">
            <h2>Backup</h2>
            <p>All flat records in one file. Keep it safe, restore it here later.</p>
          </div>
          <div className="backup-actions">
            <button className="btn backup-btn" disabled={busy || downloading}
              onClick={() => downloadBackup("json")}>
              <Icon name="download" size={17} />{downloading ? "Downloading…" : "Download backup"}
            </button>
            <button className="btn ghost small" disabled={busy || downloading}
              onClick={() => downloadBackup("excel")}>
              <Icon name="download" size={15} />Excel file
            </button>
            <button className="btn ghost small" disabled={busy || downloading}
              onClick={() => backupFileRef.current?.click()}>
              <Icon name="upload" size={15} />Restore
            </button>
            <input ref={backupFileRef} type="file" accept=".json,application/json"
              aria-label="Choose backup file" style={{ display: "none" }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) restoreFromFile(f);
              }} />
          </div>
        </div>
      )}
      <div className="account-card">
        <div className="account-main">
          <span className="member-avatar account-avatar"><Avatar name={view.me.name} /></span>
          <div className="account-id">
            <div className="account-eyebrow">Your account</div>
            <div className="member-name">{view.me.name}</div>
            <div className="account-meta">
              {view.me.isMainAdmin ? <span className="pill admin">Main manager</span>
                : view.me.isAdmin ? <span className="pill admin">Manager</span>
                : <span className="pill">Member</span>}
              <span className="account-email"><Icon name="mail" size={15} />{view.me.email}</span>
            </div>
          </div>
          <div className="account-actions">
            {!showChangePw && (
              <button className="btn ghost small" disabled={busy}
                onClick={() => setShowChangePw(true)}>
                <Icon name="shield" size={16} />Change password
              </button>
            )}
            <button className="btn small logout-btn account-logout" disabled={busy} onClick={confirmLogout}>
              <Icon name="logout" size={16} />Log out
            </button>
          </div>
        </div>
        {showChangePw && (
          <div className="change-pw">
            <label>Current password</label>
            <input type="password" value={curPw} onChange={(e) => setCurPw(e.target.value)}
              placeholder="Write your current password" autoComplete="current-password" />
            <label>New password</label>
            <input type="password" value={newPw} onChange={(e) => setNewPw(e.target.value)}
              placeholder="Make a password only you know" autoComplete="new-password" />
            <label>Write the new password again</label>
            <input type="password" value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)}
              placeholder="Same password again" autoComplete="new-password" />
            <div className="row" style={{ marginTop: 16 }}>
              <button className="btn small" disabled={busy}
                onClick={async () => {
                  if (await act("changePassword",
                    { currentPassword: curPw, newPassword: newPw, confirm: confirmPw })) {
                    setShowChangePw(false); setCurPw(""); setNewPw(""); setConfirmPw("");
                  }
                }}>Save new password</button>
              <button className="btn ghost small" disabled={busy}
                onClick={() => setShowChangePw(false)}>Cancel</button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
