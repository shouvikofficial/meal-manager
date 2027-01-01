"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { smartItemSuggestions } from "../lib/suggestions";
import {
  parseVoiceCommand, otherVoiceLang, voiceRecognizerLang,
  shouldRetryVoiceCommand, mergeVoiceCommand,
  type VoiceLang, type VoiceCommand, type VoiceItem,
} from "../lib/voice-parse";
import { parseReceiptText, receiptAttemptScore, receiptItemKnown, cleanOcrRescue } from "../lib/receipt-parse";
import {
  VISION_MAX_PX, VISION_MAX_BYTES, VISION_TARGET_BYTES,
  VISION_QUALITY_LADDER, HEIC_CONVERT_QUALITY,
  exifOrientation, orientedSize, fitSize, keepOriginalPhoto, isHeicPhoto,
  heicCodedSize, heicExifOrientation, heicIrotOrientation,
  heicEffectiveOrientation,
  visionOutcome,
  dedupeGarbledDuplicates, assessPhotoQuality,
  receiptItemsGarbled, closerPhotoWarning,
  type PhotoQuality,
  inkThreshold, writingBand, scanCropBox, scanLevelsLut, unsharpGray,
  combineVisionData, visionRetryNeeded,
} from "../lib/receipt-photo";
import {
  translate, translateServerMessage, localizeDigits, toEnglishDigits,
  type Lang,
} from "../lib/i18n";

/* eslint-disable @typescript-eslint/no-explicit-any */
type View = any;
/* Current language (Bangla is the default for new visitors; a saved
   choice on the device wins). Page owns the state and keeps this in
   step; every component reads strings through t(). In Bangla, every
   number shown uses Bangla digits — money(), num(), fmtDate/Time and
   t() all convert; stored/copied values stay English digits. */
let LANG: Lang = "bn";
const t = (en: string, vars?: Record<string, string | number>) => translate(LANG, en, vars);
/** Any number/count/code/phone shown on screen, in Bangla digits in bn. */
const num = (v: string | number) => localizeDigits(LANG, v);
/* Whole taka everywhere: ৳772.38 shows ৳772, ৳772.50 shows ৳773
   (.50 or above up, below down; Bangla digits in Bangla mode).
   The server also stores whole taka, so the shown due is the exact
   amount to pay and paying it clears the due fully. */
const roundTakaCents = (c: number): number =>
  Math.sign(c) * Math.round(Math.abs(c) / 100) * 100;
const money = (c: number) =>
  "৳" + num((roundTakaCents(c) / 100).toLocaleString("en-US"));
/* What each person pays in a whole-taka split: one amount, or a
   ৳33–৳34 range when the price does not divide evenly (shares
   still add up to the price exactly). */
const eachShareText = (priceTaka: number, count: number): string => {
  const total = Math.round(priceTaka);
  const base = Math.floor(total / Math.max(1, count));
  const rest = total - base * Math.max(1, count);
  return rest > 0 ? `${money(base * 100)}–${money((base + 1) * 100)}` : money(base * 100);
};
const dateLocale = () => (LANG === "bn" ? "bn-BD-u-nu-beng" : "en-GB");
const fmtDate = (iso: string) => num(
  new Date(iso.length === 10 ? iso + "T12:00:00" : iso).toLocaleDateString(dateLocale(), { day: "numeric", month: "short", year: "numeric" }));
const fmtTime = (iso: string) => num(
  new Date(iso).toLocaleString(dateLocale(), { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }));
/* Number fields keep an English-digit value in state (so saving and
   copying are unchanged) but display Bangla digits in Bangla mode.
   Typing English or Bangla digits both work. */
const cleanMoneyInput = (raw: string): string => {
  const s = toEnglishDigits(raw).replace(/[,\\s৳]/g, "").replace(/[^0-9.]/g, "");
  const [whole, ...rest] = s.split(".");
  return rest.length ? whole + "." + rest.join("") : whole;
};
const cleanPhoneInput = (raw: string): string =>
  toEnglishDigits(raw).replace(/[^0-9+\\s-]/g, "");
/* Saved bKash/Nagad in More > Your account shows masked
   (017••••678, Bangla digits in BN); the full number appears
   only inside the password-gated Edit fields. The receiver's
   number in the Due payment flow stays full — it is needed to
   send the money. */
const maskPhone = (raw: string): string => {
  const d = toEnglishDigits(raw).replace(/\D/g, "");
  if (d.length < 7) return num(raw);
  return num(d.slice(0, 3)) + "••••" + num(d.slice(-3));
};
const cleanCodeInput = (raw: string): string => toEnglishDigits(raw);
const todayStr = () => new Date().toLocaleDateString("en-CA");
/* Personal total expense = only my own shares. A purchase split
   between 2 of 3 members adds half to those two, nothing to the
   third. Flat total = full amounts of only the purchases the
   viewer is part of; a split he is not in adds nothing anywhere. */
const shareOf = (e: any, memberId: string): number =>
  e.shares?.find((x: any) => x.memberId === memberId)?.shareCents ?? 0;
const shareTotal = (expenses: any[], memberId: string): number =>
  expenses.reduce((sum: number, e: any) => sum + shareOf(e, memberId), 0);
/* Flat total for this viewer: full price of purchases he is in only. */
const flatTotalFor = (expenses: any[], memberId: string): number =>
  expenses.reduce((sum: number, e: any) =>
    e.shares?.some((x: any) => x.memberId === memberId) ? sum + e.priceCents : sum, 0);

const NAV = [
  { id: "home", label: "Home", icon: "home" },
  { id: "add", label: "Add purchase", icon: "plus" },
  { id: "purchases", label: "Purchases", icon: "receipt" },
  { id: "due", label: "Due money", icon: "swap" },
  { id: "monthly", label: "Monthly", icon: "calendar" },
  { id: "history", label: "History", icon: "history" },
  { id: "members", label: "Members", icon: "users" },
  { id: "more", label: "More", icon: "more" },
] as const;
// Phone bottom bar: five clean tabs only, Add raised in the centre.
// Monthly, History and Members also live on the "More" page,
// together with Your account (numbers, password, log out).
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
  chevD: <path d="m5.5 9.5 6.5 6.5 6.5-6.5" />,
  building: <><path d="M5 21V5.5A1.5 1.5 0 0 1 6.5 4h8A1.5 1.5 0 0 1 16 5.5V21" /><path d="M16 10h2.5A1.5 1.5 0 0 1 20 11.5V21M3 21h18" /><path d="M8.5 8h.01M12 8h.01M8.5 11.5h.01M12 11.5h.01M8.5 15h.01M12 15h.01" /></>,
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
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.8-3.8" /></>,
  edit: <><path d="M16.5 4.5a2.1 2.1 0 0 1 3 3L8 19l-4 1 1-4z" /><path d="m14.5 6.5 3 3" /></>,
  copy: <><rect x="9" y="9" width="11" height="11" rx="2.5" /><path d="M5 15H4.5A1.5 1.5 0 0 1 3 13.5v-9A1.5 1.5 0 0 1 4.5 3h9A1.5 1.5 0 0 1 15 4.5V5" /></>,
  more: <><rect x="4" y="4" width="7" height="7" rx="2" /><rect x="13" y="4" width="7" height="7" rx="2" /><rect x="4" y="13" width="7" height="7" rx="2" /><rect x="13" y="13" width="7" height="7" rx="2" /></>,
  wifiOff: <><path d="m3 3 18 18" /><path d="M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 3.2-2.2M12 20h.01M19 13a10 10 0 0 0-8.5-3.4" /></>,
  share: <><path d="M12 15V4m0 0L8.5 7.5M12 4l3.5 3.5" /><path d="M6 11H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2h-1" /></>,
  link: <><path d="M10 14a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" /><path d="M14 10a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" /></>,
  book: <><path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5z" /><path d="M5 19.5A1.5 1.5 0 0 1 6.5 18H19v3H6.5A1.5 1.5 0 0 1 5 19.5z" /><path d="M9 7.5h6" /></>,
  lock: <><rect x="5" y="10.5" width="14" height="10" rx="2.5" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" /><path d="M12 15v2" /></>,
  eye: <><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="3" /></>,
  play: <path d="M8 5.5v13l11-6.5z" />,
  mic: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" /></>,
  camera: <><path d="M4 8h3l2-2.5h6L17 8h3a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 20 20H4a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 4 8z" /><circle cx="12" cy="13.5" r="3.5" /></>,
  moon: <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z" />,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5 5l1.8 1.8M17.2 17.2 19 19M19 5l-1.8 1.8M6.8 17.2 5 19" /></>,
  eyeOff: <><path d="m4 4 16 16" /><path d="M9.9 6.2A9.6 9.6 0 0 1 12 6c6 0 9.5 6 9.5 6a17.6 17.6 0 0 1-3.2 3.7M6.1 8A16.9 16.9 0 0 0 2.5 12S6 18 12 18c1.2 0 2.3-.2 3.3-.7" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /></>,
  message: <path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.5L3 21l2-5.6A8.5 8.5 0 1 1 21 11.5z" />,
};
function Icon({ name, size = 21 }: { name: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICON_PATHS[name]}</svg>
  );
}
/* Password input with a show / hide eye. Used by Change password and
   Set a new password so both look and behave the same. */
function PasswordField({ label, value, onChange, placeholder, autoComplete, autoFocus, hint, error }: any) {
  const [showPw, setShowPw] = useState(false);
  return (
    <div className="pw-field">
      <label className="pw-label">{label}</label>
      <div className={"pw-input" + (error ? " has-error" : "")}>
        <span className="pw-input-ico" aria-hidden="true"><Icon name="lock" size={17} /></span>
        <input type={showPw ? "text" : "password"} value={value} placeholder={placeholder}
          autoComplete={autoComplete} autoFocus={autoFocus}
          aria-invalid={error ? "true" : undefined}
          onChange={(e) => onChange(e.target.value)} />
        <button type="button" className="pw-eye" tabIndex={-1}
          aria-label={t(showPw ? "Hide password" : "Show password")}
          onClick={() => setShowPw(!showPw)}>
          <Icon name={showPw ? "eyeOff" : "eye"} size={19} />
        </button>
      </div>
      {error
        ? <p className="pw-error" role="alert">{error}</p>
        : hint ? <p className="pw-hint">{hint}</p> : null}
    </div>
  );
}
function BrandMark({ size = 48 }: { size?: number }) {
  return (
    <span className="brand-mark" style={{ width: size, height: size }}>
      <img src="/logo.svg" alt="" aria-hidden="true" width={size} height={size} />
    </span>
  );
}
function PageHead({ title, sub, onBack }: { title: React.ReactNode; sub: React.ReactNode; onBack?: () => void }) {
  return (
    <div className={"page-head" + (onBack ? " with-back" : "")}>
      {onBack && (
        <button type="button" className="info-back" aria-label={t("Back to More")}
          onClick={onBack}><Icon name="chevL" size={20} /></button>
      )}
      <div className="page-head-text">
        <h1>{title}</h1>
        <p className="sub">{sub}</p>
      </div>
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

/* Shown when there is no internet: last saved information, read-only. */
function OfflineBanner() {
  return (
    <div className="offline-banner" role="status">
      <span className="offline-ico"><Icon name="wifiOff" size={18} /></span>
      <span className="offline-text">
        <b>{t("No internet — showing last saved information")}</b>
        <span>{t("You can look at everything. Changes need internet.")}</span>
      </span>
    </div>
  );
}

/* Date shown in the app language's digits (৩০ ডিসে, ২০২৬); tapping
   opens the phone/browser date picker. The native date input's own
   display follows the browser locale, so it stays hidden. */
function DateField({ id, value, onChange }: any) {
  const ref = useRef<HTMLInputElement>(null);
  const open = () => {
    const el = ref.current;
    if (!el) return;
    try { (el as any).showPicker(); }
    catch { el.focus(); el.click(); }
  };
  return (
    <span className="date-field-wrap">
      <button type="button" id={id} className="date-field" onClick={open}
        aria-label={t("Date")}>
        <span>{value ? fmtDate(value) : t("Date")}</span>
        <Icon name="calendar" size={17} />
      </button>
      <input ref={ref} type="date" className="date-field-native" tabIndex={-1}
        aria-hidden="true" lang={LANG === "bn" ? "bn-BD" : "en-GB"}
        value={value} onChange={(e) => onChange(e.target.value)} />
    </span>
  );
}

function LangToggle({ lang, setLang, className }: any) {
  return (
    <div className={"lang-toggle" + (className ? " " + className : "")}
      role="group" aria-label={t("Language")}>
      <button type="button" aria-pressed={lang === "en"}
        className={lang === "en" ? "on" : ""} onClick={() => setLang("en")}>EN</button>
      <button type="button" aria-pressed={lang === "bn"}
        className={lang === "bn" ? "on" : ""} onClick={() => setLang("bn")}>বাংলা</button>
    </div>
  );
}

/* Install prompt: opened in a browser (not installed), a forceful
   full-screen modal shows immediately after the splash — blurred,
   darkened app behind it, unusable until Install or Skip. Chrome:
   the deferred beforeinstallprompt does a real install; if it has
   not fired yet when Install is tapped, easy Chrome-menu steps show
   inside the card. iPhone: Share → Add to Home Screen steps.
   Skip closes it for this view only — it shows again on every
   refresh/open in the browser. Never shown when installed/standalone.
   onResolved fires once the modal is gone (or never shows), so the
   notification prompt can follow without stacking. */
/* Old dismissal keys are deleted on sight: no saved skip may ever
   suppress this modal again. */
const INSTALL_OLD_KEYS = [
  "flat-manager-install-dismissed-at",
  "flat-manager-install-dismissed-at-v2",
  "flat-manager-installed",
];
function InstallPrompt({ onResolved, onShowChange }: {
  onResolved?: () => void; onShowChange?: (showing: boolean) => void;
}) {
  const [deferred, setDeferred] = useState<any>(null);
  const [ios, setIos] = useState(false);
  const [show, setShow] = useState(false);
  const [showSteps, setShowSteps] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const waitingRef = useRef(false);
  const waitTimerRef = useRef<any>(null);
  const resolvedRef = useRef(false);
  const resolve = useCallback(() => {
    if (resolvedRef.current) return;
    resolvedRef.current = true;
    onResolved?.();
  }, [onResolved]);

  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as any).standalone === true;
    try {
      for (const k of INSTALL_OLD_KEYS) localStorage.removeItem(k);
      /* Only a truly installed/standalone launch suppresses the modal.
         A saved "installed" flag from before must not hide it in a
         plain browser tab (the app may have been uninstalled). */
      if (standalone) { resolve(); return; }
      /* No dismissal memory: every refresh/open shows it again. */
    } catch { /* private mode: still offer install */ }
    const ua = navigator.userAgent;
    const isIos = /iphone|ipad|ipod/i.test(ua) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    setIos(isIos);
    setShow(true); // immediately — this mounts only after the splash
    const onBeforeInstall = (e: any) => {
      e.preventDefault(); // we show our own modal instead
      setDeferred(e);
      /* User already tapped Install and is waiting: fire the native
         prompt the moment Chrome gives it (after uninstall Chrome
         often sends this late, or not at all for a while). */
      if (waitingRef.current) firePrompt(e);
    };
    /* If the app is still installed, Chrome will not offer the
       prompt again; getInstalledRelatedApps tells us (needs the
       manifest related_applications entry). Modal still shows. */
    (navigator as any).getInstalledRelatedApps?.()
      .then((apps: any[]) => { if (apps?.length) setShowSteps(true); })
      .catch(() => {});
    const onInstalled = () => {
      setDeferred(null);
      setShow(false);
      resolve();
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* The app behind the modal must not scroll or be used. */
  useEffect(() => { onShowChange?.(show); }, [show, onShowChange]);
  useEffect(() => {
    if (!show) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [show]);

  /* Skip: close for this view only, remember nothing — the next
     refresh/open in the browser shows the modal again. */
  const dismiss = useCallback(() => {
    setShow(false);
    resolve();
  }, [resolve]);
  const firePrompt = async (promptEvent: any) => {
    waitingRef.current = false;
    setWaiting(false);
    if (waitTimerRef.current) clearTimeout(waitTimerRef.current);
    setDeferred(null);
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice?.outcome === "accepted") {
        setShow(false);
        resolve();
      } else dismiss(); // cancelled the native box: ask again next open
    } catch { setShowSteps(true); }
  };
  const install = () => {
    if (deferred) { firePrompt(deferred); return; }
    if (waiting) return;
    /* No prompt event yet: wait up to ~3s for Chrome to send it
       (common right after uninstall/refresh) and auto-fire then.
       Only after that, show the Chrome-menu steps. */
    setShowSteps(false);
    setWaiting(true);
    waitingRef.current = true;
    waitTimerRef.current = setTimeout(() => {
      if (!waitingRef.current) return;
      waitingRef.current = false;
      setWaiting(false);
      setShowSteps(true);
    }, 3000);
  };

  if (!show) return null;
  return (
    <div className="install-backdrop">
      <div className="install-card" role="dialog" aria-modal="true"
        aria-label={t("Install the Flat Manager app")}>
        <button type="button" className="install-close" onClick={dismiss}
          aria-label={t("Close install message")} title={t("Close install message")}>
          <Icon name="x" size={17} />
        </button>
        <div className="install-main">
          <BrandMark size={64} />
          <div className="install-text">
            <b>{t("Install the Flat Manager app")}</b>
            <span>{t("One tap from your Home Screen. Fast, and works without internet too.")}</span>
          </div>
        </div>
        {ios ? (
          <ol className="install-steps">
            <li><span className="install-step-ico"><Icon name="share" size={16} /></span>{t("Tap the Share button below")}</li>
            <li><span className="install-step-num">{num(2)}</span>{t("Tap “Add to Home Screen”")}</li>
            <li><span className="install-step-num">{num(3)}</span>{t("Tap “Add” — done!")}</li>
          </ol>
        ) : showSteps && (
          <ol className="install-steps">
            <li><span className="install-step-num">{num(1)}</span>{t("Tap the ⋮ menu at the top right of Chrome")}</li>
            <li><span className="install-step-num">{num(2)}</span>{t("Tap “Install app” (or “Add to Home screen”)")}</li>
            <li><span className="install-step-num">{num(3)}</span>{t("Tap “Install” — done!")}</li>
          </ol>
        )}
        {waiting && !ios && (
          <div className="install-waiting" role="status" aria-live="polite">
            <span className="install-spinner" aria-hidden="true" />
            <span className="install-waiting-text">
              <b>{t("Please wait…")}</b>
              <small>{t("Chrome is getting the install ready…")}</small>
            </span>
            <span className="install-progress" aria-hidden="true"><i /></span>
          </div>
        )}
        <div className="install-actions">
          {ios
            ? <button type="button" className="btn install-btn" onClick={dismiss} autoFocus>
                <Icon name="check" size={19} />{t("Okay")}
              </button>
            : <button type="button" className={`btn install-btn${waiting ? " is-waiting" : ""}`}
                onClick={install} disabled={waiting} aria-busy={waiting} autoFocus>
                {waiting
                  ? <><span className="btn-spinner" aria-hidden="true" />{t("Please wait…")}</>
                  : <><Icon name="download" size={19} />{t("Install app")}</>}
              </button>}
          <button type="button" className="install-skip" onClick={dismiss}>
            {t("Skip")}
          </button>
        </div>
      </div>
    </div>
  );
}

/* Notification Allow prompt: logged-in, on Home, after the install
   modal is resolved — never stacked with it. Shows on EVERY
   refresh/open while notifications are not on (this device not
   subscribed). Skip closes it for that view only — nothing is
   remembered, so the next refresh shows it again. Never when
   already on/subscribed, blocked, logged out, unsupported, or on
   an iPhone browser that has not installed yet (install first).
   The only notification is the manual due reminder. */
const NOTIF_OLD_KEYS = [
  "flat-manager-notif-dismissed-at",
  "flat-manager-notif-dismissed-at-v2",
];
function NotificationPrompt({ view, act, busy, show, ready, onResolved, onShowChange }: any) {
  const [visible, setVisible] = useState(false);
  const [working, setWorking] = useState(false);
  const checkedRef = useRef(false);
  const resolvedRef = useRef(false);
  const publicKey: string | null = view.pushPublicKey ?? null;
  /* The guided tour waits for this prompt: resolved = it will not
     show (or was skipped/allowed), so the two never stack. */
  const resolve = useCallback(() => {
    if (resolvedRef.current) return;
    resolvedRef.current = true;
    onResolved?.();
  }, [onResolved]);
  useEffect(() => { onShowChange?.(visible); }, [visible, onShowChange]);
  useEffect(() => { if (ready && !publicKey) resolve(); }, [ready, publicKey, resolve]);

  useEffect(() => {
    if (!ready || checkedRef.current || !publicKey) return;
    checkedRef.current = true;
    (async () => {
      try {
        /* Old skip keys must never suppress the prompt again. */
        for (const k of NOTIF_OLD_KEYS) localStorage.removeItem(k);
      } catch { /* private mode: still offer */ }
      const ua = navigator.userAgent;
      const isIos = /iphone|ipad|ipod/i.test(ua) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      const standalone = window.matchMedia("(display-mode: standalone)").matches ||
        (navigator as any).standalone === true;
      if (isIos && !standalone) { resolve(); return; } // install first
      if (!("serviceWorker" in navigator) || !("PushManager" in window) ||
          !("Notification" in window)) { resolve(); return; }
      /* Only blocked suppresses. Permission "granted" but no
         subscription (e.g. allowed earlier, never subscribed, or
         the subscription was cleared) must still see the prompt. */
      if (Notification.permission === "denied") { resolve(); return; }
      try {
        const reg = await Promise.race([
          navigator.serviceWorker.ready,
          new Promise<null>((r) => setTimeout(() => r(null), 3000)),
        ]);
        if (reg && await reg.pushManager.getSubscription()) { resolve(); return; } // already on
      } catch { /* cannot tell: still offer, Allow will surface errors */ }
      setVisible(true);
    })();
  }, [ready, publicKey]);

  /* Skip closes this view only; next refresh/open shows it again
     until notifications are turned on. */
  const skip = useCallback(() => { setVisible(false); resolve(); }, [resolve]);
  const allow = async () => {
    setWorking(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") { skip(); return; }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey as string) as BufferSource,
      });
      if (await act("savePushSubscription", { subscription: sub.toJSON() })) {
        setVisible(false); resolve();
      }
      else skip();
    } catch {
      show(t("Notifications could not be turned on. Please try again."), true);
      skip();
    } finally { setWorking(false); }
  };

  if (!visible) return null;
  return (
    <div className="notif-prompt-card" role="dialog"
      aria-label={t("Turn notifications on")}>
      <button type="button" className="install-close" onClick={skip}
        aria-label={t("Skip")} title={t("Skip")}>
        <Icon name="x" size={17} />
      </button>
      <div className="install-main">
        <span className="notif-prompt-ico"><Icon name="bell" size={28} /></span>
        <div className="install-text">
          <b>{t("Turn notifications on")}</b>
          <span>{t("A flatmate can remind you about due money, or to confirm a payment you got. Only these manual reminders will come.")}</span>
        </div>
      </div>
      <div className="install-actions">
        <button type="button" className="btn install-btn" onClick={allow}
          disabled={working || busy}>
          <Icon name="bell" size={19} />{t("Turn on")}
        </button>
        <button type="button" className="install-skip" onClick={skip}>
          {t("Skip")}
        </button>
      </div>
    </div>
  );
}

/* First-time guided tour: five easy steps with a spotlight cutout
   (the rest of the app dimmed + blurred), a gold ring on the target
   and a small tooltip card. Shows once per device, after the
   install modal and the notification prompt — never stacked with
   them. Replay any time from More → How to use. No library: four
   dim panels around the hole keep it light. */
const TOUR_DONE_KEY = "flat-manager-tour-done-v1";
const TOUR_STEPS = [
  { target: "who-pay", icon: "swap", title: "Who will pay whom",
    text: "Here you see who will pay whom. Tap Pay to pay your due money." },
  { target: "add", icon: "plus", title: "Add a purchase",
    text: "Tap the big Add button, write what you bought and the price. It splits between flatmates by itself." },
  { target: "purchases", icon: "receipt", title: "See all purchases",
    text: "Every purchase is here, day by day. Search, or edit and delete your own entries." },
  { target: "due", icon: "wallet", title: "Due money",
    text: "Pay your due here. It is finished only when the receiver taps “I got the money”." },
  { target: "more", icon: "more", title: "More",
    text: "Your account, bKash / Nagad numbers, notifications and help are in More." },
] as const;

function GuidedTour({ ready, replaySignal }: { ready: boolean; replaySignal: number }) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [rect, setRect] = useState<any>(null);
  const startedRef = useRef(false);
  const replaySeenRef = useRef(0);

  const start = useCallback(() => { setStep(0); setRect(null); setOpen(true); }, []);
  const finish = useCallback(() => {
    try { localStorage.setItem(TOUR_DONE_KEY, "1"); } catch { /* private mode */ }
    setOpen(false);
  }, []);

  /* First login on this device: start once everything else is done. */
  useEffect(() => {
    if (!ready || open || startedRef.current) return;
    let done = false;
    try { done = localStorage.getItem(TOUR_DONE_KEY) === "1"; } catch { /* offer it */ }
    if (done) { startedRef.current = true; return; }
    const id = setTimeout(() => { startedRef.current = true; start(); }, 450);
    return () => clearTimeout(id);
  }, [ready, open, start]);

  /* Replay from How to use (goes Home first, then this fires). */
  useEffect(() => {
    if (replaySignal === 0 || replaySignal === replaySeenRef.current) return;
    replaySeenRef.current = replaySignal;
    const id = setTimeout(start, 450);
    return () => clearTimeout(id);
  }, [replaySignal, start]);

  /* Measure the visible target (phone bottom nav or desktop
     sidebar — whichever is on screen). Scroll it into view first
     when needed, then keep the hole glued on resize/scroll. */
  useEffect(() => {
    if (!open) return;
    let raf = 0;
    let timer: any = null;
    const find = () => {
      const els = document.querySelectorAll(`[data-tour="${TOUR_STEPS[step].target}"]`);
      for (const el of Array.from(els)) {
        const r = (el as HTMLElement).getBoundingClientRect();
        if (r.width > 0 && r.height > 0) return { el: el as HTMLElement, r };
      }
      return null;
    };
    const measure = () => {
      const found = find();
      if (!found) { setRect(null); return; }
      const { r } = found;
      const pad = step === 0 ? 6 : 8;
      setRect({
        top: Math.max(4, r.top - pad), left: Math.max(4, r.left - pad),
        width: Math.min(window.innerWidth - 8, r.width + pad * 2),
        height: r.height + pad * 2,
        vw: window.innerWidth, vh: window.innerHeight,
      });
    };
    const found = find();
    if (found) {
      const { el, r } = found;
      const navH = window.innerWidth <= 767 ? 96 : 0;
      if (r.top < 8 || r.bottom > window.innerHeight - navH) {
        el.scrollIntoView({ block: "center", behavior: "smooth" });
        timer = setTimeout(measure, 420);
      }
    }
    measure();
    const onMove = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(measure); };
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
      cancelAnimationFrame(raf);
      if (timer) clearTimeout(timer);
    };
  }, [open, step]);

  const next = useCallback(() => {
    if (step >= TOUR_STEPS.length - 1) finish();
    else setStep(step + 1);
  }, [step, finish]);
  const back = useCallback(() => setStep(Math.max(0, step - 1)), [step]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish();
      else if (e.key === "ArrowRight") next();
      else if (e.key === "ArrowLeft") back();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, finish, next, back]);

  if (!open || !rect) return null;
  const s = TOUR_STEPS[step];
  const last = step === TOUR_STEPS.length - 1;
  /* Tooltip: below the target when there is room, else above it
     (bottom-nav targets). Kept fully inside the screen. */
  const cardW = Math.min(340, rect.vw - 24);
  const below = rect.top + rect.height + 190 < rect.vh;
  const cardLeft = Math.min(Math.max(12, rect.left + rect.width / 2 - cardW / 2), rect.vw - cardW - 12);
  const arrowLeft = Math.min(Math.max(22, rect.left + rect.width / 2 - cardLeft - 7), cardW - 36);
  const cardStyle: React.CSSProperties = below
    ? { top: rect.top + rect.height + 16, left: cardLeft, width: cardW }
    : { bottom: rect.vh - rect.top + 16, left: cardLeft, width: cardW };
  const dim = "tour-dim";
  return (
    <div className="tour-root" role="dialog" aria-modal="true"
      aria-label={t("Guide tour")}>
      <div className={dim} style={{ top: 0, left: 0, right: 0, height: rect.top }} />
      <div className={dim} style={{ top: rect.top + rect.height, left: 0, right: 0, bottom: 0 }} />
      <div className={dim} style={{ top: rect.top, left: 0, width: rect.left, height: rect.height }} />
      <div className={dim} style={{ top: rect.top, left: rect.left + rect.width, right: 0, height: rect.height }} />
      <div className="tour-ring" aria-hidden="true"
        style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }} />
      <div className={"tour-card" + (below ? " below" : " above")} style={cardStyle} key={step}>
        <span className="tour-arrow" aria-hidden="true" style={{ left: arrowLeft }} />
        <div className="tour-head">
          <span className="tour-ico"><Icon name={s.icon} size={20} /></span>
          <div className="tour-head-text">
            <b>{t(s.title)}</b>
            <span>{t("Step {step} of {total}", { step: step + 1, total: TOUR_STEPS.length })}</span>
          </div>
          <button type="button" className="tour-skip" onClick={finish}>
            {t("Skip tour")}
          </button>
        </div>
        <p className="tour-text">{t(s.text)}</p>
        <div className="tour-foot">
          <span className="tour-dots" aria-hidden="true">
            {TOUR_STEPS.map((_, i) => (
              <i key={i} className={i === step ? "on" : i < step ? "done" : ""} />
            ))}
          </span>
          <span className="tour-btns">
            {step > 0 && (
              <button type="button" className="btn ghost tour-btn" onClick={back}>
                {t("Back")}
              </button>
            )}
            <button type="button" className="btn tour-btn tour-next" onClick={next} autoFocus>
              {last ? t("Got it") : t("Next")}
              {!last && <Icon name="chevR" size={16} />}
            </button>
          </span>
        </div>
      </div>
    </div>
  );
}

export default function Page() {
  const [view, setView] = useState<View>(null);
  const [section, setSection] = useState("home");
  const sectionRef = useRef("home");
  sectionRef.current = section;
  /* Browser/phone back: every section change is a history entry, so
     back from Monthly/History/Members (opened from More) returns to
     More instead of leaving the app. */
  const goSection = useCallback((next: string) => {
    if (next === sectionRef.current) return;
    try {
      window.history.pushState(
        { fmSection: next, fmFrom: sectionRef.current }, "",
        window.location.pathname + window.location.search + window.location.hash);
    } catch { /* history is a bonus, never a blocker */ }
    setSection(next);
  }, []);
  const resetSection = useCallback((next: string) => {
    try {
      window.history.replaceState({ fmSection: next }, "",
        window.location.pathname + window.location.search + window.location.hash);
    } catch { /* ignore */ }
    setSection(next);
  }, []);
  const backToMore = useCallback(() => {
    try {
      if (window.history.state?.fmFrom === "more") { window.history.back(); return; }
    } catch { /* ignore */ }
    goSection("more");
  }, [goSection]);
  useEffect(() => {
    try {
      if (!window.history.state?.fmSection)
        window.history.replaceState({ fmSection: sectionRef.current }, "",
          window.location.pathname + window.location.search + window.location.hash);
    } catch { /* ignore */ }
    const onPop = (e: PopStateEvent) => {
      const next = e.state?.fmSection;
      setSection(typeof next === "string" && next ? next : "home");
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [lang, setLangState] = useState<Lang>("bn");
  LANG = lang;
  const setLang = useCallback((v: Lang) => {
    LANG = v;
    try { localStorage.setItem("flat-manager-lang", v); } catch { /* private mode */ }
    document.documentElement.lang = v === "bn" ? "bn" : "en";
    setLangState(v);
  }, []);
  useEffect(() => {
    try {
      const saved = localStorage.getItem("flat-manager-lang");
      if (saved === "bn" || saved === "en") setLang(saved);
    } catch { /* ignore */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [offline, setOffline] = useState(false);
  /* Manager mode: OFF by default = simple member view for managers
     too, so manager options cannot be tapped by accident. ON shows
     manager powers. Remembered on this device for each flat. */
  const [managerMode, setManagerModeState] = useState(false);
  const managerModeFlat = useRef<string | null>(null);
  useEffect(() => {
    const flatId = view?.flatId ?? null;
    if (!flatId || managerModeFlat.current === flatId) return;
    managerModeFlat.current = flatId;
    try {
      setManagerModeState(
        localStorage.getItem(`flat-manager-manager-mode-${flatId}`) === "1");
    } catch { setManagerModeState(false); }
  }, [view?.flatId]);
  const setManagerMode = useCallback((v: boolean) => {
    setManagerModeState(v);
    const flatId = managerModeFlat.current;
    if (flatId) {
      try {
        localStorage.setItem(`flat-manager-manager-mode-${flatId}`, v ? "1" : "0");
      } catch { /* private mode */ }
    }
  }, []);
  const [payPrefill, setPayPrefill] = useState<any>(null);
  const [splashDone, setSplashDone] = useState(false);
  const [confirmBox, setConfirmBox] = useState<any>(null);
  /* Notification prompt waits until the install modal is resolved. */
  const [installResolved, setInstallResolved] = useState(false);
  const [installShowing, setInstallShowing] = useState(false);
  const onInstallResolved = useCallback(() => setInstallResolved(true), []);
  const onInstallShowChange = useCallback((v: boolean) => setInstallShowing(v), []);
  /* Guided tour runs last: after install modal + notification prompt. */
  const [notifResolved, setNotifResolved] = useState(false);
  const [notifShowing, setNotifShowing] = useState(false);
  const onNotifResolved = useCallback(() => setNotifResolved(true), []);
  const onNotifShowChange = useCallback((v: boolean) => setNotifShowing(v), []);
  const [tourReplay, setTourReplay] = useState(0);
  const replayTour = useCallback(() => {
    goSection("home");
    setTourReplay((n) => n + 1);
  }, []);
  const [flatDialog, setFlatDialog] = useState<null | "switch" | "join" | "create">(null);
  /* Invite link (?invite=CODE): the same one-time code as Members.
     Kept in state (and in the URL until used/closed) so a refresh
     or logging in first still lands in the join flow. Names are
     only ever shown after the server checks the code. */
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const clearInvite = useCallback(() => {
    setInviteCode(null);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete("invite");
      window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    } catch { /* ignore */ }
  }, []);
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
    try {
      const r = await fetch("/api/state", { cache: "no-store" });
      const data = await r.json();
      // The service worker marks answers served from its saved copy.
      setOffline(!navigator.onLine || r.headers.get("x-flat-manager-offline") === "1" || data.offline === true);
      setView(data);
    } catch {
      setOffline(true);
      setView((v: any) => v ?? { me: null, adminNeedsSetup: false, offline: true });
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  /* Offline support: lean service worker (public/sw.js) caches the app
     shell and the last /api/state answer on this device only. */
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const register = () => {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        /* Ask for a fresh worker on every open, so a new deploy's
           shell/prompts are not held back by the old worker. The
           new worker skipWaiting + claims clients (public/sw.js),
           navigations are network-first, and old caches are deleted
           on activate — no stale shell. */
        .then((reg) => reg.update())
        .catch(() => { /* offline support is a bonus, never a blocker */ });
    };
    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
  }, []);
  /* Due-reminder notification tap opens /?section=due. Also handle
     the service worker asking the already-open app to show Due. */
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const invite = (params.get("invite") ?? "").trim();
      if (invite) setInviteCode(invite);
      const wanted = params.get("section");
      if (wanted && NAV.some((n) => n.id === wanted)) {
        params.delete("section");
        const rest = params.toString();
        const url = window.location.pathname + (rest ? "?" + rest : "");
        window.history.replaceState({ fmSection: "home" }, "", url);
        window.history.pushState({ fmSection: wanted, fmFrom: "home" }, "", url);
        setSection(wanted);
      }
    } catch { /* ignore */ }
    if (!("serviceWorker" in navigator)) return;
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === "open-section" &&
          NAV.some((n) => n.id === e.data.section))
        goSection(e.data.section);
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, []);
  useEffect(() => {
    const goOffline = () => setOffline(true);
    const goOnline = async () => {
      setOffline(false);
      await load();
      show(t("Internet is back. Information is fresh now."));
    };
    window.addEventListener("offline", goOffline);
    window.addEventListener("online", goOnline);
    return () => {
      window.removeEventListener("offline", goOffline);
      window.removeEventListener("online", goOnline);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t = setTimeout(() => setSplashDone(true), reduce ? 0 : 600);
    return () => clearTimeout(t);
  }, []);

  const act = useCallback(async (action: string, args: any = {}, opts: any = {}): Promise<any> => {
    if (offline || !navigator.onLine) {
      setOffline(true);
      if (!opts.silent)
        show(t("No internet. Changes need internet — please try again when internet is back."), true);
      return false;
    }
    setBusy(true);
    try {
      const r = await fetch("/api/action", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, args: { ...args, managerMode } }),
      });
      const data = await r.json();
      if (!data.ok) {
        if (!opts.silent) show(translateServerMessage(data.message, LANG), true);
        return opts.returnError ? data : false;
      }
      // After login / account creation always land on Home, whatever
      // section was open before logout.
      if (["login", "createAccount", "createFlat", "restoreAsNewFlat", "logout", "switchFlat", "joinAnotherFlat", "leaveFlat", "deleteFlat"].includes(action)) resetSection("home");
      if (action === "joinAnotherFlat" || action === "createAccount") clearInvite();
      if (action === "logout") {
        // Forget the saved flat information on this device.
        navigator.serviceWorker?.controller?.postMessage({ type: "clear-state" });
      }
      if (data.view) setView(data.view);
      if (!opts.silent) show(translateServerMessage(data.message, LANG));
      return data;
    } catch {
      setOffline(true);
      if (!opts.silent)
        show(t("No internet. Changes need internet — please try again when internet is back."), true);
      return false;
    } finally { setBusy(false); }
  }, [offline, managerMode, clearInvite]);

  const confirmLogout = useCallback(async () => {
    if (await askConfirm({
      title: t("Log out?"),
      message: t("You will need your email and password to log in again."),
      actionLabel: t("Log out"), danger: true, icon: "logout",
    })) act("logout");
  }, [askConfirm, act]);

  /* Logged in (also no-flat) with an invite link: open the join
     dialog with the code already checked, so he only picks his
     name and confirms. Closing it clears the link. */
  const inviteOpenedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!inviteCode || !view?.me || view.me.mustChangePassword) return;
    if (inviteOpenedFor.current === inviteCode) return;
    inviteOpenedFor.current = inviteCode;
    setFlatDialog("join");
  }, [inviteCode, view?.me, view?.me?.mustChangePassword]);

  if (!view || !splashDone) return (
    <div className="splash" role="status" aria-label={t("Loading Flat Manager")}>
      <div className="splash-inner">
        <div className="splash-mark"><BrandMark size={84} /></div>
        <div className="splash-name">Flat Manager</div>
        <p className="splash-tag">{t("Flat money, clear and fair for everyone")}</p>
        <div className="splash-bar"><span /></div>
      </div>
    </div>
  );
  if (!view.me) return (
    <>
      {offline && <OfflineBanner />}
      <Auth view={view} act={act} busy={busy} lang={lang} setLang={setLang}
        inviteCode={inviteCode} show={show} />
      <InstallPrompt onResolved={onInstallResolved} onShowChange={onInstallShowChange} />
      {toast && <Toast toast={toast} onClose={() => setToast(null)} />}
    </>
  );
  if (view.me.mustChangePassword) return (
    <>
      {offline && <OfflineBanner />}
      <SetNewPassword view={view} act={act} busy={busy} confirmLogout={confirmLogout} lang={lang} setLang={setLang} />
      <InstallPrompt onResolved={onInstallResolved} onShowChange={onInstallShowChange} />
      {toast && <Toast toast={toast} onClose={() => setToast(null)} />}
      {confirmBox && <ConfirmDialog box={confirmBox} onClose={closeConfirm} />}
    </>
  );

  if (view.noFlat) return (
    <>
      {offline && <OfflineBanner />}
      <div className="noflat-wrap">
        <div className="noflat-card">
          <BrandMark size={64} />
          <h1>{t("You are not in any flat now")}</h1>
          <p>{t("Hello, {name}. Join a flat with an invite code, or create your own flat. Your account stays the same.", { name: view.me.name })}</p>
          <button type="button" className="btn noflat-join" disabled={busy}
            onClick={() => setFlatDialog("join")}>
            <Icon name="users" size={18} />{t("Join a flat with invite code")}
          </button>
          <button type="button" className="btn ghost noflat-create" disabled={busy}
            onClick={() => setFlatDialog("create")}>
            <Icon name="plus" size={18} />{t("Create a new flat")}
          </button>
          <div className="noflat-foot">
            <LangToggle lang={lang} setLang={setLang} className="more" />
            <button type="button" className="noflat-logout" disabled={busy} onClick={confirmLogout}>
              <Icon name="logout" size={16} />{t("Log out")}
            </button>
          </div>
        </div>
      </div>
      {flatDialog && (
        <FlatDialog key={flatDialog + (inviteCode ?? "")} view={view} act={act} busy={busy}
          mode={flatDialog} setMode={setFlatDialog} show={show}
          close={() => { setFlatDialog(null); if (inviteCode) clearInvite(); }}
          allowSwitch={false}
          initialCode={flatDialog === "join" ? inviteCode ?? "" : ""}
          viaLink={!!inviteCode && flatDialog === "join"} />
      )}
      <InstallPrompt onResolved={onInstallResolved} onShowChange={onInstallShowChange} />
      {toast && <Toast toast={toast} onClose={() => setToast(null)} />}
      {confirmBox && <ConfirmDialog box={confirmBox} onClose={closeConfirm} />}
    </>
  );

  /* Effective view: with Manager mode OFF a manager sees exactly the
     simple member view (no payer selector, no managing others, no
     invite code / backup). Real role stays for profile labels. */
  const effView = {
    ...view,
    inviteCode: managerMode ? view.inviteCode : null,
    me: {
      ...view.me,
      isAdmin: view.me.isAdmin && managerMode,
      isMainAdmin: view.me.isMainAdmin && managerMode,
      realIsAdmin: view.me.isAdmin,
      realIsMainAdmin: view.me.isMainAdmin,
      managerMode,
    },
  };
  const name = (id: string) => view.members.find((m: any) => m.id === id)?.name ?? "Removed flatmate";
  const goPay = (line: any) => { setPayPrefill(line); goSection("due"); };
  // Nav badges: payments waiting for me to confirm, and my own due.
  const waitingForMe = (view.payments ?? []).filter(
    (p: any) => p.status === "waiting" && p.toId === view.me.id).length;
  const myDue = (view.dues ?? []).some(
    (d: any) => d.fromId === view.me.id && d.payableCents > 0);
  const navIndex = NAV.findIndex((n) => n.id === section);
  const moreActive = section === "more" || section === "help" || section === "privacy" || MORE_TABS.some((n) => n.id === section);
  const phoneIndex = moreActive ? 4
    : PHONE_TABS.findIndex((n) => n.id === section);

  return (
    <div className="shell">
      <aside className="side">
        <div className="brand">
          <BrandMark />
          <div className="brand-text">
            <div className="brand-name">Flat Manager</div>
            <button type="button" className="brand-sub flat-switch-btn" disabled={busy}
              aria-haspopup="dialog" title={t("Switch flat")}
              onClick={() => setFlatDialog("switch")}>
              <span>{view.flatName ?? t("Flat money, made easy")}</span>
              <Icon name="chevD" size={14} />
            </button>
          </div>
        </div>
        <nav className="nav-list" aria-label={t("Main")}
          style={{ "--nav-i": navIndex } as React.CSSProperties}>
          <span className="nav-indicator" aria-hidden="true" style={{ opacity: navIndex < 0 ? 0 : 1 }} />
          {NAV.map((n) => (
            <button key={n.id} title={t(n.label)} aria-label={t(n.label)}
              aria-current={section === n.id ? "page" : undefined}
              data-tour={n.id}
              className={`nav-btn nav-${n.id}` + (section === n.id ? " on" : "")}
              onClick={() => goSection(n.id)}>
              <span className="nav-ico"><Icon name={n.icon} /></span>
              <span className="nav-label">{t(n.label)}</span>
              {n.id === "due" && waitingForMe > 0 && (
                <span className="nav-badge" aria-label={t(waitingForMe > 1 ? "{count} payments waiting for you" : "{count} payment waiting for you", { count: waitingForMe })}>
                  {waitingForMe > 9 ? num("9+") : num(waitingForMe)}
                </span>
              )}
              {n.id === "due" && waitingForMe === 0 && myDue && (
                <span className="nav-badge dot" aria-label={t("You have due money")} />
              )}
            </button>
          ))}
        </nav>

        {/* Phone only: five clean tabs. Tablet/desktop use the list above. */}
        <nav className="phone-nav" aria-label={t("Main")}
          style={{ "--nav-pi": phoneIndex } as React.CSSProperties}>
          <span className="phone-nav-indicator" aria-hidden="true" />
          {PHONE_TABS.map((n) => {
            const isMore = n.id === "more";
            const on = isMore ? moreActive : section === n.id;
            return (
              <button key={n.id} aria-label={t(n.label)}
                aria-current={on ? "page" : undefined}
                data-tour={n.id}
                className={`phone-tab phone-tab-${n.id}` + (on ? " on" : "")}
                onClick={() => goSection(n.id)}>
                <span className="phone-tab-ico"><Icon name={n.icon} size={22} /></span>
                <span className="phone-tab-label">{t(n.label)}</span>
                {n.id === "due" && waitingForMe > 0 && (
                  <span className="nav-badge phone-badge" aria-label={t(waitingForMe > 1 ? "{count} payments waiting for you" : "{count} payment waiting for you", { count: waitingForMe })}>
                    {waitingForMe > 9 ? num("9+") : num(waitingForMe)}
                  </span>
                )}
                {n.id === "due" && waitingForMe === 0 && myDue && (
                  <span className="nav-badge dot phone-badge" aria-label={t("You have due money")} />
                )}
              </button>
            );
          })}
        </nav>
        <div className="spacer" />
        <div className="side-foot">
          <LangToggle lang={lang} setLang={setLang} className="side" />
          <div className="who-card">
            <Avatar name={view.me.name} />
            <div className="who-text">
              <div className="who-name">{view.me.name}</div>
              <div className="who-role">{t(view.me.isMainAdmin ? "Main manager" : view.me.isAdmin ? "Manager" : "Member")}</div>
            </div>
          </div>
          <button className="nav-btn logout-nav" onClick={confirmLogout}>
            <span className="nav-ico"><Icon name="logout" /></span><span className="nav-label">{t("Log out")}</span>
          </button>
        </div>
      </aside>
      <main className="main">
        {offline && <OfflineBanner />}
        {section === "home" && (
          <button type="button" className="phone-flat-bar" disabled={busy}
            aria-haspopup="dialog" onClick={() => setFlatDialog("switch")}>
            <span className="phone-flat-ico"><Icon name="building" size={19} /></span>
            <span className="phone-flat-text">
              <b>{view.flatName ?? t("Your flat")}</b>
              <span>{t(view.me.isMainAdmin ? "Main manager" : view.me.isAdmin ? "Manager" : "Member")}
                {(view.myFlats?.length ?? 1) > 1 ? ` · ${t("{count} flats", { count: view.myFlats.length })}` : ""}</span>
            </span>
            <span className="phone-flat-switch">{t("Switch")}<Icon name="chevD" size={15} /></span>
          </button>
        )}
      <div className="fade-in" key={section}>
        {section === "home" && <Home view={effView} name={name} goPay={goPay} act={act} busy={busy} askConfirm={askConfirm} />}
        {section === "add" && <AddPurchase view={effView} act={act} busy={busy} done={() => goSection("purchases")} />}
        {section === "purchases" && <Purchases view={effView} name={name} act={act} busy={busy} askConfirm={askConfirm} />}
        {section === "due" && <DueMoney view={effView} name={name} act={act} busy={busy} show={show} prefill={payPrefill} clearPrefill={() => setPayPrefill(null)} askConfirm={askConfirm} />}
        {section === "monthly" && <Monthly view={effView} name={name} onBack={backToMore} />}
        {section === "history" && <History view={effView} onBack={backToMore} />}
        {section === "members" && <Members view={effView} onBack={backToMore} act={act} busy={busy} show={show} askConfirm={askConfirm} setResetCodeFor={setResetCodeFor} />}
        {section === "help" && <InfoPage kind="help" go={goSection} onBack={backToMore} onReplayTour={replayTour} />}
        {section === "privacy" && <InfoPage kind="privacy" go={goSection} onBack={backToMore} />}
        {section === "more" && <MorePage view={effView} act={act} busy={busy} show={show} go={goSection} setFlatDialog={setFlatDialog} confirmLogout={confirmLogout} askConfirm={askConfirm} lang={lang} setLang={setLang} managerMode={managerMode} setManagerMode={setManagerMode} />}
      </div></main>

      {flatDialog && (
        <FlatDialog key={flatDialog + (inviteCode ?? "")} view={view} act={act} busy={busy}
          mode={flatDialog} setMode={setFlatDialog} show={show}
          close={() => { setFlatDialog(null); if (inviteCode) clearInvite(); }}
          initialCode={flatDialog === "join" ? inviteCode ?? "" : ""}
          viaLink={!!inviteCode && flatDialog === "join"} />
      )}
      <InstallPrompt onResolved={onInstallResolved} onShowChange={onInstallShowChange} />
      <NotificationPrompt view={view} act={act} busy={busy} show={show}
        ready={installResolved && !installShowing && section === "home"}
        onResolved={onNotifResolved} onShowChange={onNotifShowChange} />
      <GuidedTour replaySignal={tourReplay}
        ready={installResolved && !installShowing && notifResolved && !notifShowing
          && section === "home" && !flatDialog && !confirmBox} />
      {toast && <Toast toast={toast} onClose={() => setToast(null)} />}
      {confirmBox && <ConfirmDialog box={confirmBox} onClose={closeConfirm} />}
      {resetCodeFor && (
        <div className="modal-backdrop" onClick={() => setResetCodeFor(null)}>
          <div className="modal-card" role="alertdialog" aria-modal="true"
            aria-label={t("One-time code for {name}", { name: resetCodeFor.name })}
            onClick={(e) => e.stopPropagation()}>
            <div className="modal-ico"><Icon name="shield" size={26} /></div>
            <h2 className="modal-title">{t("One-time code for {name}", { name: resetCodeFor.name })}</h2>
            <p className="modal-msg">{t("Give this code to {name}. It works one time only, for 24 hours. He logs in with his email and this code instead of his password.", { name: resetCodeFor.name })}</p>
            <div className="reset-code">{num(resetCodeFor.code)}</div>
            <div className="modal-actions">
              <button className="btn ghost" onClick={async () => {
                try { await navigator.clipboard.writeText(resetCodeFor.code); show(t("Code copied.")); }
                catch { show(t("Long-press the code to copy it."), true); }
              }}>{t("Copy code")}</button>
              <button className="btn" onClick={() => setResetCodeFor(null)}>{t("Done")}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* After logging in with a one-time code: set a new password, then Home. */
function SetNewPassword({ view, act, busy, confirmLogout, lang, setLang }: any) {
  const [password, setPassword] = useState(""); const [confirm, setConfirm] = useState("");
  return (
    <div className="auth-wrap"><div className="auth-split">
      <section className="auth-hero">
        <div className="brand">
          <BrandMark />
          <div>
            <div className="brand-name">Flat Manager</div>
            <div className="brand-sub">{view.flatName ?? t("Flat money, made easy")}</div>
          </div>
        </div>
        <h1>{LANG === "bn" ? <>সবার জন্য ফ্ল্যাটের হিসাব <em>পরিষ্কার ও ন্যায্য</em>।</> : <>Flat money, <em>clear and fair</em> for everyone.</>}</h1>
        <p className="lede">{t("Add what you bought. The price is split equally. See who will pay whom — no confusion, no notebook.")}</p>
        <div className="auth-hero-foot">{t("Private for your flat. Only flatmates with the invite code can join.")}</div>
      </section>
      <section className="auth-panel">
        <LangToggle lang={lang} setLang={setLang} className="auth" />
        <h2>{t("Set a new password")}</h2>
        <p className="sub">{t("Hello, {name}. Your one-time code worked. Now make a new password only you know.", { name: view.me.name })}</p>
        <div className="pw-form">
          <PasswordField label={t("New password")} value={password} onChange={setPassword}
            placeholder={t("Make a password only you know")} autoComplete="new-password" autoFocus
            hint={t("At least 6 letters or numbers. Only you should know it.")} />
          <PasswordField label={t("Write the new password again")} value={confirm} onChange={setConfirm}
            placeholder={t("Same password again")} autoComplete="new-password"
            error={confirm && confirm !== password ? t("The two new passwords are not the same. Please write again.") : ""} />
          <button className="btn pw-save" disabled={busy || password.length < 6 || confirm !== password}
            onClick={() => act("setNewPassword", { password, confirm })}>{t("Save new password")}</button>
          <button className="btn logout-btn" style={{ width: "100%", marginTop: 10 }} disabled={busy}
            onClick={confirmLogout}><Icon name="logout" size={17} />{t("Log out")}</button>
        </div>
        <div className="auth-foot">Flat Manager <span aria-hidden="true">·</span> {t("Flat money, clear and fair for everyone")} <span aria-hidden="true">·</span> Developed by <a href="https://shouvikdhali.vercel.app/" target="_blank" rel="noopener noreferrer">Shouvik Dhali</a></div>
      </section>
    </div></div>
  );
}

function Toast({ toast, onClose }: any) {
  return (
    <div className={"toast" + (toast.error ? " error" : "")} role={toast.error ? "alert" : "status"}>
      <span className="toast-ico"><Icon name={toast.error ? "alert" : "check"} size={19} /></span>
      <span className="toast-text">{toast.text}</span>
      <button type="button" className="toast-close" aria-label={t("Close message")} onClick={onClose}>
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
              <button ref={cancelRef} className="btn ghost" onClick={() => onClose(false)}>{t("Cancel")}</button>
              <button className={"btn" + (box.danger ? " danger" : "")}
                onClick={() => box.passwordPrompt ? setStep(2) : onClose(true)}>
                {box.actionLabel || t("Yes")}
              </button>
            </div>
          </>
        ) : (
          <>
            <h2 className="modal-title">{box.passwordPrompt}</h2>
            <p className="modal-msg">{t("For safety, write your own login password. Only then this will be done.")}</p>
            <label className="modal-label">{t("Your password")}</label>
            <input ref={passRef} type="password" value={password} autoComplete="current-password"
              placeholder={t("Write your password")}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && password) onClose(password); }} />
            <div className="modal-actions">
              <button className="btn ghost" onClick={() => onClose(false)}>{t("Cancel")}</button>
              <button className={"btn" + (box.danger ? " danger" : "")} disabled={!password} onClick={() => onClose(password)}>
                {box.actionLabel || t("Yes")}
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
  const whole = roundTakaCents(cents);
  if (whole < 0) return <span style={{ color: "var(--danger)", fontWeight: 700 }}>{t("Due {amount}", { amount: money(-whole) })}</span>;
  if (whole > 0) return <span style={{ color: "var(--brand-dark)", fontWeight: 700 }}>{t("Will get back {amount}", { amount: money(whole) })}</span>;
  return <span className="muted">{t("No due")}</span>;
}

/* Switch flat / join another flat / create a new flat — one account,
   no second password. The server checks membership on every switch. */
function FlatDialog({ view, act, busy, mode, setMode, close, allowSwitch = true, initialCode = "", viaLink = false, show }: any) {
  const [code, setCode] = useState(initialCode);
  const [options, setOptions] = useState<any[] | null>(null);
  const [joinFlatName, setJoinFlatName] = useState("");
  const [picked, setPicked] = useState("");
  const [newName, setNewName] = useState(view.me.name ?? "");
  const [flatName, setFlatName] = useState("");
  const [checkingLink, setCheckingLink] = useState(!!initialCode);
  const checkCode = async () => {
    const data = await act("checkInviteCode", { code, viaLink });
    if (data) { setOptions(data.joinOptions ?? []); setJoinFlatName(data.flatName ?? ""); }
  };
  /* Opened from an invite link while logged in: check the code at
     once (names only after the server says it is correct), then he
     picks his name and confirms. A used/invalid link, or already
     being in that flat, shows the easy error and closes. */
  const linkChecked = useRef(false);
  useEffect(() => {
    if (!initialCode || linkChecked.current) return;
    linkChecked.current = true;
    (async () => {
      const data = await act("checkInviteCode",
        { code: initialCode, viaLink: true }, { silent: true, returnError: true });
      setCheckingLink(false);
      if (data?.ok) {
        setOptions(data.joinOptions ?? []);
        setJoinFlatName(data.flatName ?? "");
      } else {
        show?.(translateServerMessage(data?.message ??
          "This invite link is not working. It may be used already. Ask manager for a new invite link.", LANG), true);
        close();
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const done = async (action: string, args: any) => {
    if (await act(action, args)) close();
  };
  return (
    <div className="modal-backdrop" onClick={close}>
      <div className="modal-card flat-dialog" role="dialog" aria-modal="true"
        aria-label={t(mode === "switch" ? "Switch flat" : mode === "join" ? "Join another flat" : "Create a new flat")}
        onClick={(e) => e.stopPropagation()}>
        <div className="flat-dialog-head">
          <div>
            <h2 className="modal-title">
              {mode === "switch" ? t("Switch flat")
                : mode === "join" ? (options ? t("Join {name}", { name: joinFlatName }) : t("Join another flat"))
                : t("Create a new flat")}
            </h2>
            <p className="modal-msg">
              {mode === "switch" ? t("One account, all your flats. Tap a flat to open it.")
                : mode === "join" ? (checkingLink ? t("Checking your invite link…")
                  : options ? t(viaLink
                      ? "You were invited to join this flat. Choose your name, then tap Join this flat."
                      : "Choose your name in this flat.")
                  : t("Write the flat invite code. Ask manager for the code."))
                : t("You will be the main manager. Then invite flatmates with a code.")}
            </p>
          </div>
          <button type="button" className="more-close" aria-label={t("Close")} onClick={close}>
            <Icon name="x" size={18} />
          </button>
        </div>

        {mode === "switch" && (
          <>
            <div className="flat-list">
              {(view.myFlats ?? []).map((f: any) => (
                <button key={f.id} type="button" disabled={busy}
                  aria-current={f.current ? "true" : undefined}
                  className={"flat-row" + (f.current ? " on" : "")}
                  onClick={() => f.current ? close() : done("switchFlat", { flatId: f.id })}>
                  <span className="more-row-ico tone-flat"><Icon name="building" size={20} /></span>
                  <span className="more-item-text"><b>{f.name}</b><span>{t(f.role)}</span></span>
                  {f.current
                    ? <span className="more-item-check"><Icon name="check" size={16} /></span>
                    : <span className="more-item-chev"><Icon name="chevR" size={17} /></span>}
                </button>
              ))}
            </div>
            <div className="flat-dialog-actions">
              <button type="button" className="btn ghost" disabled={busy}
                onClick={() => setMode("join")}>{t("Join another flat")}</button>
              <button type="button" className="btn ghost" disabled={busy}
                onClick={() => setMode("create")}>{t("Create a new flat")}</button>
            </div>
          </>
        )}

        {mode === "join" && checkingLink && (
          <div className="invite-checking" role="status">
            <span className="invite-checking-ico"><Icon name="link" size={22} /></span>
            <span>{t("Checking your invite link…")}</span>
          </div>
        )}

        {mode === "join" && !options && !checkingLink && (
          <>
            <label className="modal-label">{t("Flat invite code")}</label>
            <input value={num(code)} onChange={(e) => setCode(cleanCodeInput(e.target.value))}
              placeholder={t("Write the code here")} autoCapitalize="characters"
              autoComplete="one-time-code" autoCorrect="off" spellCheck={false} autoFocus
              onKeyDown={(e) => { if (e.key === "Enter" && code.trim()) checkCode(); }} />
            <div className="modal-actions">
              <button className="btn ghost" disabled={busy} onClick={() => allowSwitch ? setMode("switch") : close()}>{t("Back")}</button>
              <button className="btn" disabled={busy || !code.trim()} onClick={checkCode}>{t("Continue")}</button>
            </div>
          </>
        )}

        {mode === "join" && options && (
          <>
            <div className="choice-grid flat-join-names">
              {options.map((m: any) => (
                <button key={m.id} type="button"
                  className={"choice" + (picked === m.id ? " picked" : "")}
                  onClick={() => { setPicked(m.id); setNewName(""); }}>
                  <Avatar name={m.name} /><span>{m.name}</span><span className="spacer" />
                  <span className="check">{picked === m.id && <Icon name="check" size={14} />}</span>
                </button>
              ))}
            </div>
            <label className="modal-label">{t("Your name in this flat")}</label>
            <input value={newName}
              onChange={(e) => { setNewName(e.target.value); if (e.target.value) setPicked(""); }}
              placeholder={t("Write your name")} autoComplete="name" />
            <div className="modal-actions">
              <button className="btn ghost" disabled={busy}
                onClick={() => { setOptions(null); setPicked(""); }}>{t("Back")}</button>
              <button className="btn" disabled={busy || (!picked && !newName.trim())}
                onClick={() => done("joinAnotherFlat", {
                  code, viaLink, memberId: picked,
                  name: picked ? "" : newName,
                })}>{t("Join this flat")}</button>
            </div>
          </>
        )}

        {mode === "create" && (
          <>
            <label className="modal-label">{t("Flat name")}</label>
            <input value={flatName} onChange={(e) => setFlatName(e.target.value)}
              placeholder={t("Example: Dhaka Flat, Sunrise Mess")} autoFocus />
            <label className="modal-label">{t("Your name in this flat")}</label>
            <input value={newName} onChange={(e) => setNewName(e.target.value)}
              placeholder={t("Write your name")} autoComplete="name" />
            <div className="modal-actions">
              <button className="btn ghost" disabled={busy} onClick={() => allowSwitch ? setMode("switch") : close()}>{t("Back")}</button>
              <button className="btn" disabled={busy || !flatName.trim() || !newName.trim()}
                onClick={() => done("createFlat", { flatName, name: newName })}>{t("Create my flat")}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Auth({ view, act, busy, lang, setLang, inviteCode, show }: any) {
  /* Opened from an invite link: create-account join flow, code
     already filled and checked. Names appear only after the
     server says the one-time code is correct. */
  const [tab, setTab] = useState<"login" | "create">(inviteCode ? "create" : "login");
  const [email, setEmail] = useState(""); const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"choice" | "createFlat" | "code" | "names" | "manager" | "forgot" | "restore">(inviteCode ? "code" : "choice");
  const [options, setOptions] = useState<any[] | null>(null);
  const [picked, setPicked] = useState<string>(""); const [newName, setNewName] = useState("");
  const [code, setCode] = useState(inviteCode ?? "");
  const [flatName, setFlatName] = useState(""); const [joinFlatName, setJoinFlatName] = useState("");
  const [linkState, setLinkState] = useState<"checking" | "ok" | "bad" | null>(
    inviteCode ? "checking" : null);
  const [linkError, setLinkError] = useState("");
  const viaLink = !!inviteCode && code.trim().toUpperCase() === String(inviteCode).trim().toUpperCase();
  const checkCode = async () => {
    const data = await act("checkInviteCode", { code, viaLink });
    if (data) {
      setOptions(data.joinOptions ?? []); setJoinFlatName(data.flatName ?? "");
      setMode("names"); if (viaLink) setLinkState("ok");
    }
  };
  const linkChecked = useRef(false);
  useEffect(() => {
    if (!inviteCode || linkChecked.current) return;
    linkChecked.current = true;
    (async () => {
      const data = await act("checkInviteCode",
        { code: inviteCode, viaLink: true }, { silent: true, returnError: true });
      if (data?.ok) {
        setOptions(data.joinOptions ?? []);
        setJoinFlatName(data.flatName ?? "");
        setLinkState("ok"); setMode("names");
      } else {
        setLinkState("bad"); setMode("code");
        setLinkError(translateServerMessage(data?.message ??
          "This invite link is not working. It may be used already. Ask manager for a new invite link.", LANG));
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /* Advanced touches, same approved design: show/hide password,
     remembered email on this device (never the password), clear
     inline errors, loading state on the main button. */
  const [showPw, setShowPw] = useState(false);
  const [authError, setAuthError] = useState("");
  const [emailTouched, setEmailTouched] = useState(false);
  const [pwTouched, setPwTouched] = useState(false);
  const [rememberedEmail, setRememberedEmail] = useState(false);
  useEffect(() => {
    try {
      const saved = localStorage.getItem("flat-manager-email");
      if (saved) { setEmail(saved); setRememberedEmail(true); }
    } catch { /* private mode */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const pwScore = (() => {
    let n = 0;
    if (password.length >= 6) n++;
    if (password.length >= 10) n++;
    if (/[a-zA-Z]/.test(password) && /[0-9]/.test(password)) n++;
    if (/[^a-zA-Z0-9]/.test(password) || (/[a-z]/.test(password) && /[A-Z]/.test(password))) n++;
    return n;
  })();
  const submitAuth = async (action: string, args: any) => {
    setEmailTouched(true); setPwTouched(true); setAuthError("");
    if (!emailValid) { setAuthError(t("Please write a correct email.")); return; }
    if (tab === "login" && !password) { setAuthError(t("Please write your password.")); return; }
    if (tab === "create" && password.length < 6) {
      setAuthError(t("Password must be at least 6 letters or numbers.")); return;
    }
    const data = await act(action, args, { silent: true, returnError: true });
    if (data?.ok) {
      if (data.message) show?.(translateServerMessage(data.message, LANG));
      try { localStorage.setItem("flat-manager-email", email.trim().toLowerCase()); }
      catch { /* private mode */ }
    } else if (data) {
      setAuthError(translateServerMessage(data.message, LANG));
    }
  };
  const loadingBtn = (label: string) => busy
    ? <><span className="btn-spinner" aria-hidden="true" />{t("Please wait…")}</>
    : label;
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
  const tall = tab === "create" && (!!inviteCode || mode === "names" || mode === "createFlat" || (mode === "restore" && !!restorePreview));
  return (
    <div className={"auth-wrap" + (tall ? " auth-tall" : "")}><div className="auth-split">
      <section className="auth-hero">
        <div className="brand">
          <BrandMark />
          <div>
            <div className="brand-name">Flat Manager</div>
            <div className="brand-sub">{t("Flat money, made easy")}</div>
          </div>
        </div>
        <h1>{LANG === "bn" ? <>সবার জন্য ফ্ল্যাটের হিসাব <em>পরিষ্কার ও ন্যায্য</em>।</> : <>Flat money, <em>clear and fair</em> for everyone.</>}</h1>
        <p className="lede">{t("Add what you bought. The price is split equally. See who will pay whom — no confusion, no notebook.")}</p>
        <div className="auth-hero-foot">{t("Private for your flat. Only flatmates with the invite code can join.")}</div>
      </section>
      <section className="auth-panel">
        <LangToggle lang={lang} setLang={setLang} className="auth" />
      {inviteCode && tab === "create" && (
        <div className={"invite-banner" + (linkState === "bad" ? " bad" : "")} role="status">
          <span className="invite-banner-ico">
            <Icon name={linkState === "bad" ? "alert" : "link"} size={20} />
          </span>
          <span className="invite-banner-text">
            <b>{t("You opened an invite link")}</b>
            <span>{linkState === "checking" ? t("Checking your invite link…")
              : linkState === "bad" ? linkError
              : joinFlatName
                ? t("Choose your name below, then create your account to join {name}.", { name: joinFlatName })
                : t("This invite link is for one flatmate. Create your account to join the flat.")}</span>
          </span>
        </div>
      )}
      <h2>{tab === "login" && mode === "forgot" ? t("Forgot password?")
        : tab === "login" ? t("Welcome back")
        : mode === "createFlat" ? t("Create a new flat")
        : mode === "restore" ? t("Restore from backup")
        : mode === "names" && joinFlatName ? t("Join {name}", { name: joinFlatName })
        : t("Create your account")}</h2>
      <p className="sub">{t(tab === "login" && mode === "forgot"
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
                : "First write the flat invite code. Ask manager for the code.")}</p>
      <div className="auth-tabs" role="tablist" aria-label={t("Log in or create account")}>
        <button type="button" role="tab" aria-selected={tab === "login"}
          className={tab === "login" ? "on" : ""} onClick={() => setTab("login")}>{t("Log in")}</button>
        <button type="button" role="tab" aria-selected={tab === "create"}
          className={tab === "create" ? "on" : ""} onClick={() => setTab("create")}>{t("Create account")}</button>
      </div>
      <div>
        {tab === "create" && mode === "choice" && (
          <>
            <button type="button" className="flat-choice" disabled={busy} onClick={() => setMode("createFlat")}>
              <span className="flat-choice-ico"><Icon name="plus" size={22} /></span>
              <span className="flat-choice-text">
                <b>{t("Create a new flat")}</b>
                <span>{t("For you and your flatmates. You are the main manager.")}</span>
              </span>
              <Icon name="chevR" size={19} />
            </button>
            <button type="button" className="flat-choice primary" disabled={busy} onClick={() => setMode("code")}>
              <span className="flat-choice-ico"><Icon name="users" size={22} /></span>
              <span className="flat-choice-text">
                <b>{t("Join a flat with invite code")} <span className="flat-choice-badge">{t(inviteCode ? "Invite link" : "Most used")}</span></b>
                <span>{t("Your flat is already here. Ask manager for the code.")}</span>
              </span>
              <Icon name="chevR" size={19} />
            </button>
            <button type="button" className="flat-choice" disabled={busy} onClick={() => setMode("restore")}>
              <span className="flat-choice-ico"><Icon name="upload" size={22} /></span>
              <span className="flat-choice-text">
                <b>{t("Restore from backup")}</b>
                <span>{t("Start a new flat from your backup file.")}</span>
              </span>
              <Icon name="chevR" size={19} />
            </button>
            {view.adminNeedsSetup && (
              <button className="btn ghost" style={{ width: "100%", marginTop: 10 }} disabled={busy}
                onClick={() => setMode("manager")}>{t("I am the main manager")}</button>
            )}
          </>
        )}
        {tab === "create" && mode === "createFlat" && (
          <>
            <label>{t("Flat name")}</label>
            <input value={flatName} onChange={(e) => setFlatName(e.target.value)}
              placeholder={t("Example: Dhaka Flat, Sunrise Mess")} autoComplete="off" />
            <label>{t("Your name")}</label>
            <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder={t("Write your name")} autoComplete="name" />
          </>
        )}
        {tab === "create" && mode === "restore" && (
          <>
            <input ref={restoreFileRef} type="file" accept=".json,application/json"
              aria-label={t("Choose backup file")} style={{ display: "none" }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) pickRestoreFile(f);
              }} />
            {!restorePreview ? (
              <>
                <div className="forgot-box">
                  <span className="backup-ico"><Icon name="upload" size={24} /></span>
                  <p>{t("Choose the backup file you downloaded from Flat Manager.")}</p>
                  <p>{t("It becomes a new flat. No other flat will change.")}</p>
                </div>
                <button className="btn" style={{ width: "100%" }} disabled={busy}
                  onClick={() => restoreFileRef.current?.click()}>{t("Choose backup file")}</button>
                <button className="btn ghost" style={{ width: "100%", marginTop: 10 }} disabled={busy}
                  onClick={backToChoice}>{t("Back")}</button>
              </>
            ) : (
              <>
                <div className="restore-preview">
                  <b>{restorePreview.flatName}</b>
                  <span>{t("Backup from {date} · {purchases} purchases · {payments} payments", { date: fmtDate(restorePreview.exportedAt), purchases: restorePreview.purchases, payments: restorePreview.payments })}</span>
                  <span>{t("Members: {names}", { names: restorePreview.memberNames.join(", ") || t("none") })}</span>
                </div>
                <label>{t("Your name")}</label>
                <input value={newName} onChange={(e) => setNewName(e.target.value)}
                  placeholder={t("Write your name")} autoComplete="name" />
              </>
            )}
          </>
        )}
        {tab === "create" && mode === "code" && (
          <>
            <label>{t("Flat invite code")}</label>
            <input value={num(code)} onChange={(e) => setCode(cleanCodeInput(e.target.value))}
              placeholder={t("Write the code here")} autoCapitalize="characters"
              onKeyDown={(e) => { if (e.key === "Enter") checkCode(); }} />
            <p className="muted code-hint" style={{ marginTop: 7 }}>{t("Ask manager for the flat invite code. You need it one time to join the flat.")}</p>
            <div style={{ height: 8 }} />
            <button className="btn" style={{ width: "100%" }} disabled={busy || !code.trim() || linkState === "checking"}
              onClick={checkCode}>{t(linkState === "checking" ? "Checking your invite link…" : "Continue")}</button>
            <button className="btn ghost" style={{ width: "100%", marginTop: 10 }} disabled={busy}
              onClick={backToChoice}>{t("Back")}</button>
          </>
        )}
        {tab === "create" && mode === "names" && (
          <>
            <h3>{t("Choose your name")}</h3>
            <p className="sub choose-sub">{t("Tap your name, or write your name below.")}</p>
            <div className="choice-grid">
            {(options ?? []).map((m: any) => (
              <button key={m.id}
                className={"choice" + (picked === m.id ? " picked" : "")}
                onClick={() => { setPicked(m.id); setNewName(""); }}>
                <Avatar name={m.name} />
                <span>{m.name}</span>
                <span className="spacer" />
                <span className="check">{picked === m.id && <Icon name="check" size={14} />}</span>
              </button>
            ))}
            </div>
            <label>{t("Your name")}</label>
            <input value={newName}
              onChange={(e) => { setNewName(e.target.value); if (e.target.value) setPicked(""); }}
              placeholder={t("Write your name")} autoComplete="name" />
          </>
        )}
        {tab === "login" && mode === "forgot" && (
          <>
            <div className="forgot-box">
              <span className="backup-ico"><Icon name="shield" size={24} /></span>
              <p>{t("Ask your flat manager. The manager can give you a one-time code from Members.")}</p>
              <p>{t("Then log in with your email and that code, and set a new password.")}</p>
            </div>
            <button className="btn" style={{ width: "100%" }} disabled={busy}
              onClick={() => setMode("choice")}>{t("Back to log in")}</button>
          </>
        )}
        {((tab === "login" && mode !== "forgot") || (tab === "create" && mode !== "code" && mode !== "choice" && !(mode === "restore" && !restorePreview))) && (
          <>
            <label>{t(tab === "create" && mode === "manager" ? "Your email (main manager email)" : "Your email")}</label>
            <input type="email" value={email}
              onChange={(e) => { setEmail(e.target.value); setAuthError(""); }}
              onBlur={() => setEmailTouched(true)}
              placeholder={t("Example: you@example.com")}
              autoComplete={tab === "login" ? "username" : "email"}
              inputMode="email" autoCapitalize="none" autoCorrect="off" spellCheck={false}
              aria-invalid={emailTouched && email && !emailValid ? "true" : undefined}
              className={emailTouched && email && !emailValid ? "input-error" : undefined} />
            {emailTouched && email && !emailValid
              ? <p className="auth-field-error" role="alert">{t("Please write a correct email.")}</p>
              : tab === "login" && rememberedEmail && email
                ? <p className="auth-remembered"><Icon name="check" size={13} />{t("Email remembered on this device.")}</p>
                : null}
            <label>{t(tab === "login" ? "Your password" : "Create a password")}</label>
            <div className="auth-pw-wrap">
              <input type={showPw ? "text" : "password"} value={password}
                onChange={(e) => { setPassword(e.target.value); setAuthError(""); }}
                onBlur={() => setPwTouched(true)}
                placeholder={t(tab === "login" ? "Write your password or one-time code" : "Make a password only you know")}
                autoComplete={tab === "login" ? "current-password" : "new-password"}
                autoCapitalize="none" autoCorrect="off" spellCheck={false}
                aria-invalid={tab === "create" && pwTouched && password && password.length < 6 ? "true" : undefined}
                className={tab === "create" && pwTouched && password && password.length < 6 ? "input-error" : undefined}
                onKeyDown={(e) => { if (e.key === "Enter" && tab === "login") submitAuth("login", { email, password }); }} />
              <button type="button" className="auth-pw-eye" tabIndex={-1}
                aria-label={t(showPw ? "Hide password" : "Show password")}
                title={t(showPw ? "Hide password" : "Show password")}
                onClick={() => setShowPw(!showPw)}>
                <Icon name={showPw ? "eyeOff" : "eye"} size={20} />
              </button>
            </div>
            {tab === "create" && password && (
              <div className="pw-meter" aria-live="polite">
                <span className="pw-meter-bars" aria-hidden="true">
                  {[1, 2, 3, 4].map((n) => (
                    <i key={n} className={n <= pwScore ? `on s${pwScore}` : ""} />
                  ))}
                </span>
                <span className="pw-meter-text">
                  {t(pwScore <= 1 ? "Weak password" : pwScore === 2 ? "Fair password"
                    : pwScore === 3 ? "Good password" : "Strong password")}
                  {pwScore < 3 && <> · {t("Use letters and numbers for a stronger password.")}</>}
                </span>
              </div>
            )}
            {tab === "create" && pwTouched && password && password.length < 6 && (
              <p className="auth-field-error" role="alert">
                {t("Password must be at least 6 letters or numbers.")}
              </p>
            )}
            {authError && (
              <p className="auth-error" role="alert">
                <Icon name="alert" size={16} /><span>{authError}</span>
              </p>
            )}
            {tab === "create" && !password && (
              <p className="muted auth-hint">
                {t("Already have an account? Use the same email and password — you will join with the same account.")}
              </p>
            )}
            <div style={{ height: 8 }} />
            {tab === "login" ? (
              <>
              <button className="btn auth-submit" style={{ width: "100%" }} disabled={busy}
                onClick={() => submitAuth("login", { email, password })}>{loadingBtn(t("Log in"))}</button>
              <button type="button" className="forgot-link" disabled={busy}
                onClick={() => setMode("forgot")}>{t("Forgot password?")}</button>
              </>
            ) : mode === "createFlat" ? (
              <button className="btn auth-submit" style={{ width: "100%" }} disabled={busy}
                onClick={() => submitAuth("createFlat", { flatName, name: newName, email, password })}>{loadingBtn(t("Create my flat"))}</button>
            ) : mode === "restore" ? (
              <button className="btn auth-submit" style={{ width: "100%" }} disabled={busy}
                onClick={() => submitAuth("restoreAsNewFlat",
                  { backup: restoreText, name: newName, email, password })}>
                {loadingBtn(t("Create my flat from backup"))}</button>
            ) : mode === "manager" ? (
              <button className="btn auth-submit" style={{ width: "100%" }} disabled={busy}
                onClick={() => submitAuth("createAccount", { email, password, mainManager: true })}>{loadingBtn(t("Create my account"))}</button>
            ) : (
              <button className="btn auth-submit" style={{ width: "100%" }}
                disabled={busy || (!picked && !newName.trim())}
                onClick={() => submitAuth("createAccount", {
                  email, password, code, viaLink,
                  memberId: picked,
                  name: picked ? "" : newName,
                })}>{loadingBtn(t("Create my account"))}</button>
            )}
            {tab === "create" && (
              <button className="btn ghost" style={{ width: "100%", marginTop: 10 }} disabled={busy}
                onClick={backToChoice}>
                {t("Back")}
              </button>
            )}
          </>
        )}
      </div>
      <div className="auth-foot">Flat Manager <span aria-hidden="true">·</span> {t("Flat money, clear and fair for everyone")} <span aria-hidden="true">·</span> Developed by <a href="https://shouvikdhali.vercel.app/" target="_blank" rel="noopener noreferrer">Shouvik Dhali</a></div>
      </section>
    </div></div>
  );
}

/* A flatmate can send many payment requests, one amount at a time.
   Payable = due not yet covered by waiting requests. Paying MORE
   than that is allowed: the extra is advance money, and after the
   receiver confirms it shows as a reverse due (receiver will pay
   payer) that future purchases cancel against first. */
const waitingOf = (view: any, line: any): number =>
  line.waitingCents ?? view.payments
    .filter((p: any) => p.status === "waiting" && p.fromId === line.fromId && p.toId === line.toId)
    .reduce((s: number, p: any) => s + p.amountCents, 0);
const payableOf = (view: any, line: any): number =>
  line.payableCents ?? Math.max(0, line.amountCents - waitingOf(view, line));

/* More is a normal page section, like every other tab — compact enough
   to fit one phone screen. Only the flat list itself may scroll, and
   only when the user belongs to many flats. */

/* Your account lives on the More page: email + role, bKash/Nagad
   numbers, change password (dialog, so More stays one screen) and
   the red Log out with its confirmation. */
/* Notifications toggle (More → Your account). The only notification
   is the manual due reminder: a flatmate who is owed money taps
   Remind and this device gets one push. Nothing automatic. */
function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}
function NotificationsRow({ view, act, busy, show }: any) {
  // checking | on | off | blocked | unsupported | ios | unavailable
  const [status, setStatus] = useState("checking");
  const [working, setWorking] = useState(false);
  const synced = useRef(false);
  const publicKey: string | null = view.pushPublicKey ?? null;

  const detect = useCallback(async () => {
    if (!publicKey) { setStatus("unavailable"); return; }
    const ua = navigator.userAgent;
    const isIos = /iphone|ipad|ipod/i.test(ua) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const standalone = window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as any).standalone === true;
    if (isIos && !standalone) { setStatus("ios"); return; }
    if (!("serviceWorker" in navigator) || !("PushManager" in window) ||
        !("Notification" in window)) { setStatus("unsupported"); return; }
    if (Notification.permission === "denied") { setStatus("blocked"); return; }
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub && Notification.permission === "granted") {
        setStatus("on");
        // Keep the server copy fresh (e.g. after logging in on this
        // device as a different account) — silently, once.
        if (!synced.current) {
          synced.current = true;
          act("savePushSubscription", { subscription: sub.toJSON() }, { silent: true });
        }
      } else setStatus("off");
    } catch { setStatus("unsupported"); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publicKey]);
  useEffect(() => { detect(); }, [detect]);

  const turnOn = async () => {
    setWorking(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setStatus(permission === "denied" ? "blocked" : "off");
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey as string) as BufferSource,
      });
      if (await act("savePushSubscription", { subscription: sub.toJSON() }))
        setStatus("on");
      else setStatus("off");
    } catch {
      show(t("Notifications could not be turned on. Please try again."), true);
      setStatus("off");
    } finally { setWorking(false); }
  };
  const turnOff = async () => {
    setWorking(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await act("removePushSubscription", { endpoint: sub.endpoint });
        await sub.unsubscribe().catch(() => false);
      }
      setStatus("off");
    } catch {
      show(t("Notifications could not be turned on. Please try again."), true);
    } finally { setWorking(false); }
  };

  const subText = status === "on" ? t("On — flatmates can remind you about due money")
    : status === "off" ? t("Off — turn on to get due reminders")
    : status === "blocked" ? t("Blocked — allow notifications for this app in your browser settings")
    : status === "ios" ? t("On iPhone, first add Flat Manager to your Home Screen, then turn this on.")
    : status === "unsupported" ? t("This browser cannot show notifications. Try Chrome.")
    : status === "unavailable" ? t("Not ready yet. Please try again later.")
    : t("Checking…");
  const canToggle = status === "on" || status === "off";
  return (
    <div className="more-account-row notif-row">
      <span className="more-account-row-ico"><Icon name="bell" size={20} /></span>
      <span className="more-account-row-text">
        <b>{t("Notifications")}</b>
        <span>{subText}</span>
      </span>
      <button type="button" role="switch" aria-checked={status === "on"}
        aria-label={t(status === "on" ? "Turn notifications off" : "Turn notifications on")}
        className={"notif-switch" + (status === "on" ? " on" : "")}
        disabled={!canToggle || working || busy}
        onClick={status === "on" ? turnOff : turnOn}>
        <span className="notif-switch-knob" />
      </button>
    </div>
  );
}

/* Dark mode toggle (More → Your account): light/dark, remembered
   on this device. Dark = deep emerald theme via [data-theme]. */
function ThemeRow() {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  useEffect(() => {
    setTheme(document.documentElement.dataset.theme === "dark" ? "dark" : "light");
  }, []);
  const choose = (next: "light" | "dark") => {
    setTheme(next);
    if (next === "dark") document.documentElement.dataset.theme = "dark";
    else delete document.documentElement.dataset.theme;
    try { localStorage.setItem("flat-manager-theme", next); } catch { /* noop */ }
    document.querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", next === "dark" ? "#071a13" : "#0a2e23");
  };
  return (
    <div className="more-account-row theme-row">
      <span className="more-account-row-ico">
        <Icon name={theme === "dark" ? "moon" : "sun"} size={20} />
      </span>
      <span className="more-account-row-text">
        <b>{t("Dark mode")}</b>
        <span>{t(theme === "dark" ? "Dark — easy on the eyes at night" : "Light — bright and clear")}</span>
      </span>
      <span className="theme-seg" role="group" aria-label={t("Dark mode")}>
        {(["light", "dark"] as const).map((v) => (
          <button type="button" key={v} aria-pressed={theme === v}
            className={theme === v ? "on" : ""} onClick={() => choose(v)}>
            <Icon name={v === "dark" ? "moon" : "sun"} size={14} />
            {t(v === "dark" ? "Dark" : "Light")}
          </button>
        ))}
      </span>
    </div>
  );
}

function AccountCard({ view, act, busy, show, confirmLogout, managerMode, setManagerMode }: any) {
  const [showChangePw, setShowChangePw] = useState(false);
  const [bkashInput, setBkashInput] = useState(view.me.bkashNumber ?? "");
  const [nagadInput, setNagadInput] = useState(view.me.nagadNumber ?? "");
  // Saved numbers show as plain rows, no input boxes. Adding/editing
  // first asks the login password (checked on the server); the same
  // password is sent again with Save and cleared right after.
  const [editingNumbers, setEditingNumbers] = useState(false);
  const [showNumbersPw, setShowNumbersPw] = useState(false);
  const [numbersPw, setNumbersPw] = useState("");
  const [verifiedPw, setVerifiedPw] = useState("");
  const [curPw, setCurPw] = useState(""); const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const savedBkash = view.me.bkashNumber ?? "";
  const savedNagad = view.me.nagadNumber ?? "";
  const hasNumbers = !!(savedBkash || savedNagad);
  /* While a dialog is open the page behind must not scroll (that made
     the opening look jumpy); Escape closes it like other dialogs. */
  useEffect(() => {
    if (!showChangePw && !showNumbersPw) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setShowChangePw(false); setShowNumbersPw(false); setNumbersPw("");
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [showChangePw, showNumbersPw]);
  const openNumbersPw = () => { setNumbersPw(""); setShowNumbersPw(true); };
  const closeNumbersPw = () => { setShowNumbersPw(false); setNumbersPw(""); };
  const cancelEditNumbers = () => { setEditingNumbers(false); setVerifiedPw(""); };
  return (
    <div className="account-card more-account-card more2-card">
      <div className="more2-card-head">
        <b>{t("Your account")}</b>
        {!editingNumbers && hasNumbers && (
          <button type="button" className="more2-edit-btn" disabled={busy} onClick={openNumbersPw}>
            <Icon name="edit" size={14} />{t("Edit numbers")}
          </button>
        )}
      </div>
      <div className={"more2-numbers" + (editingNumbers ? " editing" : "")}>
        {!editingNumbers ? (
          <>
            <div className="more2-number-row">
              <span className="more2-number-label"><span className="more2-dot bkash" />{t("bKash number")}</span>
              {savedBkash
                ? <b>{maskPhone(savedBkash)}</b>
                : <em>{t("Not saved yet")}</em>}
            </div>
            <div className="more2-number-row">
              <span className="more2-number-label"><span className="more2-dot nagad" />{t("Nagad number")}</span>
              {savedNagad
                ? <b>{maskPhone(savedNagad)}</b>
                : <em>{t("Not saved yet")}</em>}
            </div>
            {!hasNumbers && (
              <button type="button" disabled={busy} onClick={openNumbersPw}
                className="btn more-account-save">
                <Icon name="plus" size={18} />
                {t("Add bKash / Nagad numbers")}
              </button>
            )}
            <p className="more2-privacy">{t("Flatmates see your number when they pay you. Nobody else can see it.")}</p>
          </>
        ) : (
          <>
            <div className="more-number-field">
              <label htmlFor="bkash-number">
                <b>{t("bKash number")}</b><span>{t("(if you want)")}</span>
              </label>
              <input id="bkash-number" value={num(bkashInput)} inputMode="tel" autoComplete="tel"
                placeholder={num("01712345678")} onChange={(e) => setBkashInput(cleanPhoneInput(e.target.value))} />
            </div>
            <div className="more-number-field">
              <label htmlFor="nagad-number">
                <b>{t("Nagad number")}</b><span>{t("(if you want)")}</span>
              </label>
              <input id="nagad-number" value={num(nagadInput)} inputMode="tel" autoComplete="tel"
                placeholder={num("01712345678")} onChange={(e) => setNagadInput(cleanPhoneInput(e.target.value))} />
            </div>
            <button className="btn more-account-save" disabled={busy}
              onClick={async () => {
                if (await act("savePaymentNumbers",
                  { bkashNumber: bkashInput, nagadNumber: nagadInput, password: verifiedPw })) {
                  setEditingNumbers(false); setVerifiedPw("");
                }
              }}>
              <Icon name="check" size={18} />{t("Save bKash / Nagad numbers")}
            </button>
            <button type="button" className="more-numbers-cancel" disabled={busy}
              onClick={cancelEditNumbers}>{t("Cancel")}</button>
          </>
        )}
      </div>
      {showNumbersPw && (
        <div className="modal-backdrop" onClick={closeNumbersPw}>
          <div className="modal-card change-pw-modal" role="dialog" aria-modal="true"
            aria-label={t("Write your login password")} onClick={(e) => e.stopPropagation()}>
            <div className="modal-ico"><Icon name="shield" size={26} /></div>
            <h2 className="modal-title">{t("Write your login password")}</h2>
            <p className="modal-msg">{t("For safety, write your login password. Then you can add or change your bKash / Nagad numbers.")}</p>
            <label className="modal-label">{t("Your password")}</label>
            <input type="password" value={numbersPw} autoComplete="current-password"
              placeholder={t("Write your password")}
              onChange={(e) => setNumbersPw(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && numbersPw && !busy)
                  document.getElementById("numbers-pw-continue")?.click();
              }} />
            <div className="modal-actions">
              <button className="btn ghost" disabled={busy} onClick={closeNumbersPw}>{t("Cancel")}</button>
              <button id="numbers-pw-continue" className="btn" disabled={busy || !numbersPw}
                onClick={async () => {
                  if (await act("verifyOwnPassword", { password: numbersPw })) {
                    setVerifiedPw(numbersPw);
                    setBkashInput(savedBkash); setNagadInput(savedNagad);
                    closeNumbersPw(); setEditingNumbers(true);
                  }
                }}>{t("Continue")}</button>
            </div>
          </div>
        </div>
      )}
      <div className="more-account-menu">
        {view.me.realIsAdmin && (
          <div className={"more-account-row manager-mode-row" + (managerMode ? " on" : "")}>
            <span className="more-account-row-ico"><Icon name="shield" size={20} /></span>
            <span className="more-account-row-text">
              <b>{t("Manager mode")}</b>
              <span>{t(managerMode
                ? "On — manager options are showing"
                : "Off — simple member view")}</span>
            </span>
            <button type="button" role="switch" aria-checked={managerMode}
              aria-label={t(managerMode ? "Turn Manager mode off" : "Turn Manager mode on")}
              className={"notif-switch" + (managerMode ? " on" : "")}
              onClick={() => {
                setManagerMode(!managerMode);
                show(t(!managerMode
                  ? "Manager mode is on. Manager options are showing."
                  : "Manager mode is off. Simple member view."));
              }}>
              <span className="notif-switch-knob" />
            </button>
          </div>
        )}
        <NotificationsRow view={view} act={act} busy={busy} show={show} />
        <ThemeRow />
        <button type="button" className="more-account-row" disabled={busy}
          onClick={() => setShowChangePw(true)}>
          <span className="more-account-row-ico"><Icon name="shield" size={20} /></span>
          <span className="more-account-row-text">
            <b>{t("Change password")}</b>
            <span>{t("Change the password you use to log in")}</span>
          </span>
          <span className="more-item-chev"><Icon name="chevR" size={18} /></span>
        </button>
        <button type="button" className="more-account-row danger" disabled={busy} onClick={confirmLogout}>
          <span className="more-account-row-ico"><Icon name="logout" size={20} /></span>
          <span className="more-account-row-text"><b>{t("Log out")}</b></span>
          <span className="more-item-chev"><Icon name="chevR" size={18} /></span>
        </button>
      </div>
      {showChangePw && (
        <div className="modal-backdrop" onClick={() => setShowChangePw(false)}>
          <div className="modal-card pw-modal" role="dialog" aria-modal="true"
            aria-label={t("Change password")} onClick={(e) => e.stopPropagation()}>
            <div className="pw-modal-head">
              <span className="pw-modal-ico" aria-hidden="true"><Icon name="shield" size={23} /></span>
              <div className="pw-modal-head-text">
                <h2 className="modal-title">{t("Change password")}</h2>
                <p>{t("Password you use to log in")}</p>
              </div>
              <button type="button" className="pw-modal-close" disabled={busy}
                aria-label={t("Cancel")} onClick={() => setShowChangePw(false)}>
                <Icon name="x" size={18} />
              </button>
            </div>
            <div className="pw-form">
              <PasswordField label={t("Current password")} value={curPw} onChange={setCurPw}
                placeholder={t("Write your current password")} autoComplete="current-password" />
              <PasswordField label={t("New password")} value={newPw} onChange={setNewPw}
                placeholder={t("Make a password only you know")} autoComplete="new-password"
                hint={t("At least 6 letters or numbers. Only you should know it.")} />
              <PasswordField label={t("Write the new password again")} value={confirmPw} onChange={setConfirmPw}
                placeholder={t("Same password again")} autoComplete="new-password"
                error={confirmPw && confirmPw !== newPw ? t("The two new passwords are not the same. Please write again.") : ""} />
            </div>
            <div className="pw-modal-actions">
              <button className="btn pw-save" disabled={busy || !curPw || newPw.length < 6 || confirmPw !== newPw}
                onClick={async () => {
                  if (await act("changePassword",
                    { currentPassword: curPw, newPassword: newPw, confirm: confirmPw })) {
                    setShowChangePw(false); setCurPw(""); setNewPw(""); setConfirmPw("");
                  }
                }}>{t("Save new password")}</button>
              <button className="btn ghost pw-cancel" disabled={busy}
                onClick={() => setShowChangePw(false)}>{t("Cancel")}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function MorePage({ view, act, busy, show, go, setFlatDialog, confirmLogout, askConfirm, lang, setLang, managerMode, setManagerMode }: any) {
  const role = view.me.realIsMainAdmin ? "Main manager" : view.me.realIsAdmin ? "Manager" : "Member";
  // Dots menu for one flat in Your flats. Fixed position (from the
  // button's place on screen) so the scrolling flat list can never
  // clip it; opens upward when there is no room below.
  const [flatMenu, setFlatMenu] = useState<any>(null);
  const openFlatMenu = (e: any, f: any) => {
    if (flatMenu?.id === f.id) { setFlatMenu(null); return; }
    const r = e.currentTarget.getBoundingClientRect();
    const menuH = 64;
    const below = r.bottom + 6 + menuH <= window.innerHeight;
    setFlatMenu({
      id: f.id,
      right: Math.max(12, window.innerWidth - r.right),
      ...(below ? { top: r.bottom + 6 } : { bottom: window.innerHeight - r.top + 6 }),
    });
  };
  return (
    <div className="more-page">
      <div className="more-page-head">
        <h1>{t("More")}</h1>
        <LangToggle lang={lang} setLang={setLang} className="more" />
      </div>
      <div className="more2-profile">
        <Avatar name={view.me.name} />
        <div className="more2-profile-text">
          <b>{view.me.name}</b>
          <span>{view.me.email || view.flatName}</span>
        </div>
        <span className="more3-role-pill">{t(role)}</span>
      </div>

      <div className="more2-card more3-nav">
       <div className="more2-sections">
        {MORE_TABS.map((n) => (
          <button key={n.id} type="button" className="more2-section" onClick={() => go(n.id)}>
            <span className={`more-tile-ico tone-${n.id}`}><Icon name={n.icon} size={21} /></span>
            <b>{t(n.label)}</b>
          </button>
        ))}
       </div>
       <div className="more2-info">
        <button type="button" className="more2-info-row" onClick={() => go("help")}>
          <span className="more-tile-ico tone-help"><Icon name="book" size={19} /></span>
          <span className="more2-info-text"><b>{t("How to use")}</b><span>{t("Easy steps for everyone")}</span></span>
          <span className="more-item-chev"><Icon name="chevR" size={16} /></span>
        </button>
        <button type="button" className="more2-info-row" onClick={() => go("privacy")}>
          <span className="more-tile-ico tone-privacy"><Icon name="shield" size={19} /></span>
          <span className="more2-info-text"><b>{t("Privacy & Security")}</b><span>{t("How your information stays safe")}</span></span>
          <span className="more-item-chev"><Icon name="chevR" size={16} /></span>
        </button>
       </div>
      </div>

      <div className="more2-card more2-flats">
        <div className="more2-card-head"><b>{t("Your flats")}</b></div>
        <div className="more2-flat-list">
          {(view.myFlats ?? []).map((f: any) => (
            <div key={f.id} className={"more2-flat-row" + (f.current ? " on" : "")}>
              <button type="button" disabled={busy}
                aria-current={f.current ? "true" : undefined}
                className="more2-flat-main"
                onClick={() => { if (!f.current) act("switchFlat", { flatId: f.id }); }}>
                <span className="more-row-ico tone-flat"><Icon name="building" size={19} /></span>
                <span className="more-item-text">
                  <b>{f.name}</b>
                  <span className="more2-flat-role">{t(f.role)}
                    {f.current && <em className="more2-flat-current">{t("Current flat")}</em>}
                  </span>
                </span>
                {f.current
                  ? <span className="more-item-check"><Icon name="check" size={15} /></span>
                  : <span className="more-item-chev"><Icon name="chevR" size={16} /></span>}
              </button>
              {f.current ? (
                /* No dots button on the flat you are in now — an empty
                   spacer the same size keeps every row uniform. */
                <span className="more2-flat-dots-spacer" aria-hidden="true" />
              ) : (
              <div className="member-menu-wrap">
                <button type="button" disabled={busy} className="member-menu-btn more2-flat-dots"
                  aria-label={t("Flat options")} aria-haspopup="menu"
                  aria-expanded={flatMenu?.id === f.id}
                  onClick={(e) => openFlatMenu(e, f)}>
                  <Icon name="dots" size={18} />
                </button>
                {flatMenu?.id === f.id && (
                  <>
                    <button type="button" className="menu-catcher" aria-label={t("Close menu")}
                      onClick={() => setFlatMenu(null)} />
                    <div className="member-menu more2-flat-menu" role="menu"
                      style={{ right: flatMenu.right, top: flatMenu.top, bottom: flatMenu.bottom }}>
                      <button type="button" role="menuitem" className="danger" disabled={busy}
                          onClick={async () => {
                            setFlatMenu(null);
                            if (f.isMainAdmin) {
                              if (!managerMode) {
                                show(t("Manager mode is off. Turn on Manager mode in More first."), true);
                                return;
                              }
                              const password = await askConfirm({
                                title: t("Delete this flat?"),
                                message: t("The whole flat will be deleted for everyone: all purchases, payments and history in {name} will be gone. This cannot be undone. Your account and your other flats will stay.", { name: f.name }),
                                actionLabel: t("Delete this flat"), danger: true, icon: "trash",
                                passwordPrompt: t("Delete this flat"),
                              });
                              if (password) act("deleteFlat", { flatId: f.id, password });
                            } else {
                              const password = await askConfirm({
                                title: t("Leave this flat?"),
                                message: t("Your purchases, payments and history in {name} will be deleted, and this flat's money will be split again without you. Your account and your other flats will stay.", { name: f.name }),
                                actionLabel: t("Leave this flat"), danger: true, icon: "logout",
                                passwordPrompt: t("Write your password to leave this flat"),
                              });
                              if (password) act("leaveFlat", { flatId: f.id, password });
                            }
                          }}>
                          <Icon name={f.isMainAdmin ? "trash" : "logout"} size={17} />
                        {t(f.isMainAdmin ? "Delete this flat" : "Remove this flat")}
                      </button>
                    </div>
                  </>
                )}
              </div>
              )}
            </div>
          ))}
        </div>
        <div className="more2-flat-actions">
          <button type="button" className="more2-flat-join" disabled={busy} onClick={() => setFlatDialog("join")}>
            <Icon name="users" size={16} />{t("Join another flat")}
          </button>
          <button type="button" className="more2-flat-create" disabled={busy} onClick={() => setFlatDialog("create")}>
            <Icon name="plus" size={16} />{t("Create a new flat")}
          </button>
        </div>
      </div>

      <AccountCard view={view} act={act} busy={busy} show={show} confirmLogout={confirmLogout} managerMode={managerMode} setManagerMode={setManagerMode} />
      <p className="dev-credit">Flat Manager <span aria-hidden="true">·</span> Developed by <a href="https://shouvikdhali.vercel.app/" target="_blank" rel="noopener noreferrer"><b>Shouvik Dhali</b></a></p>
    </div>
  );
}

/* How to use + Privacy & Security: compact accordion pages from More.
   Every line is plain and true to how the app actually works. */
const HELP_ITEMS = [
  { icon: "users", title: "Join a flat or create your own",
    text: "To join, open the invite link your manager sent you, or write the invite code, and choose your name. The link and code work one time only. To start a new flat, create it and you become the main manager. One account can join many flats — switch flats from More. In More → Your flats, the dots button shows only on flats you are not in now — tap it to remove that flat. The flat you are in now has no dots button and cannot be removed, so switch to another flat first. The main manager can delete the whole flat from the same menu." },
  { icon: "receipt", title: "Add a purchase and split it",
    text: "Tap Add, write what you bought and the price. Split with all flatmates, or choose only some people. The price is split equally in whole taka, and everyone can see it. You can edit or delete your own entries." },
  { icon: "mic", title: "Add by voice",
    text: "On the Add page, tap “Say it to add” and say the item and price, like “Rice 500 taka” — Bangla and English both work, in either app language. You can say many items in one sentence, like “Rice 500, Oil 200, Eggs 150”: a list appears, remove any wrong item, then tap Add all. Voice only fills the list — nothing is added until you check and tap Add. On iPhone, tap the same button and speak: it records for a few seconds and writes it down for you." },
  { icon: "camera", title: "Add from a receipt photo",
    text: "On the Add page, tap “Receipt” and take a photo of the shop receipt or your handwritten list, or choose one from your gallery. Bangla and English both work. With internet, the photo is sent to an AI service that reads the items and prices; without internet, the app reads it on your phone. The photo is not saved. A list appears: fix or remove any wrong item, then tap Add all. Each person can read one receipt photo a day." },
  { icon: "download", title: "Monthly PDF report",
    text: "Open Monthly, choose the month, and tap “Download PDF report”. Then choose “Save as PDF”. The report has the month total, each person's paid, share and balance, who will pay whom, and the full purchase list." },
  { icon: "swap", title: "Pay due money and confirm",
    text: "Home and Due show who will pay whom. Due is counted directly between two people: if you owe someone and later they owe you a share, the two amounts cancel first. Tap Pay, write the amount, and tap “I paid”. You can also write a comment — how or when you paid, or the TrxID — and the receiver will see it when confirming. The money is finished only when the receiver taps “I got the money”. You can pay a part now and the rest later, or pay more than the due: after the receiver confirms, the extra stays as advance, so your next due to that person is less by that amount." },
  { icon: "bell", title: "Remind about due money",
    text: "If someone will pay you, tap Remind on that line. They get one notification on their phone. Paid already and waiting? Tap Remind on that waiting payment, and the receiver gets a notification to confirm. Turn notifications on in More → Your account so flatmates can remind you too." },
  { icon: "wallet", title: "Pay with bKash or Nagad",
    text: "Save your bKash / Nagad number in More → Your account. When you pay, tap “Copy number & open bKash/Nagad”, then use Send Money only — not Payment, not Cash Out. Come back and tap “I paid”." },
  { icon: "shield", title: "Manager mode",
    text: "Managers normally see the simple member view. Turn Manager mode on in More → Your account to see the invite code, manage flatmates, and use backup. Turn it off again for normal daily use." },
  { icon: "download", title: "Backup your flat",
    text: "A manager with Manager mode on can download a backup from Members and keep the file safe. Later, Restore from backup brings the purchases, payments and history back." },
] as const;
const PRIVACY_ITEMS = [
  { icon: "lock", title: "Your password is protected",
    text: "Your password is saved only in a protected (hashed) form. Nobody can see your real password — not flatmates, not the manager. If you forget it, a manager can give you a one-time code to set a new one." },
  { icon: "building", title: "Every flat is separate",
    text: "Only the members of a flat can see that flat's purchases, dues and history. People in other flats cannot see your flat, and logged-out visitors see no flat information." },
  { icon: "users", title: "Invite link and code work one time",
    text: "Each invite link and code can be used by one person only. After someone joins, a new code and link are made automatically. Share them only with the flatmate who will join." },
  { icon: "wallet", title: "bKash / Nagad numbers",
    text: "In More, your saved number is shown hidden (017••••678); the full number appears only after your login password. Your flatmates see the full number only when they pay you. Nobody else can see it, and numbers are never put in a backup file." },
  { icon: "bell", title: "Only manual reminders",
    text: "There are two notifications, both manual only: the due-money reminder, and the payment-confirmation reminder when a payer taps Remind on a waiting payment. Nothing is sent automatically for purchases or payments. You can turn notifications off any time in More → Your account." },
  { icon: "history", title: "History is kept for 2 months",
    text: "History shows who did what in the last 2 months. Older history is removed automatically, a little at a time. Your purchases, payments and balances are not removed by this." },
  { icon: "camera", title: "Receipt photos",
    text: "When you add from a receipt photo and you have internet, the small photo is sent to an AI service to read the items and prices, then only the list comes back. The app does not save the photo. Without internet, the photo is read on your phone only." },
  { icon: "mic", title: "Voice recordings",
    text: "On Android, voice is heard by your browser. On iPhone, the app records a few seconds and sends only that short recording to a voice service to write it down. The app does not save the recording." },
  { icon: "download", title: "Backup files",
    text: "A backup file has the flat's purchases, payments and history, so keep it safe. It never has passwords, bKash / Nagad numbers, or the invite code." },
] as const;

function InfoPage({ kind, go, onBack, onReplayTour }: any) {
  const help = kind === "help";
  const items = help ? HELP_ITEMS : PRIVACY_ITEMS;
  const [open, setOpen] = useState(0);
  return (
    <div className="info-page">
      <div className="info-head">
        <button type="button" className="info-back" aria-label={t("Back to More")}
          onClick={() => (onBack ? onBack() : go("more"))}><Icon name="chevL" size={20} /></button>
        <div className="info-head-text">
          <h1>{t(help ? "How to use" : "Privacy & Security")}</h1>
          <p>{t(help ? "Easy steps for everyone" : "How your information stays safe")}</p>
        </div>
      </div>
      <div className={"info-hero" + (help ? "" : " privacy")}>
        <span className="info-hero-ico"><Icon name={help ? "book" : "shield"} size={24} /></span>
        <p>{t(help
          ? "Flat Manager keeps your flat money clear. Tap a topic to see the easy steps."
          : "Your flat money is private. Here is how Flat Manager keeps it safe, in easy words.")}</p>
      </div>
      <div className="info-card">
        {items.map((item, i) => {
          const isOpen = open === i;
          return (
            <div key={item.title} className={"info-item" + (isOpen ? " open" : "")}>
              <button type="button" className="info-item-head" aria-expanded={isOpen}
                onClick={() => setOpen(isOpen ? -1 : i)}>
                <span className="info-item-ico"><Icon name={item.icon} size={18} /></span>
                <b>{t(item.title)}</b>
                <span className="info-chev"><Icon name="chevD" size={17} /></span>
              </button>
              {isOpen && <p className="info-item-text">{t(item.text)}</p>}
            </div>
          );
        })}
      </div>
      {help && onReplayTour && (
        <button type="button" className="btn info-tour-btn" onClick={onReplayTour}>
          <Icon name="play" size={17} />{t("Show the guide tour again")}
        </button>
      )}
      <p className="info-foot">{t(help
        ? "Still confused? Ask your flat manager — they can show you in one minute."
        : "Keep your password and invite code to yourself, and your flat stays safe.")}</p>
    </div>
  );
}

function Home({ view, name, goPay, act, busy, askConfirm }: any) {
  const me = view.members.find((m: any) => m.id === view.me.id);
  const waitingForMe = view.payments.filter((p: any) => p.status === "waiting" && (p.toId === view.me.id || view.me.isAdmin));
  const waitingByMe = view.payments.filter((p: any) => p.status === "waiting" && p.fromId === view.me.id);
  const myDues = view.dues.filter((d: any) => d.fromId === view.me.id);
  return (
    <>
      <PageHead title={t("Hello, {name}", { name: view.me.name })} sub={t("Here is your flat money today.")} />
      <div className="grid">
        <div className="card stat hero">
          <div className="stat-top"><span className="stat-ico"><Icon name="wallet" size={19} /></span><span className="muted">{t("Flat total spent (all time)")}</span></div>
          <div className="big">{money(view.flatTotalSpentCents ?? flatTotalFor(view.expenses, view.me.id))}</div>
          <div className="stat-note">{t("Your total spent {amount}. Only purchases you are part of.", { amount: money(view.myTotalSpentCents ?? shareTotal(view.expenses, view.me.id)) })}</div>
        </div>
        <div className="card stat">
          <div className="stat-top"><span className="stat-ico"><Icon name="scale" size={19} /></span><span className="muted">{t("Your money")}</span></div>
          <div className="big"><BalanceText cents={me?.balanceCents ?? 0} /></div>
          <div className="stat-note">{t((me?.balanceCents ?? 0) < 0 ? "Pay from the Due money section." : (me?.balanceCents ?? 0) > 0 ? "Your flatmates will pay you back." : "You are fully settled.")}</div>
        </div>
        <div className="card stat">
          <div className="stat-top"><span className="stat-ico"><Icon name="users" size={19} /></span><span className="muted">{t("Flatmates")}</span></div>
          <div className="big">{num(view.members.filter((m: any) => m.active).length)}</div>
          <div className="stat-note">{t("Every purchase is split equally.")}</div>
        </div>
      </div>
      {(waitingForMe.length > 0 || waitingByMe.length > 0) && (
        <div className="card attn compact">
          <div className="attn-head">
            <h2>{t(waitingForMe.length > 0 ? "Please confirm" : "Waiting for confirmation")}</h2>
          </div>
          {waitingByMe.map((p: any) => (
            <div className="attn-row" key={p.id}>
              <Avatar name={name(p.toId)} small />
              <div className="attn-main">
                <b>{t("You paid {to} {amount}", { to: name(p.toId), amount: money(p.amountCents) })}</b>
                <span>{t("Waiting for {name}", { name: name(p.toId) })} · {fmtTime(p.createdAt)}</span>
                {p.note && <span className="payment-comment"><Icon name="message" size={14} /><span><b>{t("Comment")}:</b> {num(p.note)}</span></span>}
              </div>
              <div className="attn-actions">
                {!!view.pushPublicKey && (
                  <ConfirmRemindButton view={view} payment={p} receiverName={name(p.toId)}
                    act={act} busy={busy} className="btn attn-btn due-remind confirm-remind" />
                )}
              </div>
            </div>
          ))}
          {waitingForMe.map((p: any) => (
            <div className="attn-row" key={p.id}>
              <Avatar name={name(p.fromId)} small />
              <div className="attn-main">
                <b>{p.toId === view.me.id ? t("{from} paid you {amount}", { from: name(p.fromId), amount: money(p.amountCents) }) : t("{from} paid {to} {amount}", { from: name(p.fromId), to: name(p.toId), amount: money(p.amountCents) })}</b>
                <span>{t(p.method === "bkash" ? "bKash" : p.method === "nagad" ? "Nagad" : "Cash")} · {fmtTime(p.createdAt)}</span>
                {p.note && <span className="payment-comment"><Icon name="message" size={14} /><span><b>{t("Comment")}:</b> {num(p.note)}</span></span>}
              </div>
              <div className="attn-actions">
                <button className="btn attn-btn" disabled={busy}
                  aria-label={t("I got the money from {name}", { name: name(p.fromId) })}
                  onClick={() => act("decidePayment", { id: p.id, confirm: true })}>{t("I got the money")}</button>
                <button className="btn danger-ghost attn-btn" disabled={busy}
                  aria-label={t("I did not get the money from {name}", { name: name(p.fromId) })}
                  title={t("I did not get the money")}
                  onClick={async () => { if (await askConfirm({ title: t("You did not get the money?"), message: t("The due will stay. The other person can pay again."), actionLabel: t("Yes, I did not get it"), danger: true })) act("decidePayment", { id: p.id, confirm: false }); }}>
                  {t("I did not get it")}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="card who-pay-card" data-tour="who-pay">
        <div className="card-head who-pay-head">
          <span className="who-pay-ico" aria-hidden="true"><Icon name="swap" size={20} /></span>
          <h2>{t("Who will pay whom")}</h2>
        </div>
        {view.dues.length === 0 && <Empty icon="check" title={t("All settled")} text={t("Nobody has any due. Great — the flat money is fully clear.")} />}
        {[...myDues, ...view.dues.filter((d: any) => d.fromId !== view.me.id)].map((d: any, i: number) => (
          <DueRow key={i} view={view} name={name} line={d} goPay={goPay} act={act} busy={busy} />
        ))}
      </div>
      <div className="card everyone-card">
        <div className="card-head everyone-head">
          <span className="who-pay-ico" aria-hidden="true"><Icon name="users" size={20} /></span>
          <div><h2>{t("Everyone")}</h2>
          <p className="sub">{t("Each flatmate's money right now.")}</p></div>
        </div>
        {view.members.filter((m: any) => m.active).map((m: any) => (
          <div className="member-row" key={m.id}>
            <Avatar name={m.name} />
            <div className="member-row-id">
              <b className="member-row-name">{m.name}</b>
              {(m.isMainAdmin || m.isAdmin) && (
                <span className="member-row-sub">
                  <span className="pill admin">{t(m.isMainAdmin ? "Main manager" : "Manager")}</span>
                </span>
              )}
            </div>
            <div className="member-row-money"><BalanceText cents={m.balanceCents} /></div>
          </div>
        ))}
      </div>
    </>
  );
}

/* Live countdown from a server cooldown end (due + confirm
   reminders share this): ticks each second, BN digits, serverNow
   corrects the phone clock. */
function useCountdown(view: any, until?: string) {
  const offsetRef = useRef<number | null>(null);
  if (offsetRef.current === null)
    offsetRef.current = view.serverNow
      ? new Date(view.serverNow).getTime() - Date.now() : 0;
  const clockOffset = offsetRef.current;
  const [nowTick, setNowTick] = useState(() => Date.now());
  const remainMs = until ? new Date(until).getTime() - (nowTick + clockOffset) : 0;
  useEffect(() => {
    if (!until || remainMs <= 0) return;
    const id = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [until, remainMs > 0]);
  const total = Math.max(0, Math.ceil(remainMs / 1000));
  const text = num(`${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`);
  return { cooling: remainMs > 0, text };
}

/* Cooling Remind button content: label says what the countdown is
   for ("আবার মনে করান / Remind again"), time below it — a bare
   ৫৯:০৯ alone left users guessing. Two compact lines fit the
   action column; aria/title carry the full sentence. */
function RemindAgainContent({ text }: any) {
  return (
    <>
      <span className="remind-again-label">{t("Remind again")}</span>
      <span className="remind-countdown-time">
        <Icon name="clock" size={12} />{text}
      </span>
    </>
  );
}

/* Payer's Remind on a waiting payment: receiver gets a push to
   confirm. Same 1-hour countdown as the due Remind. */
function ConfirmRemindButton({ view, payment, receiverName, act, busy, className }: any) {
  const until = (view.confirmCooldowns ?? [])
    .find((r: any) => r.paymentId === payment.id)?.until;
  const { cooling, text } = useCountdown(view, until);
  const label = cooling
    ? t("You can remind {name} again in {time}", { name: receiverName, time: text })
    : t("Remind {name} to confirm the payment", { name: receiverName });
  return (
    <button type="button"
      className={(className ?? "btn small due-pay due-remind") + (cooling ? " cooling" : "")}
      disabled={busy || cooling} aria-label={label} title={label}
      onClick={() => act("remindConfirm", { paymentId: payment.id })}>
      {cooling ? <RemindAgainContent text={text} />
        : <><Icon name="bell" size={15} /><span>{t("Remind")}</span></>}
    </button>
  );
}

function DueRow({ view, name, line, goPay, act, busy }: any) {
  const waitingList = view.payments.filter((p: any) => p.status === "waiting" && p.fromId === line.fromId && p.toId === line.toId);
  const waiting = waitingOf(view, line);
  const payable = payableOf(view, line);
  const mine = line.fromId === view.me.id;
  // I am owed this money: I can send one manual reminder push to the
  // debtor (the only notification in the app). Hidden until push is
  // configured on the server (pushPublicKey present).
  const canRemind = line.toId === view.me.id && !mine && !!view.pushPublicKey && !!act;
  // Live countdown after a reminder: server gives the cooldown end
  // per pair, so refresh / another device shows the same time.
  const cooldownUntil = (view.remindCooldowns ?? [])
    .find((r: any) => r.debtorMemberId === line.fromId)?.until;
  const cd = useCountdown(view, cooldownUntil);
  const cooling = canRemind && cd.cooling;
  const countdown = cd.text;
  // A manager who is also the receiver gets Remind, not Pay: paying
  // yourself on the debtor's behalf is the rare case (still possible
  // from Record a payment below).
  const canPay = mine || (view.me.isAdmin && !canRemind);
  const from = name(line.fromId); const to = name(line.toId);
  const waitingFull = waiting > 0
    ? t("Waiting for {name} to confirm {amount}", { name: to, amount: money(waiting) })
      + (waitingList.length > 1 ? t(" · {count} payments", { count: waitingList.length }) : "")
      + (payable > 0
        ? (mine ? t(" · Still to pay {amount}", { amount: money(payable) })
          : t(" · {name} still to pay {amount}", { name: from, amount: money(payable) }))
        : waiting > line.amountCents
        ? t(" · {amount} extra advance waiting.", { amount: money(waiting - line.amountCents) })
        : (mine ? t(" · All your due is waiting.")
          : t(" · All of {name}'s due is waiting.", { name: from })))
    : "";
  /* One horizontal line, always: avatars | names | waiting pill |
     amount | Pay. The names are the only flexible part — both names
     shrink with an ellipsis — so the pill can never drop below. */
  return (
    <div className={`due-row compact${waiting > 0 ? " has-waiting" : ""}`}>
      <span className="due-avatars" aria-hidden="true">
        <Avatar name={from} small />
        <span className="due-arrow"><Icon name="arrow" size={13} /></span>
        <Avatar name={to} small />
      </span>
      <b className="due-names" title={t("{from} will pay {to}", { from, to })}>
        <span className="due-name">{from}</span>
        <span className="due-name-arrow" aria-hidden="true">→</span>
        <span className="due-name">{to}</span>
      </b>
      {waiting > 0
        ? (
          <span className="pill wait due-wait-pill" title={waitingFull} aria-label={waitingFull}>
            <Icon name="clock" size={11} />{t("Waiting {amount}", { amount: money(waiting) })}
          </span>
        )
        : <span className="due-kind">{t(mine ? "Your due" : line.toId === view.me.id ? "You get this" : "Flat due")}</span>}
      <div className="due-amount">{money(line.amountCents)}</div>
      {canRemind
        ? <button type="button"
            className={"btn small due-pay due-remind" + (cooling ? " cooling" : "")}
            disabled={busy || cooling}
            aria-label={cooling
              ? t("You can remind {name} again in {time}", { name: from, time: countdown })
              : t("Remind {name} about the due money", { name: from })}
            title={cooling
              ? t("You can remind {name} again in {time}", { name: from, time: countdown })
              : t("Remind {name} about the due money", { name: from })}
            onClick={() => act("remindDue", { targetId: line.fromId })}>
            {cooling ? <RemindAgainContent text={countdown} />
              : <><Icon name="bell" size={15} /><span>{t("Remind")}</span></>}
          </button>
        : canPay
        ? (payable > 0
          ? <button className="btn small due-pay" onClick={() => goPay(line)}>{t("Pay")}</button>
          : <button className="btn small due-pay" disabled title={waitingFull} aria-label={waitingFull}>{t("Waiting")}</button>)
        : <span className="due-pay-spacer" aria-hidden="true" />}
    </div>
  );
}

/* Split between: All flatmates (normal, no extra taps) or Choose people. */
function SplitChooser({ members, mode, setMode, selected, setSelected, payerId, compact, hideLabel }: any) {
  const toggle = (id: string) => {
    if (selected.includes(id)) {
      if (selected.length === 1) return; // at least one person
      setSelected(selected.filter((x: string) => x !== id));
    } else setSelected([...selected, id]);
  };
  return (
    <>
      <div className={(compact ? "split-compact-row" : "") + (hideLabel ? " split-no-label" : "")}>
      {!hideLabel && <label>{t("Split between")}</label>}
      <div className="date-quick split-mode" role="group" aria-label={t("Split between")}>
        <button type="button" className={mode === "all" ? "on" : ""} onClick={() => setMode("all")}>
          {t("All flatmates")}
        </button>
        <button type="button" className={mode === "choose" ? "on" : ""}
          onClick={() => {
            setMode("choose");
            if (!selected.includes(payerId)) setSelected([payerId, ...selected]);
          }}>
          {t("Choose people")}
        </button>
      </div>
      </div>
      {mode === "choose" && (
        <>
          <div className="people-chips" role="group" aria-label={t("Choose people for the split")}>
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
            {t(selected.length === 1
              ? "Only one person pays for this. Tap a name to add more people."
              : "Tap a name to add or remove that person.")}
          </p>
        </>
      )}
    </>
  );
}

/* Receipt / handwritten-note reading: Groq Vision AI ONLY when
   online (server route /api/receipt-vision, photo never stored) —
   no OCR download, run, wait or price merge on the online path
   (2026-12-31: OCR cross-check introduced its own errors).
   On-device OCR is only the offline / no-Groq-key clean rescue.
   OCR (tesseract.js, loaded only when
   first used — library + worker + core + eng/ben data are several
   MB; the service worker caches them after the first time).
   Self-hosted from our own origin (/ocr/, copied from node_modules
   at build time by scripts/copy-ocr.mjs): the user's phone network
   could not reach any CDN (2026-12-31), so no external host is
   involved at all. Multi-pass reading: printed receipt first
   (eng+ben), then preprocessed Bangla passes for handwriting. */
const OCR_BASE = "/ocr";
const withTimeout = <T,>(p: Promise<T>, ms: number, label: string): Promise<T> =>
  Promise.race([p, new Promise<T>((_, rej) =>
    setTimeout(() => rej(new Error("timeout:" + label)), ms))]);

function loadOcrLib(): Promise<any> {
  if ((window as any).Tesseract) return Promise.resolve((window as any).Tesseract);
  return withTimeout(new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = OCR_BASE + "/tesseract.min.js";
    s.onload = () => (window as any).Tesseract
      ? resolve((window as any).Tesseract) : reject(new Error("ocr load"));
    s.onerror = () => reject(new Error("ocr load"));
    document.head.appendChild(s);
  }), 30000, "download");
}

/* Create a worker from same-origin assets. onStage("download")
   fires while files are coming down. First use downloads ~6 MB
   (core + eng/ben data) from our own site; after that the service
   worker serves them from cache, even offline. */
async function createOcrWorker(
  langs: string, onStage: (s: string) => void, logger: (m: any) => void,
): Promise<any> {
  onStage("download");
  const Tesseract = await loadOcrLib();
  return withTimeout(Tesseract.createWorker(langs, 1, {
    workerPath: OCR_BASE + "/worker.min.js",
    // Directory: the worker picks simd / non-simd LSTM core itself.
    corePath: OCR_BASE,
    // Explicit langPath is used as-is: /ocr/eng.traineddata.gz etc.
    langPath: OCR_BASE, cacheMethod: "none", logger,
  }), 120000, "worker");
}

/* Prepare the picked photo FIRST (2026-12-31: a 2.5 MB camera
   photo failed on the user's phone while smaller ones worked —
   full-size decode + several big canvases + two workers ran the
   phone out of memory). Dimensions are sniffed from the file
   header so createImageBitmap can resize DURING decode and never
   hold the full bitmap. Later the same day a CamScanner image
   read fine with Groq Vision but a raw camera photo did not:
   raw photos carry EXIF rotation (sideways pixels the model
   never sees corrected), so orientation is baked into the
   pixels here, and the vision image is up to 1600px at JPEG
   q0.85 toward ~500 KB like a CamScanner file (the MB was
   never the problem — tiny grey writing in a big page was;
   the scan-crop second reading below fixes that). Already-
   upright small images
   (CamScanner, PNG notes) keep their original bytes. */
function sniffImageSize(buf: Uint8Array): { w: number; h: number } | null {
  try {
    const u16 = (i: number) => (buf[i] << 8) | buf[i + 1];
    const u32 = (i: number) =>
      ((buf[i] << 24) | (buf[i + 1] << 16) | (buf[i + 2] << 8) | buf[i + 3]) >>> 0;
    // PNG: IHDR width/height at bytes 16..24.
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf.length > 24)
      return { w: u32(16), h: u32(20) };
    // JPEG: walk segments to a Start-Of-Frame marker.
    if (buf[0] === 0xff && buf[1] === 0xd8) {
      let i = 2;
      while (i + 9 < buf.length) {
        if (buf[i] !== 0xff) { i++; continue; }
        const marker = buf[i + 1];
        if (marker >= 0xc0 && marker <= 0xcf
            && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
          return { w: u16(i + 7), h: u16(i + 5) };
        i += 2 + u16(i + 2);
      }
    }
    // WebP lossy (VP8 ): 14-bit dims at bytes 26..30.
    if (buf.length > 30 && String.fromCharCode(...buf.slice(0, 4)) === "RIFF"
        && String.fromCharCode(...buf.slice(8, 12)) === "WEBP"
        && String.fromCharCode(...buf.slice(12, 16)) === "VP8 ")
      return { w: u16(26) & 0x3fff, h: u16(28) & 0x3fff };
  } catch { /* fall through to plain decode */ }
  return null;
}

async function shrinkPhoto(file: File, opts?: {
  /* HEIC-converted JPEGs carry no EXIF: the caller passes the
     rotation parsed from the original HEIC so it gets baked in
     here, and forces re-encode so a small converted photo can
     never bypass rotation via keepOriginalPhoto. */
  orientationOverride?: number; forceReencode?: boolean;
}): Promise<Blob> {
  // One header read serves both dimension sniffing and EXIF.
  const head = new Uint8Array(
    await file.slice(0, 262144).arrayBuffer().catch(() => new ArrayBuffer(0)));
  const size = sniffImageSize(head);
  const orientation = opts?.orientationOverride ?? exifOrientation(head);
  // Already upright and small (CamScanner, PNG note): keep the
  // original bytes — re-encoding only loses quality.
  if (!opts?.forceReencode && size && keepOriginalPhoto({
    w: size.w, h: size.h, size: file.size,
    type: file.type, orientation,
  })) return file;
  const upright = size ? orientedSize(size.w, size.h, orientation) : null;
  let bmp: ImageBitmap | null = null;
  /* Resize DURING decode so the full bitmap is never held —
     except for sideways (orientation 5-8) photos, where resize
     dims vs rotation order differs per browser and can squish
     the image; those decode full-size once, get checked, and
     are closed right after the canvas draw. */
  if (upright && orientation < 5
      && Math.max(upright.w, upright.h) > VISION_MAX_PX) {
    const fit = fitSize(upright.w, upright.h, VISION_MAX_PX);
    try {
      bmp = await createImageBitmap(file, {
        resizeWidth: fit.w, resizeHeight: fit.h,
        resizeQuality: "high", imageOrientation: "from-image",
      } as ImageBitmapOptions);
    } catch { bmp = null; }
  }
  if (!bmp) {
    try {
      bmp = await createImageBitmap(file,
        { imageOrientation: "from-image" } as ImageBitmapOptions);
    } catch {
      try { bmp = await createImageBitmap(file); } catch { bmp = null; }
    }
  }
  if (!bmp) {
    /* createImageBitmap fails on some phone camera files
       (HEIC, huge progressive JPEG) that <img> decodes fine.
       Last resort: return the original bytes — vision can
       still try; never dead-end with "could not read". */
    try {
      const url = URL.createObjectURL(file);
      const img = new Image();
      await new Promise((res, rej) => {
        img.onload = res; img.onerror = rej; img.src = url;
      });
      bmp = await createImageBitmap(img);
      URL.revokeObjectURL(url);
    } catch { return file; }
  }
  try {
    /* If the browser ignored EXIF (bitmap aspect still matches
       the sensor, not the upright size), rotate manually:
       orientation 6/5 = turn 90° clockwise to display,
       8/7 = 90° counter-clockwise. Mirroring (2/4/5/7) is
       ignored — vanishingly rare in camera photos. */
    const manualRotate = orientation >= 5 && size != null
      && size.w !== size.h
      && (bmp.width > bmp.height) === (size.w > size.h);
    const dispW = manualRotate ? bmp.height : bmp.width;
    const dispH = manualRotate ? bmp.width : bmp.height;
    const fit = fitSize(dispW, dispH, VISION_MAX_PX);
    const canvas = document.createElement("canvas");
    canvas.width = fit.w; canvas.height = fit.h;
    const cx = canvas.getContext("2d")!;
    cx.fillStyle = "#fff"; cx.fillRect(0, 0, fit.w, fit.h);
    if (manualRotate) {
      cx.translate(fit.w / 2, fit.h / 2);
      cx.rotate(orientation === 6 || orientation === 5
        ? Math.PI / 2 : -Math.PI / 2);
      cx.drawImage(bmp, -fit.h / 2, -fit.w / 2, fit.h, fit.w);
    } else {
      cx.drawImage(bmp, 0, 0, fit.w, fit.h);
    }
    bmp.close?.();
    // q0.85 toward ~500 KB (CamScanner-sized); step down only
    // while above target, so detail is kept when it is cheap.
    let blob: Blob | null = null;
    for (const q of VISION_QUALITY_LADDER) {
      blob = await new Promise<Blob | null>((res) =>
        canvas.toBlob(res, "image/jpeg", q));
      if (blob && blob.size <= VISION_TARGET_BYTES) break;
    }
    canvas.width = 0; canvas.height = 0; // free the pixels now
    return blob ?? file;
  } finally { bmp.close?.(); }
}

/* HEIC camera photo the browser cannot decode (Android
   Chrome — confirmed on the user's phone 2026-12-31: the raw
   camera photo was HEIC, the CamScanner copy was JPG, which
   is why only the scan worked). Convert to JPEG in the app
   with heic2any (libheif), loaded ONLY when a HEIC photo is
   actually picked and native decode already failed — its
   ~1.3 MB chunk never touches the normal bundle, and the
   service worker caches it after first use like other
   /_next/static assets. The converted JPEG then goes through
   the normal shrink/scan/vision flow. Throws on failure so
   the caller can keep the clear HEIC message. */
async function convertHeicToJpeg(file: File): Promise<File> {
  const mod: any = await withTimeout(import("heic2any"), 60000, "heic-load");
  const heic2any = mod?.default ?? mod;
  /* Full resolution (heic2any never downscales) at q0.95: this
     JPEG is shrunk/re-encoded immediately after, and converting
     at 0.9 first double-compressed the handwriting. Rotation is
     NOT in the output EXIF — the caller bakes it in shrinkPhoto
     from the original HEIC's EXIF/irot. */
  const out = await withTimeout(
    heic2any({ blob: file, toType: "image/jpeg",
      quality: HEIC_CONVERT_QUALITY }),
    120000, "heic-convert");
  const blob = Array.isArray(out) ? out[0] : out;
  if (!blob || !blob.size) throw new Error("heic convert empty");
  const name = (file.name || "receipt.heic").replace(/\.(heic|heif)$/i, "") + ".jpg";
  return new File([blob], name, { type: "image/jpeg" });
}

/* Preprocess for handwriting: crop to the ink, grayscale, contrast
   stretch, upscale, white pad. Variants are made ONE at a time
   (makeGray/makeThresh/makeBig) and each canvas is freed after
   use, so a weak phone never holds gray+thresh+big at once.
   Input is the already-shrunk photo. Printed receipts use the
   shrunk photo untouched (pass 1). */
type Preprocessed = {
  makeGray: () => Promise<Blob>;
  makeThresh: () => Promise<Blob>;
  makeBig: () => Promise<Blob>;
  /* CamScanner-like version for Groq Vision (the best single
     image when writing is small in the page): auto-cropped
     to the writing band,
     grayscale (colour cast gone), levels-stretched so paper
     is white, sharpened, JPEG q0.85 ~300-500 KB. Raw camera
     photos are shadowed/low-contrast with the writing small
     in a big page, where a scan is clean black on white. */
  makeScan: () => Promise<Blob>;
  /* COLOR crop of the writing band, upscaled, NO grayscale/
     levels/binarise — the primary vision image (the scan
     treatment garbled names / dropped items, 2026-12-31).
     Decodes the shrunk photo again on demand so no second
     full canvas is held. */
  makeColorCrop: () => Promise<Blob>;
  /* Writing-band size / contrast / sharpness of the original
     photo: a far, dark or blurred photo still gets both
     readings tried and any items shown editable, with a
     check-carefully note under them; the closer-photo
     warning stands alone only when zero items were found. */
  quality: PhotoQuality;
  /* Scan-crop area as a fraction of the frame: writing small
     in a big page (< 0.75) means the scan crop is the best
     single image to send; a full-page receipt sends the
     original. */
  scanAreaFraction: number;
  dispose: () => void;
};
async function preparePhoto(photo: Blob): Promise<Preprocessed | null> {
  try {
    const bmp = await createImageBitmap(photo);
    const origW = bmp.width, origH = bmp.height;
    // Handwriting reads better a little bigger; cap the canvas.
    const scale = Math.min(1.6, 1600 / Math.max(bmp.width, bmp.height));
    const W = Math.round(bmp.width * scale), H = Math.round(bmp.height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = W; canvas.height = H;
    const cx = canvas.getContext("2d", { willReadFrequently: true })!;
    cx.fillStyle = "#fff"; cx.fillRect(0, 0, W, H);
    cx.drawImage(bmp, 0, 0, W, H);
    bmp.close?.();
    const img = cx.getImageData(0, 0, W, H);
    const d = img.data;
    // Grayscale first, then an adaptive ink threshold (Otsu):
    // a fixed cut missed faint pencil on grey paper and counted
    // shadows as writing. Border ignored for ink counts.
    const hist0 = new Array(256).fill(0);
    for (let i = 0; i < d.length; i += 4) {
      const g = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
      d[i] = d[i + 1] = d[i + 2] = g;
      hist0[g]++;
    }
    const inkCut = inkThreshold(hist0);
    const rowInk = new Array(H).fill(0);
    const bx = Math.round(W * 0.02), by = Math.round(H * 0.02);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (d[(y * W + x) * 4] < inkCut
          && x > bx && x < W - bx && y > by && y < H - by) rowInk[y]++;
    }
    // Writing rows/cols have real ink density, not a stray shadow.
    // Handwritten notes sit in one band; printed Day/Date headers
    // above them confuse OCR, so crop to the densest ink band
    // (groups of ink rows separated by blank gaps).
    let minX = W, minY = H, maxX = 0, maxY = 0;
    const inkRow = (y: number) => rowInk[y] > Math.max(4, W * 0.004);
    const groups: { top: number; bottom: number; ink: number }[] = [];
    for (let y = 0; y < H; y++) {
      if (inkRow(y)) {
        const g = groups[groups.length - 1];
        if (g && y - g.bottom <= H * 0.05) { g.bottom = y; g.ink += rowInk[y]; }
        else groups.push({ top: y, bottom: y, ink: rowInk[y] });
      }
    }
    /* Span every usable group below a separated top header —
       densest-group-only cropped long receipts / far-apart
       lines down to one group and lost the rest. */
    const band = writingBand(groups, H);
    if (band) { minY = band.top; maxY = band.bottom; }
    /* Column bounds from the writing band ONLY: the printed
       Day/Date header lines span the full page width and used
       to stretch the crop back to the whole page, leaving the
       writing small again. */
    if (band) {
      const colInk = new Array(W).fill(0);
      for (let y = band.top; y <= band.bottom; y++)
        for (let x = bx; x < W - bx; x++)
          if (d[(y * W + x) * 4] < inkCut) colInk[x]++;
      for (let x = 0; x < W; x++)
        if (colInk[x] > Math.max(3, (band.bottom - band.top) * 0.01)) {
          if (x < minX) minX = x; if (x > maxX) maxX = x;
        }
    }
    /* Photo quality from the ORIGINAL grayscale (before the
       stretch below hides low contrast): how much of the frame
       the writing fills, ink-vs-paper contrast, and a Laplacian
       sharpness estimate inside the writing band. */
    const pct0 = (q: number) => {
      let acc = 0; const target = W * H * q;
      for (let v = 0; v < 256; v++) { acc += hist0[v]; if (acc >= target) return v; }
      return 255;
    };
    let inkSum = 0, inkN = 0;
    for (let i = 0; i < d.length; i += 16)
      if (d[i] < inkCut) { inkSum += d[i]; inkN++; }
    const contrast = Math.max(0, pct0(0.9) - (inkN ? inkSum / inkN : pct0(0.9)));
    const bandOk = maxX > minX && maxY > minY;
    let lapSum = 0, lapN = 0;
    const ly0 = bandOk ? Math.max(1, minY) : 1;
    const ly1 = bandOk ? Math.min(H - 2, maxY) : H - 2;
    const lx0 = bandOk ? Math.max(1, minX) : 1;
    const lx1 = bandOk ? Math.min(W - 2, maxX) : W - 2;
    for (let y = ly0; y <= ly1; y += 2)
      for (let x = lx0; x <= lx1; x += 2) {
        const i = (y * W + x) * 4;
        lapSum += Math.abs(4 * d[i] - d[i - 4] - d[i + 4]
          - d[i - W * 4] - d[i + W * 4]);
        lapN++;
      }
    const quality = assessPhotoQuality({
      bandFraction: bandOk
        ? ((maxX - minX) * (maxY - minY)) / (W * H) : 0,
      bandHeightFraction: bandOk ? (maxY - minY) / H : 0,
      contrast,
      sharpness: lapN ? (lapSum / lapN) / Math.max(1, contrast) : 0,
    });
    // Contrast stretch by percentiles: dark ink -> 0, paper -> 255.
    const hist = new Array(256).fill(0);
    for (let i = 0; i < d.length; i += 4) hist[Math.round(d[i])]++;
    const pct = (q: number) => {
      let acc = 0; const target = W * H * q;
      for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= target) return v; }
      return 255;
    };
    const lo = pct(0.001), hi = Math.max(lo + 30, pct(0.999));
    for (let i = 0; i < d.length; i += 4) {
      const v = Math.max(0, Math.min(255, (d[i] - lo) * 255 / (hi - lo)));
      d[i] = d[i + 1] = d[i + 2] = v;
    }
    cx.putImageData(img, 0, 0);
    // crop to ink (+ margin) when the writing is only part of the photo
    let sx = 0, sy = 0, sw = W, sh = H;
    if (maxX > minX && maxY > minY) {
      const mx = (maxX - minX) * 0.08 + 20, my = (maxY - minY) * 0.12 + 20;
      sx = Math.max(0, minX - mx); sy = Math.max(0, minY - my);
      sw = Math.min(W - sx, maxX - minX + mx * 2);
      sh = Math.min(H - sy, maxY - minY + my * 2);
      if (sw < W * 0.25 || sh < H * 0.08) { sx = 0; sy = 0; sw = W; sh = H; }
    }
    const scanBox = scanCropBox(W, H,
      maxX > minX && maxY > minY ? { minX, minY, maxX, maxY } : null);
    const pad = 48;
    // targetW: cropped band width after upscale. ~1700 reads
    // handwriting best; big (Bangla digits) ~2600, still capped
    // so one canvas stays ~10 MB on a weak phone.
    const make = async (threshold: boolean, targetW: number,
      rx = sx, ry = sy, rw = sw, rh = sh,
      format: "image/png" | "image/jpeg" = "image/png"): Promise<Blob> => {
      const up = Math.min(2.5, targetW / Math.max(1, rw));
      const out = document.createElement("canvas");
      out.width = Math.round(rw * up) + pad * 2;
      out.height = Math.round(rh * up) + pad * 2;
      const ox = out.getContext("2d", { willReadFrequently: true })!;
      ox.fillStyle = "#fff"; ox.fillRect(0, 0, out.width, out.height);
      ox.imageSmoothingEnabled = true;
      ox.drawImage(canvas, rx, ry, rw, rh, pad, pad, rw * up, rh * up);
      if (threshold) {
        // Otsu threshold: paper brightness varies per photo, a
        // fixed cut turned whole pages black.
        const im = ox.getImageData(0, 0, out.width, out.height);
        const dd = im.data;
        const hist2 = new Array(256).fill(0);
        for (let i = 0; i < dd.length; i += 4) hist2[dd[i]]++;
        const totalPx = out.width * out.height;
        let sum = 0; for (let v = 0; v < 256; v++) sum += v * hist2[v];
        let sumB = 0, wB = 0, best = 0, cut = 165;
        for (let v = 0; v < 256; v++) {
          wB += hist2[v]; if (!wB) continue;
          const wF = totalPx - wB; if (!wF) break;
          sumB += v * hist2[v];
          const mB = sumB / wB, mF = (sum - sumB) / wF;
          const between = wB * wF * (mB - mF) * (mB - mF);
          if (between > best) { best = between; cut = v; }
        }
        for (let i = 0; i < dd.length; i += 4) {
          const v = dd[i] <= Math.min(cut, 190) ? 0 : 255;
          dd[i] = dd[i + 1] = dd[i + 2] = v;
        }
        ox.putImageData(im, 0, 0);
      }
      const blob = await new Promise<Blob | null>((res) =>
        out.toBlob(res, format, format === "image/jpeg" ? 0.85 : undefined));
      out.width = 0; out.height = 0; // free the pixels now
      return blob ?? photo;
    };
    /* CamScanner-like scan: crop to the writing, upscale so it
       fills a <=1600px frame, levels (paper -> white), unsharp,
       white pad, JPEG q0.85 toward ~500 KB. Works on the
       grayscale canvas above, so colour cast / white balance
       is gone by construction. */
    const makeScanRegion = async (
      box: { x: number; y: number; w: number; h: number },
    ): Promise<Blob> => {
      const up = Math.min(3.5, 1600 / Math.max(box.w, box.h));
      const cw = Math.round(box.w * up), ch = Math.round(box.h * up);
      const out = document.createElement("canvas");
      out.width = cw + pad * 2; out.height = ch + pad * 2;
      const ox = out.getContext("2d", { willReadFrequently: true })!;
      ox.fillStyle = "#fff"; ox.fillRect(0, 0, out.width, out.height);
      ox.imageSmoothingEnabled = true;
      ox.drawImage(canvas, box.x, box.y, box.w, box.h,
        pad, pad, cw, ch);
      const im = ox.getImageData(0, 0, out.width, out.height);
      const dd = im.data;
      const hist = new Array(256).fill(0);
      for (let i = 0; i < dd.length; i += 4) hist[dd[i]]++;
      const totalPx = out.width * out.height;
      const pctOf = (q: number) => {
        let acc = 0;
        for (let v = 0; v < 256; v++) {
          acc += hist[v];
          if (acc >= totalPx * q) return v;
        }
        return 255;
      };
      const lut = scanLevelsLut(pctOf(0.002), Math.max(pctOf(0.002) + 30, pctOf(0.9)));
      const gray = new Uint8ClampedArray(totalPx);
      for (let i = 0, j = 0; i < dd.length; i += 4, j++) gray[j] = lut[dd[i]];
      const sharp = unsharpGray(gray, out.width, out.height, 0.5);
      for (let i = 0, j = 0; i < dd.length; i += 4, j++)
        dd[i] = dd[i + 1] = dd[i + 2] = sharp[j];
      ox.putImageData(im, 0, 0);
      let blob: Blob | null = null;
      for (const q of VISION_QUALITY_LADDER) {
        blob = await new Promise<Blob | null>((res) =>
          out.toBlob(res, "image/jpeg", q));
        if (blob && blob.size <= 500 * 1024) break;
      }
      out.width = 0; out.height = 0;
      return blob ?? photo;
    };
    const makeColorCrop = async (): Promise<Blob> => {
      const src = await createImageBitmap(photo);
      try {
        const kx = origW / W, ky = origH / H;
        const bx2 = scanBox.x * kx, by2 = scanBox.y * ky;
        const bw2 = scanBox.w * kx, bh2 = scanBox.h * ky;
        const up = Math.min(3, 1800 / Math.max(bw2, bh2));
        const cw = Math.max(1, Math.round(bw2 * up));
        const ch = Math.max(1, Math.round(bh2 * up));
        const out = document.createElement("canvas");
        out.width = cw + 48; out.height = ch + 48;
        const ox = out.getContext("2d")!;
        ox.fillStyle = "#fff"; ox.fillRect(0, 0, out.width, out.height);
        ox.imageSmoothingEnabled = true;
        ox.imageSmoothingQuality = "high";
        ox.drawImage(src, bx2, by2, bw2, bh2, 24, 24, cw, ch);
        let blob: Blob | null = null;
        for (const q of [0.92, 0.88, 0.82, 0.75]) {
          blob = await new Promise<Blob | null>((res) =>
            out.toBlob(res, "image/jpeg", q));
          if (blob && blob.size <= 900 * 1024) break;
        }
        out.width = 0; out.height = 0;
        return blob ?? photo;
      } finally { src.close?.(); }
    };
    return {
      makeGray: () => make(false, 1800),
      makeThresh: () => make(true, 1800),
      makeBig: () => make(false, 3600),
      makeScan: () => makeScanRegion(scanBox),
      makeColorCrop,
      quality,
      scanAreaFraction: (scanBox.w * scanBox.h) / (W * H),
      dispose: () => { canvas.width = 0; canvas.height = 0; },
    };
  } catch { return null; }
}

function AddPurchase({ view, act, busy, done }: any) {
  const [product, setProduct] = useState(""); const [price, setPrice] = useState("");
  const [date, setDate] = useState(todayStr()); const [payerId, setPayerId] = useState(view.me.id);
  const [splitMode, setSplitMode] = useState("all");
  const [selected, setSelected] = useState<string[]>([view.me.id]);
  const [saved, setSaved] = useState(false);
  const [savedCount, setSavedCount] = useState(0);
  const [voiceItems, setVoiceItems] = useState<VoiceItem[] | null>(null);
  const [itemsSource, setItemsSource] = useState<"voice" | "receipt">("voice");
  const [receiptTotal, setReceiptTotal] = useState<number | null>(null);
  /* Poor-photo check-carefully note shown UNDER the receipt
     items — never instead of them. */
  const [receiptCloserNote, setReceiptCloserNote] = useState(false);
  /* Always-on note on an AI-read receipt preview: AI can
     misread, check items/prices before Add. Offline OCR
     rescue does not set it (that reading is not AI). */
  const [receiptAiNote, setReceiptAiNote] = useState(false);
  const active = view.members.filter((m: any) => m.active);
  const splitCount = splitMode === "all" ? active.length : Math.max(1, selected.length);
  const priceNum = Number(price);
  const each = price && priceNum > 0 ? eachShareText(priceNum, splitCount) : null;
  const today = todayStr();
  const yesterday = new Date(Date.now() - 24 * 3600 * 1000).toLocaleDateString("en-CA");
  // Smart suggestions from this flat's own purchases: most bought first,
  // common items fill the empty places in a new flat.
  const suggestions = useMemo(
    () => smartItemSuggestions(view.expenses ?? [], 8), [view.expenses]);
  const hasHistory = suggestions.some((s) => s.count > 0);
  // Name only: tapping a chip fills the name; the user writes the price.
  const pick = (s: any) => setProduct(s.name);
  const ready = product.trim().length > 0 && priceNum > 0;
  /* Voice entry: say "চাল পাঁচশো টাকা" / "rice five hundred taka".
     Fills the fields only — never submits; the user checks and taps
     Add. Speech language is separate from UI language: a tiny BN/EN
     toggle (remembered per device) picks it, and if the first listen
     does not parse into item+price it automatically listens once
     more in the other language — so Bangla speech works in English
     UI and English speech works in Bangla UI. */
  const [voice, setVoice] =
    useState<"idle" | "listening" | "transcribing" | "error">("idle");
  const [transcript, setTranscript] = useState("");
  const [voiceNote, setVoiceNote] = useState("");
  const [voiceLang, setVoiceLang] = useState<VoiceLang>(LANG === "bn" ? "bn" : "en");
  const [listenLang, setListenLang] = useState<VoiceLang>(voiceLang);
  const [retrying, setRetrying] = useState(false);
  /* Seconds left to keep talking during a pause (null = speaking). */
  const [voiceCountdown, setVoiceCountdown] = useState<number | null>(null);
  const recRef = useRef<any>(null);
  const stoppedRef = useRef(false);
  /* iPhone fallback recording (no SpeechRecognition in Safari):
     recorder + mic stream + silence watcher, all cleaned up on
     stop/unmount so the mic never stays on. */
  const mediaRecRef = useRef<any>(null);
  const micStreamRef = useRef<any>(null);
  const micCleanupRef = useRef<(() => void) | null>(null);
  const transcribeAbortRef = useRef<AbortController | null>(null);
  useEffect(() => () => {
    try { recRef.current?.abort(); } catch { /* noop */ }
    try { micCleanupRef.current?.(); } catch { /* noop */ }
    try { transcribeAbortRef.current?.abort(); } catch { /* noop */ }
  }, []);
  useEffect(() => {
    try {
      const saved = localStorage.getItem("flat-manager-voice-lang");
      if (saved === "bn" || saved === "en") setVoiceLang(saved);
    } catch { /* private mode */ }
  }, []);
  const chooseVoiceLang = (l: VoiceLang) => {
    setVoiceLang(l);
    try { localStorage.setItem("flat-manager-voice-lang", l); } catch { /* noop */ }
  };
  const stopVoice = () => {
    stoppedRef.current = true;
    // Recording fallback: Stop finishes the clip and writes it down,
    // exactly like Stop finalises SpeechRecognition on Android.
    if (mediaRecRef.current) {
      try { mediaRecRef.current.stop(); } catch { /* noop */ }
      return;
    }
    try { recRef.current?.stop(); } catch { /* noop */ }
  };
  /* Shared ending for both voice paths: parse the transcript into
     item+price (or a multi-item list) and fill only — never submit.
     `retry` runs once in the other language when the first listen
     did not parse: Android listens again, iPhone re-reads the same
     recording, so the user never has to repeat themselves there. */
  const applyVoiceTranscript = (
    said: string, lang: VoiceLang, attempt: number,
    first: VoiceCommand | null, micBlocked: boolean,
    retry: (other: VoiceLang, first: VoiceCommand | null) => void,
  ) => {
    const parsed = said ? parseVoiceCommand(said) : null;
    if (shouldRetryVoiceCommand(
        { parsed, attempt, stopped: stoppedRef.current, micBlocked })) {
      const other = otherVoiceLang(lang);
      setListenLang(other); setRetrying(true); setTranscript("");
      retry(other, parsed);
      return;
    }
    setVoice(micBlocked ? "error" : "idle");
    setRetrying(false);
    if (micBlocked) {
      setVoiceNote(t("Microphone is blocked. Allow microphone for this site, or write it."));
      return;
    }
    const merged = mergeVoiceCommand(first, parsed);
    const priced = merged.items.filter((it) => it.product && it.price > 0);
    let filled = false;
    if (priced.length >= 2) {
      // Many items: preview list below, Add all adds each one.
      setVoiceItems(priced); setItemsSource("voice"); setReceiptTotal(null); filled = true;
      setVoiceNote(t("{count} items from your voice. Check the list, then tap Add all.",
        { count: priced.length }));
    } else if (merged.items.length === 1) {
      const it = merged.items[0];
      if (it.product) setProduct(it.product);
      if (it.price > 0) setPrice(String(it.price));
      if (it.product || it.price > 0) { setVoiceItems(null); filled = true; }
      setVoiceNote(filled
        ? t("Filled from your voice. Please check, then tap Add.")
        : t("Could not hear clearly. Please try again or write it."));
    } else {
      setVoiceNote(t("Could not hear clearly. Please try again or write it."));
    }
    if (filled && attempt === 1) chooseVoiceLang(lang); // remember what worked
  };
  const listen = (lang: VoiceLang, attempt: number, first: VoiceCommand | null) => {
    const SR = (window as any).SpeechRecognition
      || (window as any).webkitSpeechRecognition;
    if (!SR) { recordVoice(lang, attempt, first); return; }
    const rec = new SR();
    recRef.current = rec;
    rec.lang = voiceRecognizerLang(lang);
    /* Slow speakers pause between items ("পেঁয়াজ বিশ টাকা … রসুন
       পঞ্চাশ টাকা"): continuous + interim keeps listening through
       pauses, auto-restart survives the browser ending the session
       (onend / no-speech), and we only finish on Stop or ~5 seconds
       of silence after the last speech. Transcript accumulates. */
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    let finalText = "";
    let micBlocked = false;
    let done = false;
    let heard = false;
    let expired = false;
    let stoppedSeenAt = 0;
    let lastRestartAt = 0;
    const startedAt = Date.now();
    let lastSpeechAt = startedAt;
    const finish = () => {
      if (done) return;
      done = true;
      window.clearInterval(timer);
      setVoiceCountdown(null);
      applyVoiceTranscript(finalText.trim(), lang, attempt, first, micBlocked,
        (other, f) => listen(other, 1, f));
    };
    const timer = window.setInterval(() => {
      const now = Date.now();
      if (stoppedRef.current) {
        if (!stoppedSeenAt) stoppedSeenAt = now;
        else if (now - stoppedSeenAt >= 1_200) finish();
        return;
      }
      const quietFor = now - lastSpeechAt;
      if (heard && quietFor >= 5_000) {
        expired = true;
        try { rec.stop(); } catch { finish(); }
        window.setTimeout(finish, 900); // if onend never comes
      } else if (!heard && now - startedAt >= 12_000) {
        expired = true;
        try { rec.stop(); } catch { finish(); }
        window.setTimeout(finish, 900);
      } else if (heard && quietFor >= 1_500) {
        setVoiceCountdown(Math.max(1, Math.ceil((5_000 - quietFor) / 1_000)));
      }
    }, 250);
    rec.onresult = (e: any) => {
      let interim = "";
      for (let i = e.resultIndex ?? 0; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += (finalText ? " " : "") + r[0].transcript.trim();
        else interim += r[0].transcript;
      }
      if ((finalText + interim).trim()) {
        heard = true;
        lastSpeechAt = Date.now();
        setVoiceCountdown(null);
      }
      setTranscript((finalText + (interim ? " " + interim : "")).trim());
    };
    rec.onerror = (e: any) => {
      micBlocked = e?.error === "not-allowed" || e?.error === "service-not-allowed";
      /* no-speech / aborted / network: onend follows and we restart. */
    };
    rec.onend = () => {
      if (done) return;
      if (stoppedRef.current || micBlocked || expired) { finish(); return; }
      const wait = Math.max(0, 300 - (Date.now() - lastRestartAt));
      window.setTimeout(() => {
        if (done || stoppedRef.current || expired) return;
        lastRestartAt = Date.now();
        try { rec.start(); } catch { /* timer will finish it */ }
      }, wait);
    };
    setListenLang(lang);
    try { rec.start(); setVoice("listening"); }
    catch {
      window.clearInterval(timer);
      setVoice("error");
      setVoiceNote(t("Could not hear clearly. Please try again or write it."));
    }
  };
  /* Send one recorded clip to our server, which writes it down
     (Groq Whisper, key stays on the server). Returns the text, or
     null after showing an easy BN/EN note. */
  const transcribeClip = async (
    clip: Blob, filename: string, lang: VoiceLang,
  ): Promise<string | null> => {
    setVoice("transcribing");
    const ctl = new AbortController();
    transcribeAbortRef.current = ctl;
    const timer = setTimeout(() => ctl.abort(), 35_000);
    try {
      const form = new FormData();
      form.append("audio", clip, filename);
      form.append("lang", lang);
      const res = await fetch("/api/transcribe", {
        method: "POST", body: form, signal: ctl.signal,
      });
      const data = await res.json().catch(() => null) as
        { ok?: boolean; text?: string; code?: string } | null;
      if (res.ok && data?.ok) return String(data.text ?? "").trim();
      setVoice("error"); setRetrying(false);
      setVoiceNote(t(
        data?.code === "not_configured"
          ? "Voice is not set up on this phone yet. Please write it."
          : data?.code === "rate_limited"
          ? "Too many voice tries. Please wait a little, or write it."
          : "Voice could not be written down. Please try again or write it."));
      return null;
    } catch {
      setVoice("error"); setRetrying(false);
      setVoiceNote(t(navigator.onLine
        ? "Voice could not be written down. Please try again or write it."
        : "Voice needs internet on this phone. Please write it."));
      return null;
    } finally {
      clearTimeout(timer);
      if (transcribeAbortRef.current === ctl)
        transcribeAbortRef.current = null;
    }
  };
  /* iPhone path: same tap → listening bar → Stop/auto-stop UX, but
     the clip is recorded and written down by the server. Auto-stop
     after ~4 seconds of silence once speech was heard (slow
     speakers pause between items); hard stop at 30 seconds;
     nothing heard in 7 seconds ends without uploading. */
  const recordVoice = async (
    lang: VoiceLang, attempt: number, first: VoiceCommand | null,
  ) => {
    const MR = (window as any).MediaRecorder;
    if (!MR || !navigator.mediaDevices?.getUserMedia) {
      setVoice("error");
      setVoiceNote(t("Voice is not supported in this browser. Please write it."));
      return;
    }
    setListenLang(lang);
    let stream: any;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e: any) {
      const blocked = e?.name === "NotAllowedError"
        || e?.name === "SecurityError";
      setVoice("error"); setRetrying(false);
      setVoiceNote(t(blocked
        ? "Microphone is blocked. Allow microphone for this site, or write it."
        : "Voice is not supported in this browser. Please write it."));
      return;
    }
    const mime = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm",
      "audio/ogg;codecs=opus", "audio/ogg"]
      .find((m) => { try { return MR.isTypeSupported(m); } catch { return false; } });
    const ext = mime?.includes("mp4") ? "m4a"
      : mime?.includes("ogg") ? "ogg" : "webm";
    let recorder: any;
    try {
      recorder = new MR(stream, mime ? { mimeType: mime } : undefined);
    } catch {
      stream.getTracks().forEach((tr: any) => tr.stop());
      setVoice("error");
      setVoiceNote(t("Voice is not supported in this browser. Please write it."));
      return;
    }
    mediaRecRef.current = recorder;
    micStreamRef.current = stream;
    const chunks: Blob[] = [];
    let heardSpeech = false;
    let finished = false;
    let audioCtx: any = null;
    let watcher = 0;
    const startedAt = Date.now();
    let lastLoudAt = startedAt;
    const cleanup = () => {
      window.clearInterval(watcher);
      setVoiceCountdown(null);
      try { audioCtx?.close(); } catch { /* noop */ }
      stream.getTracks().forEach((tr: any) => tr.stop());
      if (mediaRecRef.current === recorder) mediaRecRef.current = null;
      if (micStreamRef.current === stream) micStreamRef.current = null;
      if (micCleanupRef.current === cleanup) micCleanupRef.current = null;
    };
    micCleanupRef.current = cleanup;
    const finish = () => {
      if (finished) return;
      finished = true;
      try { if (recorder.state !== "inactive") recorder.stop(); }
      catch { /* onstop may not fire; handled below */ }
    };
    recorder.ondataavailable = (e: any) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };
    recorder.onerror = () => {
      cleanup();
      setVoice("error"); setRetrying(false);
      setVoiceNote(t("Could not hear clearly. Please try again or write it."));
    };
    recorder.onstop = async () => {
      cleanup();
      const clip = new Blob(chunks,
        { type: recorder.mimeType || mime || "audio/mp4" });
      if ((!heardSpeech && !stoppedRef.current) || clip.size < 512) {
        setVoice("idle"); setRetrying(false);
        setVoiceNote(t("Could not hear clearly. Please try again or write it."));
        return;
      }
      const said = await transcribeClip(clip, `voice.${ext}`, lang);
      if (said == null) return; // easy note already shown
      setTranscript(said);
      applyVoiceTranscript(said, lang, attempt, first, false,
        async (other, f) => {
          // Same recording, other language — no need to say it again.
          const again = await transcribeClip(clip, `voice.${ext}`, other);
          if (again == null) return;
          setTranscript(again);
          applyVoiceTranscript(again, other, 1, f, false, () => {});
        });
    };
    // Silence watcher: peak level from an analyser on the mic stream.
    try {
      const AC = (window as any).AudioContext
        || (window as any).webkitAudioContext;
      if (AC) {
        audioCtx = new AC();
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 1024;
        audioCtx.createMediaStreamSource(stream).connect(analyser);
        const buf = new Uint8Array(analyser.fftSize);
        watcher = window.setInterval(() => {
          analyser.getByteTimeDomainData(buf);
          let peak = 0;
          for (const v of buf) peak = Math.max(peak, Math.abs(v - 128) / 128);
          const now = Date.now();
          if (peak > 0.07) {
            heardSpeech = true; lastLoudAt = now; setVoiceCountdown(null);
          }
          if (now - startedAt >= 30_000) finish();
          else if (heardSpeech && now - lastLoudAt >= 4_000
              && now - startedAt >= 1_200) finish();
          else if (!heardSpeech && now - startedAt >= 7_000) finish();
          else if (heardSpeech && now - lastLoudAt >= 1_500)
            setVoiceCountdown(Math.max(1,
              Math.ceil((4_000 - (now - lastLoudAt)) / 1_000)));
        }, 120);
      } else {
        watcher = window.setTimeout(finish, 30_000);
      }
    } catch {
      watcher = window.setTimeout(finish, 30_000);
    }
    try {
      recorder.start(250);
      setVoice("listening");
    } catch {
      cleanup();
      setVoice("error");
      setVoiceNote(t("Could not hear clearly. Please try again or write it."));
    }
  };
  const startVoice = () => {
    stoppedRef.current = false;
    setRetrying(false); setTranscript(""); setVoiceNote("");
    setVoiceCountdown(null);
    listen(voiceLang, 0, null);
  };
  /* Receipt photo: vision AI only when online (shrunk photo to
     /api/receipt-vision, never stored); on-device OCR only
     offline or when no Groq key is configured (tesseract.js
     from our own /ocr/, loaded only then).
     Fill/preview only — never submits. */
  const [ocr, setOcr] = useState<"idle" | "reading">("idle");
  const [ocrPct, setOcrPct] = useState(0);
  const [ocrNote, setOcrNote] = useState("");
  const [ocrNoteKind, setOcrNoteKind] = useState<"ok" | "error">("ok");
  const [ocrPhoto, setOcrPhoto] = useState("");
  const ocrNoteRef = useRef<HTMLParagraphElement>(null);
  const showOcrNote = (text: string, kind: "ok" | "error" = "ok") => {
    setOcrNoteKind(kind); setOcrNote(text);
  };
  /* If the phone killed/reloaded the app while the camera was open,
     the picked photo never arrives and nothing happens. The pick
     flag (set before opening the picker, cleared when a photo or a
     cancel comes back) lets us explain that instead of silence. */
  useEffect(() => {
    try {
      const ts = Number(localStorage.getItem("flat-manager-receipt-picking") || 0);
      if (ts && Date.now() - ts < 15 * 60 * 1000) {
        localStorage.removeItem("flat-manager-receipt-picking");
        showOcrNote(t("The photo did not reach the app. Please choose it from the gallery again."), "error");
      }
    } catch { /* private mode */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (ocrNote) ocrNoteRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [ocrNote]);
  const ocrWorkerRef = useRef<any>(null);
  const ocrAbortRef = useRef<Set<AbortController>>(new Set());
  const ocrCancelledRef = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const cancelOcr = () => {
    ocrCancelledRef.current = true;
    ocrAbortRef.current.forEach((c) => { try { c.abort(); } catch { /* noop */ } });
    try { ocrWorkerRef.current?.terminate(); } catch { /* noop */ }
    setOcr("idle"); setOcrNote(""); setOcrPhoto("");
    setReceiptCloserNote(false); setReceiptAiNote(false);
  };
  const [ocrStage, setOcrStage] =
    useState<"shrink" | "convert" | "download" | "read">("shrink");
  const ocrPhotoUrlRef = useRef("");
  const setPhotoThumb = (blob: Blob | null) => {
    if (ocrPhotoUrlRef.current) URL.revokeObjectURL(ocrPhotoUrlRef.current);
    ocrPhotoUrlRef.current = blob ? URL.createObjectURL(blob) : "";
    setOcrPhoto(ocrPhotoUrlRef.current);
  };
  const readReceipt = async (file: File) => {
    const looksImage = file.type.startsWith("image/") || !file.type
      || /\.(jpe?g|png|webp|heic|heif|bmp|gif)$/i.test(file.name || "");
    if (!looksImage) {
      setOcr("idle"); setPhotoThumb(null);
      showOcrNote(t("Please choose a photo of the receipt."), "error"); return;
    }
    if (file.size > 25 * 1024 * 1024) {
      setOcr("idle"); setPhotoThumb(null);
      showOcrNote(t("This photo is too big. Please choose a smaller photo."), "error"); return;
    }
    ocrCancelledRef.current = false;
    setOcr("reading"); setOcrPct(2); setOcrNote(""); setOcrStage("shrink");
    let worker: any = null;
    let pre: Preprocessed | null = null;
    try {
      /* 1) Prepare FIRST, before any heavy pass: a raw camera
         photo becomes an upright <=1600px q0.85 JPEG (EXIF
         rotation baked in), and the thumbnail uses that copy
         too, so it never shows sideways. */
      let image: Blob;
      try {
        image = await shrinkPhoto(file);
      } catch {
        setOcr("idle"); setPhotoThumb(null);
        showOcrNote(t("Could not read this photo. Take a clear, straight photo, or write it."), "error");
        return;
      }
      /* Still HEIC after shrink = this browser cannot decode
         it (Android Chrome; Safari decodes natively above and
         never reaches here). Convert to JPEG in the app
         (lazy-loaded decoder), then shrink/scan/vision as
         normal. Type/name can be empty from a phone picker,
         so the file header brand is checked too. Only a
         failed conversion keeps the clear HEIC message. */
      const head = new Uint8Array(await file.slice(0, 524288)
        .arrayBuffer().catch(() => new ArrayBuffer(0)));
      if (isHeicPhoto({ type: image.type, name: (image as File).name })
          || (image === file && isHeicPhoto({ head }))) {
        try {
          setOcrStage("convert"); setOcrPct(4);
          const jpeg = await convertHeicToJpeg(file);
          if (ocrCancelledRef.current) return;
          /* The converted JPEG has no EXIF: recover the rotation
             from the original HEIC (EXIF tag / irot box) and bake
             it in during shrink, exactly like a sideways JPG
             camera photo. Aspect guard stops double-rotation if
             the decoder already applied it. */
          const jpegHead = new Uint8Array(await jpeg.slice(0, 262144)
            .arrayBuffer().catch(() => new ArrayBuffer(0)));
          const orientation = heicEffectiveOrientation({
            exif: heicExifOrientation(head),
            irot: heicIrotOrientation(head),
            coded: heicCodedSize(head),
            converted: sniffImageSize(jpegHead),
          });
          image = await shrinkPhoto(jpeg, {
            orientationOverride: orientation, forceReencode: true,
          });
          if (isHeicPhoto({ type: image.type, name: (image as File).name }))
            throw new Error("heic convert still heic");
        } catch {
          if (ocrCancelledRef.current) return;
          setOcr("idle"); setPhotoThumb(null);
          showOcrNote(t("This photo is HEIC and this browser cannot open it. Please take the photo as JPG, or write it."), "error");
          return;
        }
      }
      if (ocrCancelledRef.current) return;
      setPhotoThumb(image);
      setOcrPct(6);
      /* Same editable preview for both readers. Never submits. */
      const showReceiptResult = (raw: {
        items: { product: string; price: number }[];
        total: number | null; conf?: number;
      }, opts?: { confident?: boolean; disagreed?: boolean;
        fromAi?: boolean }) => {
        /* Garbled-duplicate gate for every path (vision, verify,
           OCR rescue): "পেঁয়াজাল" beside "পেঁয়াজ আলু ১০০"
           collapses to the clean row — but identical lines from
           one reading stay, a real receipt may list the same
           item twice. */
        const parsed = { ...raw,
          items: dedupeGarbledDuplicates(raw.items) };
        setOcrPct(100); setOcr("idle");
        /* Poor photo (writing tiny / low contrast / blurred)
           whose reading could not be fully trusted — readings
           disagreed, names garbled, or OCR confidence low:
           the items are STILL shown editable, with a
           check-carefully note under them. Hiding usable
           items behind the warning was the regression. The
           warning stands alone only when zero items (and no
           total) were found. */
        const warning = closerPhotoWarning({
          poor: Boolean((pre as Preprocessed | null)?.quality.poor),
          confident: opts?.confident ?? (raw.conf ?? 0) >= 55,
          disagreed: opts?.disagreed,
          garbled: receiptItemsGarbled(parsed.items)
            || (raw.conf != null && raw.conf < 40
              && parsed.items.length > 0),
          failed: parsed.items.length === 0 && !parsed.total,
          itemCount: parsed.items.length,
          hasTotal: Boolean(parsed.total),
        });
        setReceiptCloserNote(warning === "note"
          && parsed.items.length >= 2);
        setReceiptAiNote(Boolean(opts?.fromAi)
          && parsed.items.length >= 2);
        const aiNote = opts?.fromAi ? " " + t("AI read this receipt. It can make mistakes — please check every item and price carefully before you tap Add.") : "";
        const closerNote = warning === "note"
          ? " " + t("The photo was a little unclear, so please check the items and prices carefully. A closer, straight photo in good light reads better.")
          : "";
        if (warning === "alone") {
          setVoiceItems(null); setReceiptTotal(null);
          showOcrNote(t("The writing is too small or unclear in this photo. Please take the photo closer, straight, in good light — or write it."), "error");
          return;
        }
        if (parsed.items.length >= 2) {
          setVoiceItems(parsed.items); setItemsSource("receipt");
          setReceiptTotal(parsed.total);
          showOcrNote(t("{count} items from the receipt. Check the list, then tap Add all.",
            { count: parsed.items.length }));
        } else if (parsed.items.length === 1) {
          setProduct(parsed.items[0].product);
          setPrice(String(parsed.items[0].price));
          setVoiceItems(null); setReceiptTotal(null);
          showOcrNote(t("Filled from the receipt. Please check, then tap Add.")
            + aiNote + closerNote);
        } else if (parsed.total) {
          setPrice(String(parsed.total)); setVoiceItems(null);
          showOcrNote(t("Only the total was found. Write the item name, check, then tap Add.")
            + aiNote + closerNote);
        } else {
          showOcrNote(t("This does not look like a shopping receipt or list. Please take a photo of a receipt, or write it."), "error");
        }
      };
      /* On-device OCR is defined here but NOT started: online
         reading is AI-only, so no OCR assets download and no
         OCR pass runs while vision works. getOcr() below is
         called only offline or when the server says no Groq
         key is configured (not_configured). */
      let prePromise: Promise<Preprocessed | null> | null = null;
      const getPre = () => {
        if (!prePromise)
          prePromise = preparePhoto(image).then((x) => (pre = x));
        return prePromise;
      };
      const runOcr = async () => {
        /* Overall progress across up to 6 passes: each pass owns a
           slice, the worker logger fills inside its slice. */
        const MAX_PASSES = 6;
        let passNo = 0;
        const logger = (m: any) => {
          if (m?.status === "recognizing text") {
            setOcrStage("read");
            const slice = (m.progress ?? 0) / MAX_PASSES;
            setOcrPct(Math.min(99, Math.round(
              6 + (passNo / MAX_PASSES + slice) * 94)));
          } else if (m?.status && /load|download|initial/i.test(m.status)) {
            setOcrStage("download");
          }
        };
        type Attempt = { items: { product: string; price: number }[]; total: number | null; conf: number };
        const attempts: Attempt[] = [];
        let curLangs = "";
        const runPass = async (langs: string, makeImg: () => Promise<Blob>, psm: string) => {
          if (!worker) {
            setOcrStage("download");
            worker = await createOcrWorker(langs, () => setOcrStage("download"), logger);
            ocrWorkerRef.current = worker;
            curLangs = langs;
          } else if (langs !== curLangs) {
            /* One worker only (memory): switch language in place
               instead of holding eng+ben and ben workers together. */
            setOcrStage("download");
            await withTimeout(worker.reinitialize(langs, 1), 120000, "worker");
            curLangs = langs;
          }
          if (ocrCancelledRef.current) return null;
          setOcrStage("read");
          const img = await makeImg(); // variant made, used, dropped
          await worker.setParameters({ tessedit_pageseg_mode: psm });
          const { data } = await withTimeout<any>(worker.recognize(img), 120000, "read");
          passNo++;
          setOcrPct(Math.min(99, Math.round(6 + (passNo / MAX_PASSES) * 94)));
          const parsed = parseReceiptText(data?.text ?? "");
          attempts.push({ ...parsed, conf: data?.confidence ?? 0 });
          return attempts[attempts.length - 1];
        };
        const goodEnough = (a: Attempt | null) =>
          !!a && a.items.length >= 2
          && (a.conf >= 45 || (attempts.length >= 2 && a.conf >= 35));
        /* Pass 1: printed receipt, shrunk photo, eng+ben. */
        let best = await runPass("eng+ben", async () => image, "6");
        if (ocrCancelledRef.current || !best) return null;
        const consider = (a: Attempt | null) => {
          if (a && best && receiptAttemptScore(a.items, a.conf) >
              receiptAttemptScore(best.items, best.conf)) best = a;
        };
        /* Handwriting passes, one variant at a time: English on the
           cropped gray (the user's "Peyaj = 50tk" note never got a
           preprocessed English pass before), then Bangla thresh /
           gray / big, then Bangla on the plain photo. */
        if (!goodEnough(best) && !ocrCancelledRef.current) {
          consider(await runPass("ben", async () => image, "6"));
          if (!goodEnough(best) && !ocrCancelledRef.current) {
            // Reuse the vision-retry preprocessing when it exists.
            await getPre();
            if (pre && !ocrCancelledRef.current) {
              const p = pre;
              consider(await runPass("ben", () => p.makeThresh(), "11"));
              if (!goodEnough(best) && !ocrCancelledRef.current)
                consider(await runPass("ben", () => p.makeGray(), "6"));
              if (!goodEnough(best) && !ocrCancelledRef.current)
                consider(await runPass("ben", () => p.makeBig(), "6"));
              /* Handwritten English last: cropped gray, eng only
                 (the "Peyaj = 50tk" note). Bangla passes above keep
                 their proven order and stop early when good. */
              if (!goodEnough(best) && !ocrCancelledRef.current)
                consider(await runPass("eng", () => p.makeGray(), "6"));
            }
          }
        }
        if (ocrCancelledRef.current || !best) return null;
        setOcrPct(100);
        // Price voting across passes: the same item read as ১০০ in
        // three passes and ১০০০ in one keeps ১০০.
        const priceVotes = new Map<string, Map<number, number>>();
        for (const a of attempts) for (const it of a.items) {
          const key = it.product.replace(/[,\s]+/g, " ").trim();
          if (!priceVotes.has(key)) priceVotes.set(key, new Map());
          const m = priceVotes.get(key)!;
          m.set(it.price, (m.get(it.price) ?? 0) + 1);
        }
        const votedPrice = (it: { product: string; price: number }) => {
          const m = priceVotes.get(it.product.replace(/[,\s]+/g, " ").trim());
          if (!m) return it.price;
          return [...m.entries()].sort((x, y) => y[1] - x[1] || x[0] - y[0])[0][0];
        };
        best = { ...best, items: best.items.map((it) =>
          ({ ...it, price: votedPrice(it) })) };
        /* One pass may read line 1 and another line 2 (handwriting).
           If the best pass found <2 items, merge known-grocery items
           from every pass (price by vote) instead of losing a line. */
        if (best.items.length < 2) {
          const merged = new Map<string, { product: string; price: number }>();
          const ranked = [...attempts].sort((a, b) =>
            receiptAttemptScore(b.items, b.conf)
            - receiptAttemptScore(a.items, a.conf));
          for (const a of ranked) for (const it of a.items) {
            if (!receiptItemKnown(it.product) || it.price < 10
                || /[0-9]/.test(it.product) || it.product.length > 25) continue;
            const key = it.product.replace(/[,\s.]+/g, "");
            if (!merged.has(key))
              merged.set(key, { product: it.product, price: votedPrice(it) });
          }
          if (merged.size > best.items.length)
            best = { ...best, items: [...merged.values()] };
        }
        return { best, attempts };
      };
      let ocrPromise: Promise<{ r: Awaited<ReturnType<typeof runOcr>> }
        | { e: any }> | null = null;
      const getOcr = () => {
        if (!ocrPromise)
          ocrPromise = runOcr().then((r) => ({ r }), (e) => ({ e }));
        return ocrPromise;
      };
      /* 2) Vision AI only when online: handwritten Bangla/English
         reads far better than on-device OCR. COLOR crop first;
         the full original is retried once only if the crop
         reading has <2 items or garbled names, and the two
         vision readings merge. A certificate says not-a-list
         and stays that way — no OCR rescue. Only a missing
         Groq key (not_configured) falls through to the clean
         on-device OCR rescue below; limit / auth / model /
         network errors show their real cause, OCR never runs. */
      if (typeof navigator === "undefined" || navigator.onLine !== false) {
        /* One receiptId per picked photo: when the server's
           one-receipt-per-day limit (on by default; env
           RECEIPT_DAILY_LIMIT=off disables it for testing),
           the full-photo retry below reuses this id so it
           counts as the same receipt, not a second one. */
        const receiptId = typeof crypto !== "undefined" &&
          typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `r-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        const tryVision = async (blob: Blob): Promise<any> => {
          const form = new FormData();
          const ext = blob.type === "image/png" ? "png"
            : blob.type === "image/webp" ? "webp" : "jpg";
          form.append("image", blob, `receipt.${ext}`);
          form.append("receiptId", receiptId);
          const ctrl = new AbortController();
          ocrAbortRef.current.add(ctrl);
          const timer = setTimeout(() => ctrl.abort(), 45000);
          try {
            const res = await fetch("/api/receipt-vision",
              { method: "POST", body: form, signal: ctrl.signal });
            return await res.json().catch(() => null);
          } catch { return null; }
          finally { clearTimeout(timer); ocrAbortRef.current.delete(ctrl); }
        };
        try {
          setOcrStage("read"); setOcrPct(20);
          await getPre();
          const crop = pre ? await (pre as Preprocessed).makeColorCrop().catch(() => null) : null;
          if (ocrCancelledRef.current) return;
          const cropOk = crop && crop.size <= VISION_MAX_BYTES ? crop : null;
          setOcrPct(35);
          /* COLOR crop first, no binarise/levels (2026-12-31:
             the scan treatment garbled names and dropped
             items from a 4-item note). Full original retried
             ONCE only when crop reading has <2 items or
             garbled names — max 2 vision calls per photo. */
          const diag: string[] = [];
          const codeOf = (d: any) => !d ? "net"
            : d.ok ? (d.isList === false ? "notlist"
              : d.items?.length ? "items" : "empty")
            : String(d.code || "fail");
          const first = cropOk ?? image;
          let data: any = await tryVision(first);
          diag.push((cropOk ? "color:" : "orig:") + codeOf(data));
          if (ocrCancelledRef.current) return;
          if (cropOk && visionRetryNeeded(data)) {
            const retry = await tryVision(image);
            diag.push("orig:" + codeOf(retry));
            if (ocrCancelledRef.current) return;
            /* Full photo primary for names/completeness,
               crop price wins a match; crop-only items kept.
               If full found nothing, keep crop reading. */
            data = visionOutcome(retry) === "items"
              ? combineVisionData(retry, data)
              : (visionOutcome(data) === "items" ? data
                : combineVisionData(retry, data) ?? data);
          }
          const outcome = visionOutcome(data);
          if (outcome === "items" && data?.items) {
            /* AI result shown as-is: no OCR wait, no OCR price
               merge, no price-crop verify. Garbled names on a
               poor photo still get the check-carefully note. */
            setOcrPct(90);
            showReceiptResult({ items: data.items, total: null }, {
              confident: !receiptItemsGarbled(data.items),
              fromAi: true,
            });
            return;
          }
          /* Vision failed online: AI-only means the real cause
             is shown (limit / auth / model / network / not-a-
             list) and OCR does not run. The one exception is
             no Groq key configured — then fall through to the
             clean on-device OCR rescue below. */
          const diagText = diag.join(" ");
          if (!/:not_configured\b/.test(diagText)) {
            setOcr("idle");
            /* Say the real cause in easy words only — the
               internal codes pick the message, never shown. */
            showOcrNote(t(/daily_limit/.test(diagText)
              ? "Today's receipt photo is already used. Please try tomorrow, or write it / say it by voice."
              : /rate_limited/.test(diagText)
              ? "Too many receipt tries just now. Please wait a few minutes, then try again — or write it."
              : /:signed_out\b/.test(diagText)
                ? "Please log in first."
                : /:too_big\b/.test(diagText)
                  ? "This photo is too big. Please choose a smaller photo."
                  : /:bad_image\b/.test(diagText)
                    ? "Please choose a photo of the receipt."
                    : /:(auth|model)\b/.test(diagText)
                      ? "Receipt reading is not working right now. Please write it, or try again later."
                      : outcome === "not-list"
                        ? "This does not look like a shopping receipt or list. Please take a photo of a receipt, or write it."
                        : (pre as Preprocessed | null)?.quality.poor
                          ? "The writing is too small or unclear in this photo. Please take the photo closer, straight, in good light — or write it."
                          : "Could not read this photo. Take a clear, straight photo, or write it."), "error");
            return;
          }
        } catch {
          if (ocrCancelledRef.current) return;
          setOcr("idle");
          showOcrNote(t("Could not read this photo. Take a clear, straight photo, or write it."), "error");
          return;
        }
      }
      /* Offline, or online with no Groq key configured: only
         now does on-device OCR download and run, and only a
         clean reading may fill the form. */
      const ocrDone = await getOcr();
      if (ocrCancelledRef.current) return;
      if ("e" in ocrDone) throw ocrDone.e;
      if (!ocrDone.r) return;
      /* Know the photo quality before judging a weak OCR
         reading (prepare may not have run on the fast path). */
      if (!pre && (ocrDone.r.best.conf ?? 0) < 55)
        await getPre().catch(() => null);
      /* Same clean-rescue gate offline / vision unavailable:
         garbled OCR never fills the form. */
      const rescue = cleanOcrRescue(ocrDone.r.best, ocrDone.r.attempts);
      if (rescue) { showReceiptResult(rescue); return; }
      setOcr("idle");
      showOcrNote(t(navigator.onLine === false
        ? "No internet, and this photo could not be read on the phone. Please connect and try again, or write it."
        : "Could not read this photo. Take a clear, straight photo, or write it."), "error");
    } catch (e: any) {
      if (ocrCancelledRef.current) return;
      setOcr("idle");
      const msg = String(e?.message ?? e ?? "");
      showOcrNote(t(msg.startsWith("timeout")
        ? "Receipt reading took too long. Check your internet and try again, or write it."
        : "Could not download receipt reading. Check your internet and try again, or write it."), "error");
    } finally {
      (pre as Preprocessed | null)?.dispose();
      if (worker) { try { await worker.terminate(); } catch { /* noop */ } }
      ocrWorkerRef.current = null;
    }
  };
  const pickReceipt = (file: File) => {
    try { localStorage.removeItem("flat-manager-receipt-picking"); } catch { /* noop */ }
    ocrCancelledRef.current = false;
    /* Immediate visible state; thumbnail waits for the shrunk
       copy so the full-size photo is never decoded for display. */
    setOcr("reading"); setOcrStage("shrink"); setOcrPct(2);
    setOcrNote(""); setVoiceNote(""); setReceiptCloserNote(false);
    setReceiptAiNote(false);
    readReceipt(file).catch(() => {
      if (ocrCancelledRef.current) return;
      setOcr("idle"); setPhotoThumb(null);
      showOcrNote(t("Something went wrong reading the photo. Please try again, or write it."), "error");
    });
  };
  const openReceiptPicker = () => {
    try {
      localStorage.setItem("flat-manager-receipt-picking", String(Date.now()));
    } catch { /* private mode */ }
    fileRef.current?.click();
  };
  const save = async () => {
    if (saved) return;
    const args: any = { product, price, date, payerId };
    if (splitMode === "choose") args.participantIds = selected;
    if (await act("addExpense", args)) {
      setSaved(true);
      setTimeout(done, 750);
    }
  };
  /* Voice list: each item becomes its own purchase, same split,
     date and payer. Stops at the first failure, keeping the rest. */
  const saveAll = async () => {
    if (saved || !voiceItems || voiceItems.length === 0) return;
    if (voiceItems.some((it) => !it.product.trim() || it.price <= 0)) return;
    let remaining = [...voiceItems];
    for (const it of voiceItems) {
      const args: any = { product: it.product, price: String(it.price), date, payerId };
      if (splitMode === "choose") args.participantIds = selected;
      if (!await act("addExpense", args, { silent: true })) {
        setVoiceItems(remaining);
        setVoiceNote(t("Some items could not be added. Please try again."));
        return;
      }
      remaining = remaining.slice(1);
      setVoiceItems(remaining.length > 0 ? remaining : null);
    }
    setSavedCount(voiceItems.length);
    setSaved(true);
    setTimeout(done, 750);
  };
  const voiceTotal = (voiceItems ?? []).reduce((sum, it) => sum + it.price, 0);
  /* Multi-item preview active — from a receipt photo OR from
     voice with many items: the single-item "What did you buy /
     How much" steps hide entirely (2026-12-31: the empty boxes
     below the list confused — typing there added nothing).
     Split, payer and date stay; Add all saves the list. A
     single voice/receipt item fills those boxes as before. */
  const previewActive = !!(voiceItems && voiceItems.length > 0);
  return (
    <>
      <div className="add-head">
        <h1>{t("Add what you bought")}</h1>
        <p>{t("Tap a suggestion or write your own.")}</p>
      </div>
      <div className="add-layout">
        <div className={"voice-bar" + (voice === "listening" || voice === "transcribing" || ocr === "reading" ? " listening" : "")} role="status">
          {ocr === "reading" ? (
            <>
              <span className="voice-mic ocr-spin" aria-hidden="true"><Icon name="camera" size={19} /></span>
              <span className="voice-text">
                <b>{ocrStage === "shrink" ? t("Making the photo smaller…")
                  : ocrStage === "convert" ? t("Converting the photo to JPG…")
                  : ocrStage === "download" ? t("Downloading receipt reader…")
                  : t("Reading the receipt…")}{ocrStage !== "convert" && ocrPct > 0 ? ` ${num(ocrPct)}%` : ""}</b>
                <span>{ocrStage === "convert"
                  ? "HEIC → JPG"
                  : t("Photo stays on your phone. First time takes a little time.")}</span>
              </span>
              <button type="button" className="voice-stop" onClick={cancelOcr}>{t("Stop")}</button>
            </>
          ) : voice === "listening" || voice === "transcribing" ? (
            <>
              <span className="voice-mic pulse" aria-hidden="true"><Icon name="mic" size={19} /></span>
              <span className="voice-bars" aria-hidden="true"><i /><i /><i /><i /></span>
              <span className="voice-text">
                <b>{voice === "transcribing"
                  ? t("Writing down what you said…")
                  : voiceCountdown != null
                  ? t("Say more… {seconds}", { seconds: voiceCountdown })
                  : retrying
                  ? t(listenLang === "bn"
                    ? "Again in Bangla… say it"
                    : "Again in English… say it")
                  : t("Listening… say item and price")}</b>
                {transcript && <span>{num(transcript)}</span>}
              </span>
              {voice === "listening" && (
                <button type="button" className="voice-stop" onClick={stopVoice}>{t("Stop")}</button>
              )}
            </>
          ) : (
            <>
              <button type="button" className="voice-mic-btn" onClick={startVoice}
                aria-label={t("Say it to add")}>
                <Icon name="mic" size={19} /><span>{t("Say it to add")}</span>
              </button>
              <button type="button" className="receipt-btn" onClick={openReceiptPicker}
                aria-label={t("Add from a receipt photo")}>
                <Icon name="camera" size={19} /><span>{t("Receipt")}</span>
              </button>
              <span className="voice-text voice-hint">
                <span>{t("Say it, or photo the receipt")}</span>
              </span>
            </>
          )}
          <input ref={(el) => {
              fileRef.current = el;
              if (el && !(el as any).__cancelWired) {
                (el as any).__cancelWired = true;
                el.addEventListener("cancel", () => {
                  try { localStorage.removeItem("flat-manager-receipt-picking"); } catch { /* noop */ }
                });
              }
            }} type="file" accept="image/*,.heic,.heif,.HEIC,.HEIF,.jpg,.JPG,.jpeg,.JPEG" hidden
            aria-label={t("Add from a receipt photo")}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) pickReceipt(f);
            }} />
          {ocr !== "reading" && (
          <span className="voice-lang" role="group" aria-label={t("Voice language")}>
            {(["bn", "en"] as VoiceLang[]).map((l) => (
              <button type="button" key={l} disabled={voice === "listening" || voice === "transcribing"}
                className={(voice === "listening" || voice === "transcribing" ? listenLang : voiceLang) === l ? "on" : ""}
                aria-pressed={(voice === "listening" || voice === "transcribing" ? listenLang : voiceLang) === l}
                onClick={() => chooseVoiceLang(l)}>
                {l === "bn" ? "বাংলা" : "EN"}
              </button>
            ))}
          </span>
          )}
        </div>
        {ocr === "reading" && (
          <div className="ocr-status" role="status" aria-live="polite">
            {ocrPhoto
              ? <img className="ocr-thumb" src={ocrPhoto} alt="" />
              : <span className="ocr-thumb ocr-thumb-empty"><Icon name="camera" size={20} /></span>}
            <span className="ocr-status-text">
              {ocrStage === "convert" ? (<>
                <b>{t("Converting the photo to JPG…")}</b>
                <span className="heic-convert" aria-hidden="true">
                  <span className="heic-chip from">HEIC</span>
                  <span className="heic-arrow"><Icon name="arrow" size={16} /></span>
                  <span className="heic-chip to">JPG</span>
                </span>
                <span>{t("HEIC photo. One moment — reading starts right after.")}</span>
                <span className="ocr-progress indeterminate" aria-hidden="true">
                  <i />
                </span>
              </>) : (<>
                <b>{t("Photo received. Reading it now…")}</b>
                <span>{ocrStage === "shrink"
                  ? t("Making the photo smaller…")
                  : ocrStage === "download"
                  ? t("Downloading receipt reader…")
                  : `${t("Reading the receipt…")}${ocrPct > 0 ? ` ${num(ocrPct)}%` : ""}`}</span>
                <span className="ocr-progress" aria-hidden="true">
                  <i style={{ width: `${Math.max(4, ocrPct)}%` }} />
                </span>
              </>)}
            </span>
          </div>
        )}
        {ocrNote && ocr !== "reading" && (
          <p ref={ocrNoteRef} className={"ocr-note " + ocrNoteKind}
            role={ocrNoteKind === "error" ? "alert" : "status"}>
            <Icon name={ocrNoteKind === "error" ? "camera" : "check"} size={16} />
            <span>{num(ocrNote)}</span>
          </p>
        )}
        {voiceNote && !ocrNote && voice !== "listening" && voice !== "transcribing" && ocr !== "reading" && (
          <p className="quick-note" role="status">{num(voiceNote)}</p>
        )}
        {voiceItems && voiceItems.length > 0 && (
          <div className="voice-items" role="status">
            <div className="voice-items-head">
              <b>{itemsSource === "receipt"
                ? t("{count} items from the receipt", { count: voiceItems.length })
                : t("{count} items from your voice", { count: voiceItems.length })}</b>
              <span>{t("Fix or remove any wrong item. Same split, date and payer for all.")}</span>
            </div>
            {voiceItems.map((it, i) => (
              <div className="voice-item-row" key={i}>
                <input className="voice-item-name-input" value={it.product}
                  aria-label={t("Item name")} autoComplete="off"
                  onChange={(e) => setVoiceItems(voiceItems.map((x, k) =>
                    k === i ? { ...x, product: e.target.value } : x))} />
                <span className="voice-item-price-wrap">
                  <span aria-hidden="true">৳</span>
                  <input className="voice-item-price-input" type="text" inputMode="decimal"
                    value={num(it.price || "")} aria-label={t("Price")}
                    onChange={(e) => setVoiceItems(voiceItems.map((x, k) =>
                      k === i ? { ...x, price: Number(cleanMoneyInput(e.target.value)) || 0 } : x))} />
                </span>
                <button type="button" className="voice-item-remove"
                  aria-label={t("Remove {product}", { product: it.product })}
                  title={t("Remove {product}", { product: it.product })}
                  onClick={() => {
                    const next = voiceItems.filter((_, k) => k !== i);
                    setVoiceItems(next.length > 0 ? next : null);
                  }}>
                  <Icon name="x" size={15} />
                </button>
              </div>
            ))}
            {itemsSource === "receipt" && receiptAiNote && (
              <p className="voice-items-warn">
                {t("AI read this receipt. It can make mistakes — please check every item and price carefully before you tap Add.")}
              </p>
            )}
            {itemsSource === "receipt" && receiptCloserNote && (
              <p className="voice-items-warn">
                {t("The photo was a little unclear, so please check the items and prices carefully. A closer, straight photo in good light reads better.")}
              </p>
            )}
            {itemsSource === "receipt" && receiptTotal != null && receiptTotal !== voiceTotal && (
              <p className="voice-items-warn">
                {t("Receipt total is {amount}. Please check the list.",
                  { amount: money(receiptTotal * 100) })}
              </p>
            )}
            <div className="voice-items-foot">
              <span>{t("Total")} <b>{money(voiceTotal * 100)}</b></span>
            </div>
          </div>
        )}
        <div className="card add-card compact buy-steps-card">
          {!previewActive && (<>
          <section className="buy-step">
            <div className="buy-step-head">
              <span className="buy-step-num" aria-hidden="true">{num(1)}</span>
              <label htmlFor="add-product">
                <b>{t("What did you buy?")}</b>
                <span>{t("Tap a suggestion or write your own.")}</span>
              </label>
            </div>
            <input id="add-product" className="add-big-input" value={product} autoComplete="off"
              onChange={(e) => setProduct(e.target.value)} placeholder={t("Rice, Chicken, Oil")} />
            <div className="chip-row compact" aria-label={t(hasHistory ? "Most bought in your flat" : "Common items")}>
              {suggestions.map((s) => (
                <button type="button" key={s.name}
                  className={"item-chip" + (product.trim().toLowerCase() === s.name.toLowerCase() ? " on" : "")}
                  aria-pressed={product.trim().toLowerCase() === s.name.toLowerCase()}
                  title={s.count > 0 ? t(s.count === 1 ? "Bought {count} time" : "Bought {count} times", { count: s.count }) : s.name}
                  onClick={() => pick(s)}>
                  <span>{s.name}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="buy-step">
            <div className="buy-step-head">
              <span className="buy-step-num" aria-hidden="true">{num(2)}</span>
              <label htmlFor="add-price">
                <b>{t("How much did it cost?")}</b>
                <span>{each
                  ? t(splitCount === 1
                      ? "Each person pays {amount} · split between {count} person"
                      : "Each person pays {amount} · split between {count} people",
                      { amount: each ?? "", count: splitCount })
                  : t("Write the total price")}</span>
              </label>
            </div>
            <div className="price-wrap add-price-wrap">
              <span className="price-prefix" aria-hidden="true">৳</span>
              <input id="add-price" className="add-big-input" type="text" inputMode="decimal" value={num(price)}
                onChange={(e) => setPrice(cleanMoneyInput(e.target.value))}
                onBlur={() => { if (priceNum > 0) setPrice(String(Math.round(priceNum))); }}
                placeholder={num("600")} />
            </div>
          </section>

          </>)}
          <section className="buy-step">
            <div className="buy-step-head">
              <span className="buy-step-num" aria-hidden="true">{num(previewActive ? 1 : 3)}</span>
              <div className="buy-step-title">
                <b>{t("Split between who?")}</b>
                <span>{t("All flatmates, or choose some people")}</span>
              </div>
            </div>
            <SplitChooser members={active} mode={splitMode} setMode={setSplitMode}
              selected={selected} setSelected={setSelected} payerId={payerId} compact hideLabel />
          </section>

          <div className="add-extra">
            <div className="add-row">
              <label htmlFor={view.me.isAdmin ? "add-payer" : undefined}>{t("Who paid?")}</label>
              {view.me.isAdmin ? (
                <select id="add-payer" className="add-payer-select" value={payerId} onChange={(e) => {
                  setPayerId(e.target.value);
                  if (splitMode === "choose" && !selected.includes(e.target.value))
                    setSelected([e.target.value, ...selected]);
                }}>
                  {active.map((m: any) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              ) : (
                <div className="paid-by-box compact">
                  <Avatar name={view.me.name} small />
                  <span>{t("Paid by you")} <b>({view.me.name})</b></span>
                </div>
              )}
            </div>
            <div className="add-row add-date-row">
              <label htmlFor="add-date">{t("Date")}</label>
              <div className="date-quick compact" role="group" aria-label={t("Quick date")}>
                <button type="button" className={date === today ? "on" : ""} onClick={() => setDate(today)}>{t("Today")}</button>
                <button type="button" className={date === yesterday ? "on" : ""} onClick={() => setDate(yesterday)}>{t("Yesterday")}</button>
              </div>
              <DateField id="add-date" value={date} onChange={setDate} />
            </div>
          </div>
        </div>

        <div className={"add-save-bar compact add-save-stack" + (saved ? " saved" : "")} role="status">
          <div className="add-save-text">
            {saved ? (
              savedCount > 1
                ? <><b>{t("Saved.")}</b><span>{t("{count} items added.", { count: savedCount })}</span></>
                : <><b>{t("Saved.")}</b><span>{t("{product} {amount} added for everyone.", { product: product.trim(), amount: priceNum > 0 ? money(Math.round(priceNum * 100)) : "" })}</span></>
            ) : voiceItems && voiceItems.length > 0 ? (
              <><b>{t("{count} items · {amount}", { count: voiceItems.length, amount: money(voiceTotal * 100) })}</b>
              <span>{t("Same split, date and payer for all.")}</span></>
            ) : ready ? (
              <><b>{product.trim()} · {money(Math.round(priceNum * 100))}</b>
              <span>{t(splitCount === 1 ? "Each pays {amount} · {count} person" : "Each pays {amount} · {count} people", { amount: each ?? "", count: splitCount })}</span></>
            ) : (
              <><b>{t("Almost ready")}</b><span>{t("Write item and price.")}</span></>
            )}
          </div>
          <button className="btn add-save-btn add-big-btn"
            disabled={busy || saved || !!(voiceItems && voiceItems.length > 0 &&
              voiceItems.some((it) => !it.product.trim() || it.price <= 0))}
            onClick={voiceItems && voiceItems.length > 0 ? saveAll : save}>
            {saved ? <><Icon name="check" size={21} />{t("Saved")}</>
              : busy ? t("Saving…")
              : voiceItems && voiceItems.length > 0
                ? <><Icon name="plus" size={21} />{t("Add all {count} items", { count: voiceItems.length })}</>
                : <><Icon name="plus" size={21} />{t("Add this purchase")}</>}
          </button>
        </div>
      </div>
    </>
  );
}

function Purchases({ view, name, act, busy, askConfirm }: any) {
  const PAGE_SIZE = 20;
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState<any>({});
  const [query, setQuery] = useState("");
  const [payerFilter, setPayerFilter] = useState("all");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const canTouch = (e: any) => view.me.isAdmin || e.addedBy === view.me.id;
  const active = view.members.filter((m: any) => m.active);
  const sorted = [...view.expenses].sort((a: any, b: any) =>
    (b.date || "").localeCompare(a.date || "") ||
    (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
  const q = query.trim().toLowerCase();
  const filtered = sorted.filter((e: any) =>
    (payerFilter === "all" || e.payerId === payerFilter) &&
    (!q || e.product.toLowerCase().includes(q) || name(e.payerId).toLowerCase().includes(q)));
  const visible = filtered.slice(0, visibleCount);
  const thisMonth = todayStr().slice(0, 7);
  const monthExpenses = view.expenses
    .filter((e: any) => (e.date || "").startsWith(thisMonth));
  const monthTotal = shareTotal(monthExpenses, view.me.id);
  const myTotal = view.myTotalSpentCents ?? shareTotal(view.expenses, view.me.id);
  const flatTotal = view.flatTotalSpentCents ?? flatTotalFor(view.expenses, view.me.id);
  const myPurchaseCount = view.expenses.filter((e: any) => shareOf(e, view.me.id) > 0).length;
  const youPaid = view.expenses
    .filter((e: any) => e.payerId === view.me.id)
    .reduce((s: number, e: any) => s + e.priceCents, 0);
  const dayLabel = (date: string) => {
    const today = todayStr();
    const y = new Date(); y.setDate(y.getDate() - 1);
    const yesterday = y.toLocaleDateString("en-CA");
    return date === today ? t("Today") : date === yesterday ? t("Yesterday") : fmtDate(date);
  };
  // Group the visible rows by date, recent first, with a day total.
  const groups: { date: string; items: any[]; total: number; myTotal: number }[] = [];
  for (const e of visible) {
    const g = groups.find((x) => x.date === e.date);
    if (g) { g.items.push(e); if (shareOf(e, view.me.id) > 0) g.total += e.priceCents; g.myTotal += shareOf(e, view.me.id); }
    else groups.push({ date: e.date, items: [e], total: shareOf(e, view.me.id) > 0 ? e.priceCents : 0, myTotal: shareOf(e, view.me.id) });
  }
  // Bring the opened edit form into view so Save/Cancel are reachable
  // without hunting below the bottom bar.
  useEffect(() => {
    if (!editId) return;
    const el = document.querySelector(".purchase-edit");
    el?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [editId]);
  const startEdit = (e: any) => {
    const ids = e.participants ?? e.shares.map((s: any) => s.memberId);
    const activeIds = active.map((m: any) => m.id);
    setEditId(e.id);
    setForm({
      product: e.product, price: Math.round(e.priceCents / 100), date: e.date, payerId: e.payerId,
      splitMode: ids.length < activeIds.length ? "choose" : "all",
      selected: ids.filter((id: string) => activeIds.includes(id)),
    });
  };
  return (
    <>
      <div className="add-head due-head">
        <h1>{t("Purchases")}</h1>
        <p>{t("Recent first. Search or filter by who paid.")}</p>
      </div>
      <div className="due-summary purchase-summary" role="status">
        <div className="due-stat get"><span className="purchase-stat-label"><Icon name="receipt" size={13} />{t("Your total spent")}</span><b>{money(myTotal)}</b>
          <small>{t("{count} purchases · Flat {amount}", { count: myPurchaseCount, amount: money(flatTotal) })}</small></div>
        <div className="due-stat month"><span className="purchase-stat-label"><Icon name="calendar" size={13} />{t("Your share this month")}</span><b>{money(monthTotal)}</b>
          <small>{fmtDate(todayStr()).replace(/^[0-9০-৯]+ /, "")}</small></div>
        <div className="due-stat wait"><span className="purchase-stat-label"><Icon name="wallet" size={13} />{t("You paid")}</span><b>{money(youPaid)}</b>
          <small>{t("All time")}</small></div>
      </div>
      <div className="card purchase-tools-card">
        <div className="purchase-tools">
          <div className="purchase-search">
            <Icon name="search" size={17} />
            <input value={query} autoComplete="off" aria-label={t("Search purchases")}
              placeholder={t("Search item or person…")}
              onChange={(e) => { setQuery(e.target.value); setVisibleCount(PAGE_SIZE); }} />
            {query && (
              <button type="button" className="purchase-clear" aria-label={t("Clear search")}
                onClick={() => { setQuery(""); setVisibleCount(PAGE_SIZE); }}>
                <Icon name="x" size={15} />
              </button>
            )}
          </div>
          <select className="purchase-filter" value={payerFilter} aria-label={t("Who paid?")}
            onChange={(e) => { setPayerFilter(e.target.value); setVisibleCount(PAGE_SIZE); }}>
            <option value="all">{t("All flatmates")}</option>
            {active.map((m: any) => (
              <option key={m.id} value={m.id}>{m.id === view.me.id ? t("{name} (you)", { name: m.name }) : m.name}</option>
            ))}
          </select>
        </div>
        {(query || payerFilter !== "all") && view.expenses.length > 0 && (
          <div className="purchase-tools-note">
            <span>{t("{count} purchases", { count: filtered.length })}</span>
            <button type="button" onClick={() => { setQuery(""); setPayerFilter("all"); setVisibleCount(PAGE_SIZE); }}>
              {t("Clear search")}
            </button>
          </div>
        )}
      </div>
      <div className="purchase-groups">
        {view.expenses.length === 0
          ? <Empty icon="receipt" title={t("Nothing bought yet")} text={t("Add your first purchase from the Add purchase section.")} />
          : filtered.length === 0
            ? <Empty icon="search" title={t("No purchase found")} text={t("Try another item or person name.")} />
            : groups.map((g) => (
              <section className="card purchase-group" key={g.date} aria-label={dayLabel(g.date)}>
                <div className="purchase-group-head">
                  <h3>{dayLabel(g.date)}</h3>
                  <span>{g.myTotal === g.total
                    ? t("Your share {amount}", { amount: money(g.myTotal) })
                    : t("Your share {amount} · Flat {flat}", { amount: money(g.myTotal), flat: money(g.total) })}</span>
                </div>
                {g.items.map((e: any) => {
                  const splitIds = e.participants ?? e.shares.map((s: any) => s.memberId);
                  const subset = splitIds.length < active.length;
                  return (
                    <div className="purchase-row" key={e.id}>
                      <Avatar name={name(e.payerId)} small />
                      <div className="purchase-main">
                        <b title={e.product}>{e.product}</b>
                        <span className="purchase-payer">{t("Paid by {name}", { name: name(e.payerId) })}</span>
                      </div>
                      <div className="purchase-side">
                      <div className="purchase-amount">{money(e.priceCents)}</div>
                      {canTouch(e) && editId !== e.id ? (
                        <div className="purchase-actions">
                          <button type="button" className="purchase-icon-btn" disabled={busy}
                            aria-label={t("Change")} title={t("Change")} onClick={() => startEdit(e)}>
                            <Icon name="edit" size={15} />
                          </button>
                          <button type="button" className="purchase-icon-btn danger" disabled={busy}
                            aria-label={t("Delete")} title={t("Delete")}
                            onClick={async () => { const pw = await askConfirm({ title: t("Delete {product}?", { product: e.product }), message: t("Price {amount}. This purchase will be removed for everyone.", { amount: money(e.priceCents) }), actionLabel: t("Delete"), danger: true, passwordPrompt: t("Write your password to delete this purchase") }); if (pw) act("deleteExpense", { id: e.id, password: pw }); }}>
                            <Icon name="trash" size={15} />
                          </button>
                        </div>
                      ) : <span className="purchase-actions-spacer" aria-hidden="true" />}
                      </div>
                        <span className="purchase-tags">
                          <span className={shareOf(e, view.me.id) > 0 ? "purchase-tag share" : "purchase-tag out"}>
                            {shareOf(e, view.me.id) > 0
                              ? t("Your share {amount}", { amount: money(shareOf(e, view.me.id)) })
                              : t("You are not in this split")}
                          </span>
                          <span className="purchase-tag split">
                            <Icon name="users" size={11} />
                            {subset
                              ? t("Split: {names}", { names: splitIds.map((id: string) => name(id)).join(", ") })
                              : t("{count} people", { count: splitIds.length })}
                          </span>
                        </span>
                      {editId === e.id && (
                        <div className="purchase-edit">
                          <div className="edit-grid">
                            <div className="edit-field">
                              <label htmlFor={`edit-item-${e.id}`}>{t("What was bought?")}</label>
                              <input id={`edit-item-${e.id}`} value={form.product}
                                onChange={(ev) => setForm({ ...form, product: ev.target.value })} />
                            </div>
                            <div className="edit-field edit-price">
                              <label htmlFor={`edit-price-${e.id}`}>{t("Price (৳)")}</label>
                              <input id={`edit-price-${e.id}`} type="text" inputMode="decimal"
                                value={num(form.price ?? "")}
                                onChange={(ev) => setForm({ ...form, price: cleanMoneyInput(ev.target.value) })}
                                onBlur={() => { if (Number(form.price) > 0) setForm({ ...form, price: String(Math.round(Number(form.price))) }); }} />
                            </div>
                          </div>
                          <div className="add-row add-date-row edit-date-row">
                            <label htmlFor={`edit-date-${e.id}`}>{t("Date")}</label>
                            <div className="date-quick compact" role="group" aria-label={t("Quick date")}>
                              <button type="button" className={form.date === todayStr() ? "on" : ""}
                                onClick={() => setForm({ ...form, date: todayStr() })}>{t("Today")}</button>
                              <button type="button"
                                className={form.date === new Date(Date.now() - 24 * 3600 * 1000).toLocaleDateString("en-CA") ? "on" : ""}
                                onClick={() => setForm({ ...form, date: new Date(Date.now() - 24 * 3600 * 1000).toLocaleDateString("en-CA") })}>{t("Yesterday")}</button>
                            </div>
                            <DateField id={`edit-date-${e.id}`} value={form.date}
                              onChange={(v: string) => setForm({ ...form, date: v })} />
                          </div>
                          {view.me.isAdmin && (
                            <div className="add-row edit-payer-row">
                              <label htmlFor={`edit-payer-${e.id}`}>{t("Who paid?")}</label>
                              <select id={`edit-payer-${e.id}`} value={form.payerId}
                                onChange={(ev) => setForm({ ...form, payerId: ev.target.value })}>
                                {active.map((m: any) => <option key={m.id} value={m.id}>{m.name}</option>)}
                              </select>
                            </div>
                          )}
                          <SplitChooser members={active} compact
                            mode={form.splitMode ?? "all"}
                            setMode={(mode: string) => setForm({ ...form, splitMode: mode })}
                            selected={form.selected ?? []}
                            setSelected={(selected: string[]) => setForm({ ...form, selected })}
                            payerId={form.payerId} />
                          {Number(form.price) > 0 && (
                            <div className="split-preview edit-split-preview">
                              <span className="split-preview-ico"><Icon name="split" size={16} /></span>
                              <span>{t("Each person pays")} <b>{eachShareText(Number(form.price),
                                form.splitMode === "choose" ? Math.max(1, (form.selected ?? []).length)
                                  : active.length)}</b> {t("· split between {count} people", {
                                count: form.splitMode === "choose" ? Math.max(1, (form.selected ?? []).length)
                                  : active.length })}</span>
                            </div>
                          )}
                          <div className="edit-actions">
                            <button className="btn ghost" onClick={() => setEditId(null)}>{t("Cancel")}</button>
                            <button className="btn" disabled={busy}
                              onClick={async () => {
                                const { splitMode, selected, ...rest } = form;
                                const args: any = { id: e.id, ...rest };
                                args.participantIds = splitMode === "choose" ? selected
                                  : active.map((m: any) => m.id);
                                if (await act("editExpense", args)) setEditId(null);
                              }}><Icon name="check" size={17} />{t("Save")}</button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </section>
            ))}
        {filtered.length > visible.length && (
          <button type="button" className="payment-show-all"
            onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}>
            {t("Show {next} more purchases ({count} left)", { next: Math.min(PAGE_SIZE, filtered.length - visible.length), count: filtered.length - visible.length })}
            <Icon name="chevD" size={15} />
          </button>
        )}
        {visibleCount > PAGE_SIZE && filtered.length > PAGE_SIZE && (
          <button type="button" className="payment-show-all"
            onClick={() => setVisibleCount(PAGE_SIZE)}>
            {t("Show less")}
          </button>
        )}
      </div>
    </>
  );
}

function DueMoney({ view, name, act, busy, show, prefill, clearPrefill, askConfirm }: any) {
  const myDues = view.dues.filter((d: any) => d.fromId === view.me.id);
  const [toId, setToId] = useState(""); const [amount, setAmount] = useState(""); const [note, setNote] = useState("");
  const [method, setMethod] = useState<"cash" | "bkash" | "nagad">("cash");
  const [fromId, setFromId] = useState(view.me.id);
  const [showAllPayments, setShowAllPayments] = useState(false);
  const commentRef = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    const el = commentRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 76)}px`;
  }, [note, toId]);
  useEffect(() => {
    if (prefill) {
      setFromId(prefill.fromId); setToId(prefill.toId);
      setAmount(String(roundTakaCents(payableOf(view, prefill)) / 100));
      clearPrefill();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill, clearPrefill]);
  const payerDues = view.dues.filter((d: any) => d.fromId === fromId);
  useEffect(() => {
    if (payerDues.length === 1 && !toId) { setToId(payerDues[0].toId); setAmount(String(roundTakaCents(payableOf(view, payerDues[0])) / 100)); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromId]);
  const chosenDue = payerDues.find((d: any) => d.toId === toId);
  const chosenWaiting = chosenDue ? waitingOf(view, chosenDue) : 0;
  const chosenPayable = chosenDue ? payableOf(view, chosenDue) : 0;
  const amountCents = Math.round(Number(amount)) * 100; // whole taka
  // Paying more than the due is fine: the extra is advance money.
  const extraAdvanceCents = chosenDue && Number(amount) > 0
    ? Math.max(0, amountCents - chosenPayable) : 0;
  const chosenExtraWaiting = chosenDue
    ? Math.max(0, chosenWaiting - chosenDue.amountCents) : 0;
  const mine = fromId === view.me.id;
  const receiver = view.members.find((m: any) => m.id === toId);
  const receiverNumber = method === "bkash" ? receiver?.bkashNumber
    : method === "nagad" ? receiver?.nagadNumber : null;
  const appName = method === "bkash" ? "bKash" : "Nagad";
  const copyText = async (text: string, okMsg: string) => {
    try { await navigator.clipboard.writeText(text); show(okMsg); return true; }
    catch {
      const ta = document.createElement("textarea");
      ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      let ok = false;
      try { ok = document.execCommand("copy"); } catch { ok = false; }
      ta.remove();
      show(ok ? okMsg : t("Long-press the number to copy it."), !ok);
      return ok;
    }
  };
  /* Copy the receiver number, then open bKash/Nagad. Android: launch
     the app by its official package, Play Store if not installed.
     iPhone: App Store page (shows Open if installed). Other: official
     website. The money itself is sent inside bKash/Nagad — this app
     only copies the number and records the payment. */
  const copyAndOpenApp = async () => {
    if (!receiverNumber) return;
    await copyText(receiverNumber, t("{app} number copied: {number}", { app: appName, number: num(receiverNumber) }));
    const pkg = method === "bkash" ? "com.bKash.customerapp" : "com.konasl.nagad";
    const play = `https://play.google.com/store/apps/details?id=${pkg}`;
    const store = method === "bkash"
      ? "https://apps.apple.com/app/bkash/id1351183172"
      : "https://apps.apple.com/app/nagad/id1471844924";
    const site = method === "bkash" ? "https://www.bkash.com" : "https://nagad.com.bd";
    const ua = navigator.userAgent || "";
    if (/android/i.test(ua)) {
      window.location.href = "intent:#Intent;action=android.intent.action.MAIN;"
        + "category=android.intent.category.LAUNCHER;package=" + pkg
        + ";S.browser_fallback_url=" + encodeURIComponent(play) + ";end";
    } else if (/iphone|ipad|ipod/i.test(ua)) {
      window.open(store, "_blank");
    } else {
      window.open(site, "_blank");
    }
  };
  const youPay = view.dues.filter((d: any) => d.fromId === view.me.id)
    .reduce((sum: number, d: any) => sum + d.amountCents, 0);
  const youGet = view.dues.filter((d: any) => d.toId === view.me.id)
    .reduce((sum: number, d: any) => sum + d.amountCents, 0);
  const waitingMine = view.payments.filter((p: any) =>
    p.status === "waiting" && (p.fromId === view.me.id || p.toId === view.me.id));
  const waitingTotal = waitingMine.reduce((sum: number, p: any) => sum + p.amountCents, 0);
  const waitingForMe = waitingMine.filter((p: any) => p.toId === view.me.id).length;
  // Bottom payments list: waiting (action needed) first, then finished.
  // Finished shows only the recent 5 until "Show all payments" is tapped.
  const sortedPayments = [...view.payments].sort((a: any, b: any) =>
    (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
  const waitingPayments = sortedPayments.filter((p: any) => p.status === "waiting");
  const finishedPayments = sortedPayments.filter((p: any) => p.status !== "waiting");
  const visibleFinished = showAllPayments ? finishedPayments : finishedPayments.slice(0, 5);
  const renderPayment = (p: any) => {
    const canDecide = p.status === "waiting" && (p.toId === view.me.id || view.me.isAdmin) && p.fromId !== view.me.id;
    const canDelete = canDecide ? view.me.isAdmin
      : ((p.status === "confirmed" && view.me.isAdmin) ||
        (p.status !== "confirmed" && (view.me.isAdmin || p.addedBy === view.me.id)));
    const statusText = p.status === "confirmed" ? t("Got the money")
      : p.status === "waiting" ? t("Waiting for {name}", { name: name(p.toId) })
      : t("Did not get the money");
    const deleteBtn = canDelete ? (
      <button type="button" className="payment-delete-btn" disabled={busy}
        aria-label={t("Delete")} title={t("Delete")}
        onClick={async () => { const pw = await askConfirm(p.status === "confirmed"
          ? { title: t("Delete this finished payment?"), message: t("If you delete this, the due will come back."), actionLabel: t("Delete"), danger: true, passwordPrompt: t("Write your password to delete this payment") }
          : { title: t("Delete this payment?"), message: t("This payment record will be removed."), actionLabel: t("Delete"), danger: true, passwordPrompt: t("Write your password to delete this payment") }); if (pw) act("deletePayment", { id: p.id, password: pw }); }}>
        <Icon name="trash" size={15} />
      </button>
    ) : null;
    return (
      <div className="payment-row" key={p.id}>
        <span className="due-avatars" aria-hidden="true">
          <Avatar name={name(p.fromId)} small />
          <Avatar name={name(p.toId)} small />
        </span>
        <div className="payment-main">
          <b title={t("{from} paid {to}", { from: name(p.fromId), to: name(p.toId) })}>
            {name(p.fromId)} <span className="due-name-arrow">→</span> {name(p.toId)}
          </b>
          <span className="payment-sub">
            <span className="payment-method">{t(p.method === "bkash" ? "bKash" : p.method === "nagad" ? "Nagad" : "Cash")}</span>
            <span className={"payment-status-text " + p.status}>· {statusText}</span>
            <span className="payment-date">· {fmtTime(p.createdAt)}</span>
          </span>
          {p.note && <span className="payment-comment"><Icon name="message" size={14} /><span><b>{t("Comment")}:</b> {num(p.note)}</span></span>}
        </div>
        <div className="payment-side">
          <div className="payment-amount">{money(p.amountCents)}</div>
          {!canDecide && deleteBtn}
        </div>
        {!canDecide && p.status === "waiting" && p.fromId === view.me.id && !!view.pushPublicKey && (
          <div className="payment-actions">
            <ConfirmRemindButton view={view} payment={p} receiverName={name(p.toId)}
              act={act} busy={busy} className="btn payment-action-btn due-remind confirm-remind" />
          </div>
        )}
        {canDecide && (
          <div className="payment-actions">
            <button className="btn payment-action-btn" disabled={busy}
              onClick={() => act("decidePayment", { id: p.id, confirm: true })}>{t("I got the money")}</button>
            <button className="btn danger-ghost payment-action-btn" disabled={busy}
              onClick={async () => { if (await askConfirm({ title: t("You did not get the money?"), message: t("The due will stay. The other person can pay again."), actionLabel: t("Yes, I did not get it"), danger: true })) act("decidePayment", { id: p.id, confirm: false }); }}>
              {t("I did not get it")}
            </button>
            {deleteBtn}
          </div>
        )}
      </div>
    );
  };
  return (
    <>
      <div className="add-head due-head">
        <h1>{t("Due money")}</h1>
        <p>{t("A due clears only when the other person says: “I got the money.”")}</p>
      </div>
      <div className="due-summary due-summary-hero" role="status">
        <div className="due-stat pay"><span className="due-stat-label"><Icon name="wallet" size={14} />{t("You pay")}</span><b>{money(youPay)}</b></div>
        <div className="due-stat get"><span className="due-stat-label"><Icon name="check" size={14} />{t("You get")}</span><b>{money(youGet)}</b></div>
        <div className="due-stat wait"><span className="due-stat-label"><Icon name="clock" size={14} />{t("Waiting")}</span><b>{money(waitingTotal)}</b>
          <small>{waitingForMe > 0 ? t("{count} to confirm", { count: waitingForMe })
            : t(waitingMine.length > 0 ? "To confirm" : "Nothing waiting")}</small></div>
      </div>
      <div className="card due-card who-pay-card">
        <div className="card-head who-pay-head">
          <span className="who-pay-ico" aria-hidden="true"><Icon name="swap" size={20} /></span>
          <h2>{t("Who will pay whom")}</h2>
        </div>
        {view.dues.length === 0 && <Empty icon="check" title={t("All settled")} text={t("Nobody has any due. Great — the flat money is fully clear.")} />}
        {view.dues.map((d: any, i: number) => (
          <DueRow key={i} view={view} name={name} line={d} act={act} busy={busy}
            goPay={(l: any) => { setFromId(l.fromId); setToId(l.toId); setAmount(String(roundTakaCents(payableOf(view, l)) / 100));
              requestAnimationFrame(() => document.getElementById("record-payment")
                ?.scrollIntoView({ behavior: "smooth", block: "start" })); }} />
        ))}
      </div>
      <div className="card due-card record-pay-card" id="record-payment" style={{ maxWidth: 560 }}>
        <div className="record-pay-head">
          <span className="record-pay-ico" aria-hidden="true"><Icon name="wallet" size={19} /></span>
          <div className="record-pay-title">
            <h2>{t("Record a payment")}</h2>
            <p>{t("Paid part of your due? Change only the amount. Paid more? The extra stays as advance.")}</p>
          </div>
          {chosenDue && chosenPayable > 0 && (
            <div className="record-pay-can">
              <span>{t("Still to pay")}</span><b>{money(chosenPayable)}</b>
            </div>
          )}
        </div>
        {payerDues.length === 0 ? (
          <Empty icon="check" title={t("No due")} text={fromId === view.me.id ? t("You have no due. Nothing to pay.") : t("{name} has no due.", { name: name(fromId) })} />
        ) : (
          <>
            <div className="record-who" aria-label={t("Who will pay whom")}>
              <div className="record-person">
                <Avatar name={name(fromId)} small />
                <div className="record-person-main">
                  <span>{t("Who paid?")}</span>
                  {view.me.isAdmin ? (
                    <select aria-label={t("Who paid?")} value={fromId}
                      onChange={(e) => { setFromId(e.target.value); setToId(""); setAmount(""); }}>
                      {view.members.filter((m: any) => m.active).map((m: any) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <b>{name(fromId)}</b>
                  )}
                </div>
              </div>
              <span className="record-who-arrow" aria-hidden="true"><Icon name="arrow" size={17} /></span>
              <div className="record-person">
                <Avatar name={toId ? name(toId) : "?"} small />
                <div className="record-person-main">
                  <span>{t("Paid to")}</span>
                  <select aria-label={t("Paid to")} value={toId} onChange={(e) => {
                    setToId(e.target.value);
                    const d = payerDues.find((x: any) => x.toId === e.target.value);
                    if (d) setAmount(String(roundTakaCents(payableOf(view, d)) / 100));
                  }}>
                    <option value="">{t("Choose a person")}</option>
                    {payerDues.map((d: any) => (
                      <option key={d.toId} value={d.toId}>
                        {name(d.toId)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
            {chosenDue && chosenPayable <= 0 ? (
              <p className="pay-all-waiting record-all-waiting">
                <Icon name="clock" size={17} />
                <span>{chosenExtraWaiting > 0
                  ? (mine
                    ? t("Your due and {amount} extra advance are waiting for {name} to confirm.", { amount: money(chosenExtraWaiting), name: name(toId) })
                    : t("{from}'s due and {amount} extra advance are waiting for {to} to confirm.", { from: name(fromId), amount: money(chosenExtraWaiting), to: name(toId) }))
                  : mine
                  ? t("All your due is waiting for {name} to confirm.", { name: name(toId) })
                  : t("All of {from}'s due is waiting for {to} to confirm.", { from: name(fromId), to: name(toId) })}</span>
              </p>
            ) : (
              <>
                <div className="record-amount-head">
                  <label htmlFor="record-amount">{t("Amount (৳)")}</label>
                  {chosenDue && (
                    <span className="record-due-meta">
                      {t("Due {amount}", { amount: money(chosenDue.amountCents) })}
                      {chosenWaiting > 0 && <> · {t("Waiting {amount}", { amount: money(chosenWaiting) })}</>}
                    </span>
                  )}
                </div>
                <div className="price-wrap record-amount">
                  <span className="price-prefix">৳</span>
                  <input id="record-amount" type="text" inputMode="decimal"
                    aria-describedby={extraAdvanceCents > 0 ? "record-amount-advance" : undefined}
                    value={num(amount)} onChange={(e) => setAmount(cleanMoneyInput(e.target.value))}
                    onBlur={() => { if (Number(amount) > 0) setAmount(String(Math.round(Number(amount)))); }} />
                </div>
                {extraAdvanceCents > 0 ? (
                  <p className="record-amount-note record-advance-note" id="record-amount-advance">
                    {t("This is {amount} more than the due. After {name} confirms, the extra will stay as advance — your next due to {name} will be less by this amount.",
                      { amount: money(extraAdvanceCents), name: name(toId) })}
                  </p>
                ) : chosenDue && Number(amount) > 0 && amountCents < chosenPayable ? (
                  <p className="record-amount-note">
                    {t("After this, {amount} will stay due.", { amount: money(chosenPayable - amountCents) })}
                  </p>
                ) : null}
                <div className="date-quick pay-method record-method" role="group" aria-label={t("How did you pay?")}>
                  {(["cash", "bkash", "nagad"] as const).map((m) => (
                    <button type="button" key={m} className={method === m ? "on" : ""}
                      aria-pressed={method === m} onClick={() => setMethod(m)}>
                      {t(m === "cash" ? "Cash" : m === "bkash" ? "bKash" : "Nagad")}
                    </button>
                  ))}
                </div>
                {method !== "cash" && chosenDue && (
                  <div className="pay-send-box record-send-box">
                    {receiverNumber ? (
                      <>
                        <div className="pay-send-top">
                          <div className="pay-send-number-wrap">
                            <span>{t("{name}'s {app} number", { name: name(toId), app: appName })}</span>
                            <b className="pay-send-number">{num(receiverNumber)}</b>
                          </div>
                          <div className="pay-send-amount">
                            <span>{t("Amount to write")}</span>
                            <b>{Number(amount) > 0 ? money(amountCents) : "—"}</b>
                          </div>
                        </div>
                        <p className="pay-send-only">
                          <Icon name="alert" size={16} />
                          <span>{t("Use Send Money only. Not Payment, not Cash Out.")}</span>
                        </p>
                        <ol className="pay-steps record-steps">
                          <li>{t("Copy the number and open {app}.", { app: appName })}</li>
                          <li>{t("Tap Send Money and paste the number.")}</li>
                          <li>{t("Write {amount} and your PIN.", { amount: Number(amount) > 0 ? money(amountCents) : "৳…" })}</li>
                          <li>{t("Come back and tap “I paid”.")}</li>
                        </ol>
                        <div className="pay-send-actions record-send-actions">
                          <button type="button" className="btn pay-open-btn" disabled={busy}
                            onClick={copyAndOpenApp}>
                            <Icon name="copy" size={16} />{t("Copy & open {app}", { app: appName })}
                          </button>
                          <button type="button" className="btn ghost record-copy-amount"
                            aria-label={t("Copy amount")} title={t("Copy amount")}
                            disabled={busy || !(Number(amount) > 0)}
                            onClick={() => copyText(String(Math.round(Number(amount))), t("Amount copied: {amount}", { amount: money(amountCents) }))}>
                            <Icon name="copy" size={15} />{t("Amount")}
                          </button>
                        </div>
                      </>
                    ) : (
                      <p className="pay-send-missing">
                        {t("{name} has not saved a {app} number yet. Ask {name} to add it in More → Your account. You can still pay cash, then tap “I paid”.",
                          { name: name(toId), app: appName })}
                      </p>
                    )}
                  </div>
                )}
                <div className="record-comment">
                  <div className="record-comment-head">
                    <label htmlFor="record-comment">{t("Comment (optional)")}</label>
                  </div>
                  <div className="record-comment-box">
                    <Icon name="message" size={17} />
                    <textarea id="record-comment" ref={commentRef} className="record-comment-input" value={note}
                      rows={1} maxLength={160}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder={t("How / when, or TrxID…")} />
                    {note.length >= 120 && <span className="record-comment-count">{num(`${note.length}/160`)}</span>}
                  </div>
                </div>
                <button className="btn record-paid-btn"
                  disabled={busy || !toId || !(Number(amount) > 0)}
                  onClick={async () => {
                    if (await act("recordPayment", { fromId, toId, amount, note, method })) {
                      setAmount(""); setNote(""); setToId(""); setMethod("cash");
                    }
                  }}>
                  <Icon name="check" size={19} />
                  <span>{toId ? t("I paid {name}", { name: name(toId) }) : t("I paid")}</span>
                  {Number(amount) > 0 && <b>{money(amountCents)}</b>}
                </button>
                {toId && (
                  <p className="record-confirm-note">
                    {t("{name} will confirm after you tap “I paid”.", { name: name(toId) })}
                  </p>
                )}
              </>
            )}
          </>
        )}
      </div>
      <div className="card due-card payments-card">
        <div className="card-head compact"><div>
          <h2>{t("Payments")}</h2>
        </div></div>
        {view.payments.length === 0 ? (
          <Empty icon="swap" title={t("No payment yet")} text={t("When someone pays a due, it will show here.")} />
        ) : (
          <>
            {waitingPayments.length > 0 && (
              <section className="payment-group" aria-label={t("Waiting for confirmation")}>
                <h3 className="payment-group-head">{t("Waiting for confirmation")}</h3>
                {waitingPayments.map(renderPayment)}
              </section>
            )}
            {finishedPayments.length > 0 && (
              <section className="payment-group" aria-label={t("Finished payments")}>
                <h3 className="payment-group-head">{t("Finished payments")}</h3>
                {visibleFinished.map(renderPayment)}
                {finishedPayments.length > 5 && (
                  <button type="button" className="payment-show-all"
                    aria-expanded={showAllPayments}
                    onClick={() => setShowAllPayments((v) => !v)}>
                    {showAllPayments
                      ? t("Show less")
                      : t("Show all payments ({count})", { count: finishedPayments.length })}
                    <Icon name="chevD" size={15} />
                  </button>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </>
  );
}

function Monthly({ view, name, onBack }: any) {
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
    const map: Record<number, { total: number; myTotal: number; items: any[] }> = {};
    for (const e of monthExpenses) {
      const day = new Date(e.date + "T12:00:00").getDate();
      map[day] = map[day] ?? { total: 0, myTotal: 0, items: [] };
      if (shareOf(e, view.me.id) > 0) map[day].total += e.priceCents;
      map[day].myTotal += shareOf(e, view.me.id);
      map[day].items.push(e);
    }
    return map;
  }, [monthExpenses, view.me.id]);
  const monthTotal = flatTotalFor(monthExpenses, view.me.id);
  const myMonthTotal = shareTotal(monthExpenses, view.me.id);
  const myMonthCount = monthExpenses.filter((e: any) => shareOf(e, view.me.id) > 0).length;
  const activeMembers = view.members.filter((m: any) => m.active);
  const paidBy = activeMembers.map((m: any) => ({
    member: m,
    paid: monthExpenses.filter((e: any) => e.payerId === m.id)
      .reduce((s: number, e: any) => s + e.priceCents, 0),
    share: shareTotal(monthExpenses, m.id),
  })).sort((x: any, y: any) => y.share - x.share);
  const maxShare = Math.max(1, ...paidBy.map((x: any) => x.share));
  const topItems = useMemo(() => {
    const map = new Map<string, { label: string; count: number; total: number }>();
    for (const e of monthExpenses) {
      if (shareOf(e, view.me.id) <= 0) continue;
      const key = String(e.product).trim().toLowerCase();
      const cur = map.get(key) ?? { label: e.product, count: 0, total: 0 };
      cur.count += 1; cur.total += e.priceCents; map.set(key, cur);
    }
    return [...map.values()].sort((x, y) => y.total - x.total).slice(0, 5);
  }, [monthExpenses, view.me.id]);
  const move = (dir: number) => {
    const d = new Date(ym.y, ym.m + dir, 1);
    setYm({ y: d.getFullYear(), m: d.getMonth() }); setPickedDay(null);
  };
  const picked = pickedDay ? byDay[pickedDay] : null;
  const isThisMonth = ym.y === now.getFullYear() && ym.m === now.getMonth();
  const monthLabel = num(first.toLocaleDateString(dateLocale(), { month: "long", year: "numeric" }));
  /* PDF report: print-to-PDF styled view (browser Save as PDF).
     Flat-wide numbers for the chosen month; who-pays-whom is now. */
  const flatMonthTotal = monthExpenses.reduce((s: number, e: any) => s + e.priceCents, 0);
  const reportPurchases = [...monthExpenses].sort((a: any, b: any) =>
    String(a.date).localeCompare(String(b.date))
    || (Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0));
  const printReport = () => {
    const old = document.title;
    document.title = `Flat Manager - ${view.flatName ?? ""} - ${monthLabel}`;
    const restore = () => { document.title = old; window.removeEventListener("afterprint", restore); };
    window.addEventListener("afterprint", restore);
    window.print();
    setTimeout(restore, 1000);
  };
  return (
    <>
      <PageHead onBack={onBack} title={t("Monthly")}
        sub={t("No monthly reset. Totals keep going. Tap a day to see that day's purchases.")} />
      <div className="month-summary">
        <div className="month-nav">
          <button className="icon-btn" aria-label={t("Month before")} onClick={() => move(-1)}>
            <Icon name="chevL" size={19} />
          </button>
          <h2>{monthLabel}</h2>
          <button className="icon-btn" aria-label={t("Next month")} onClick={() => move(1)}>
            <Icon name="chevR" size={19} />
          </button>
          {!isThisMonth && (
            <button className="btn ghost small month-today-btn"
              onClick={() => { setYm({ y: now.getFullYear(), m: now.getMonth() }); setPickedDay(now.getDate()); }}>
              {t("This month")}
            </button>
          )}
        </div>
        <div className="month-stats">
          <div className="month-stat hero">
            <span>{t("Your total this month")}</span><b>{money(myMonthTotal)}</b>
          </div>
          <div className="month-stat">
            <span>{t("Flat total this month")}</span><b>{money(monthTotal)}</b>
          </div>
          <div className="month-stat">
            <span>{t("Your purchases")}</span><b>{num(myMonthCount)}</b>
          </div>
        </div>
        <p className="month-alltime">{t("Your total spent all time:")} <b>{money(view.myTotalSpentCents ?? shareTotal(view.expenses, view.me.id))}</b> {t("· Flat total {amount}", { amount: money(view.flatTotalSpentCents ?? flatTotalFor(view.expenses, view.me.id)) })}</p>
        <button type="button" className="month-pdf-btn" onClick={printReport}>
          <Icon name="download" size={17} />
          <span>{t("Download PDF report")}</span>
          <small>{t("Choose “Save as PDF”")}</small>
        </button>
      </div>
      <div className="month-layout">
        <div className="month-col">
          <div className="card month-card">
            <div className="cal">
              {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div className="cal-head" key={d}>{t(d)}</div>)}
              {Array.from({ length: startBlank }).map((_, i) => <div className="cal-day empty" key={"b" + i} />)}
              {Array.from({ length: daysInMonth }).map((_, i) => {
                const day = i + 1;
                const info = byDay[day];
                return (
                  <button key={day} onClick={() => setPickedDay(day)}
                    aria-label={`${num(day)} ${monthLabel}${info ? t(", your share {amount}, flat total {flat}", { amount: money(info.myTotal), flat: money(info.total) }) : ""}`}
                    className={"cal-day" + (isThisMonth && day === now.getDate() ? " today" : "") + (pickedDay === day ? " picked" : "")}>
                    <span className="cal-num">{num(day)}</span>
                    {info && <><span className="cal-total">{info.myTotal >= 100000
                      ? num(`৳${Math.round(info.myTotal / 100000)}k`)
                      : money(info.myTotal)}</span><span className="cal-dot" /></>}
                  </button>
                );
              })}
            </div>
          </div>
          {pickedDay && (
            <div className="card month-card">
              <div className="month-day-head">
                <h2>{num(pickedDay)} {monthLabel}</h2>
                {picked && <b>{picked.myTotal === picked.total
                  ? t("Your share {amount}", { amount: money(picked.myTotal) })
                  : t("Your share {amount} · Flat {flat}", { amount: money(picked.myTotal), flat: money(picked.total) })}</b>}
              </div>
              {!picked && <p className="month-empty">{t("Nothing bought this day.")}</p>}
              {picked?.items.map((e: any) => {
                const splitIds = e.participants ?? e.shares.map((x: any) => x.memberId);
                return (
                <div className="month-item-row" key={e.id}>
                  <Avatar name={name(e.payerId)} />
                  <div className="month-item-id">
                    <b>{e.product}</b>
                    <span>{t("Paid by {name}", { name: name(e.payerId) })} · {shareOf(e, view.me.id) > 0
                      ? t("Your share {amount}", { amount: money(shareOf(e, view.me.id)) })
                      : t("You are not in this split")}
                      {splitIds.length < activeMembers.length
                        ? t(" · Split: {names}", { names: splitIds.map((id: string) => name(id)).join(", ") })
                        : t(" · {count} people", { count: splitIds.length })}</span>
                  </div>
                  <b className="month-item-amount">{money(e.priceCents)}</b>
                </div>
                );
              })}
            </div>
          )}
        </div>
        <div className="month-col">
          <div className="card month-card">
            <div className="card-head"><div><h2>{t("This month, person by person")}</h2>
            <p className="sub">{t("Each flatmate's total expense (own share) and money paid this month.")}</p></div></div>
            {paidBy.map(({ member: m, paid, share }: any) => (
              <div className="month-person" key={m.id}>
                <Avatar name={m.name} />
                <div className="month-person-id">
                  <div className="month-person-top">
                    <b>{m.name}</b>
                    <span className="month-person-money">
                      <span>{t("Total expense")}</span> <b>{money(share)}</b>
                    </span>
                  </div>
                  <div className="month-person-sub">{t("Paid this month")} {money(paid)}</div>
                  <div className="month-bar" role="img"
                    aria-label={t("{name} total expense {percent}% of this month", { name: m.name, percent: monthTotal ? Math.round(share / monthTotal * 100) : 0 })}>
                    <span style={{ width: `${Math.round(share / maxShare * 100)}%` }} />
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="card month-card">
            <div className="card-head"><div><h2>{t("Top items this month")}</h2>
            <p className="sub">{t("Flat total for each item this month.")}</p></div></div>
            {topItems.length === 0 && <p className="month-empty">{t("No purchase this month yet.")}</p>}
            {topItems.map((item, i) => (
              <div className="month-top-row" key={item.label + i}>
                <span className="month-rank">{num(i + 1)}</span>
                <div className="month-item-id">
                  <b>{item.label}</b>
                  <span>{t(item.count === 1 ? "{count} time" : "{count} times", { count: item.count })}</span>
                </div>
                <b className="month-item-amount">{money(item.total)}</b>
              </div>
            ))}
          </div>
        </div>
      </div>
      {/* Print-only PDF report (Download PDF report button above) */}
      <div className="print-report" aria-hidden="true">
        <div className="pr-head">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.svg" alt="" width={46} height={46} />
          <div>
            <h1>{t("Monthly report")} — {monthLabel}</h1>
            <p>{view.flatName ?? "Flat Manager"} · Flat Manager · {fmtDate(todayStr())}</p>
          </div>
        </div>
        <div className="pr-summary">
          <div><span>{t("Flat total this month")}</span><b>{money(flatMonthTotal)}</b></div>
          <div><span>{t("Your total this month")}</span><b>{money(myMonthTotal)}</b></div>
          <div><span>{t("Purchases")}</span><b>{num(reportPurchases.length)}</b></div>
        </div>
        <h2>{t("This month, person by person")}</h2>
        <table className="pr-table">
          <thead><tr>
            <th>{t("Name")}</th><th>{t("Paid")}</th><th>{t("Total expense")}</th>
            <th>{t("Balance this month")}</th><th>{t("Balance now")}</th>
          </tr></thead>
          <tbody>
            {paidBy.map(({ member: m, paid, share }: any) => (
              <tr key={m.id}>
                <td>{m.name}</td><td>{money(paid)}</td><td>{money(share)}</td>
                <td>{paid - share >= 0 ? "+" : "−"}{money(Math.abs(paid - share))}</td>
                <td>{(m.balanceCents ?? 0) >= 0 ? "+" : "−"}{money(Math.abs(m.balanceCents ?? 0))}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <h2>{t("Who will pay whom")}</h2>
        {(view.dues ?? []).length === 0
          ? <p>{t("All settled")}. {t("Nobody has any due. Great — the flat money is fully clear.")}</p>
          : (
            <table className="pr-table">
              <tbody>
                {(view.dues ?? []).map((d: any, i: number) => (
                  <tr key={i}>
                    <td>{t("{from} will pay {to}", { from: name(d.fromId), to: name(d.toId) })}</td>
                    <td>{money(d.amountCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        <h2>{t("Purchases")} — {monthLabel}</h2>
        {reportPurchases.length === 0
          ? <p>{t("No purchase this month yet.")}</p>
          : (
            <table className="pr-table">
              <thead><tr>
                <th>{t("Date")}</th><th>{t("Item")}</th><th>{t("Paid by")}</th>
                <th>{t("Split")}</th><th>{t("Amount")}</th>
              </tr></thead>
              <tbody>
                {reportPurchases.map((e: any) => {
                  const splitIds = e.participants ?? e.shares.map((x: any) => x.memberId);
                  return (
                    <tr key={e.id}>
                      <td>{fmtDate(e.date)}</td><td>{e.product}</td>
                      <td>{name(e.payerId)}</td>
                      <td>{splitIds.length >= activeMembers.length
                        ? t("All flatmates")
                        : splitIds.map((id: string) => name(id)).join(", ")}</td>
                      <td>{money(e.priceCents)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        <p className="pr-foot">{t("Made with Flat Manager. Amounts are whole taka.")}</p>
      </div>
    </>
  );
}

/* History rows: the server stores one easy-English sentence per change
   (who did what, with amounts and old → new values). The page reads
   that sentence back into a compact row — icon, who did what, amount
   on the right, time — and translates the known sentences in Bangla.
   Unknown/old sentences still show in full, never hidden. */
type HistoryKind = "purchase" | "payment" | "member";
type HistoryChange = { label: string; from: string; to: string };
const HISTORY_AMOUNT = "(৳[0-9,]+(?:\\.[0-9]+)?)";
function historyInfo(text: string): {
  kind: HistoryKind; icon: string; tone: string;
  title: string; detail: string; amount: string; changes: HistoryChange[];
} {
  const base = { detail: "", amount: "", changes: [] as HistoryChange[] };
  // Old history may hold poisha amounts: show whole taka only.
  text = text.replace(/৳([0-9,]+(?:\.[0-9]+)?)/g, (_m, amt: string) =>
    money(Math.round(Number(amt.replace(/,/g, "")) * 100)));
  let m: RegExpMatchArray | null;
  // Purchase added
  m = text.match(new RegExp(`^(.+?) added (.+?) ${HISTORY_AMOUNT} \\(paid by (.+?)\\)\\.(?: Split between (.+?)\\.)? Each person pays ${HISTORY_AMOUNT}(?:–${HISTORY_AMOUNT})?\\.$`));
  if (m) return { ...base, kind: "purchase", icon: "receipt", tone: "purchase",
    title: t("{name} added {product}", { name: m[1], product: m[2] }),
    detail: t("Paid by {name}", { name: m[4] }) + " · " +
      t("Each person pays {amount}", { amount: m[7] ? `${num(m[6])}–${num(m[7])}` : num(m[6]) }) +
      (m[5] ? " · " + t("Split: {names}", { names: m[5] }) : ""),
    amount: num(m[3]) };
  // Purchase changed, with old → new values
  m = text.match(/^(.+?) changed a purchase\. (.+)$/);
  if (m) {
    const rest = m[2].replace(/\.$/, "");
    const changes: HistoryChange[] = [];
    const re = /(Split between|Name|Price|Date|Paid by): (.+?) → (.+?)(?=\. (?:Split between|Name|Price|Date|Paid by): |$)/g;
    for (const c of rest.matchAll(re)) {
      const value = (v: string) =>
        c[1] === "Date" ? fmtDate(v) : c[1] === "Price" ? num(v) : v;
      changes.push({ label: t(c[1]), from: value(c[2]), to: value(c[3]) });
    }
    const price = changes.find((c) => c.label === t("Price"));
    return { ...base, kind: "purchase", icon: "edit", tone: "purchase",
      title: t("{name} changed a purchase", { name: m[1] }),
      detail: changes.length ? "" : t(rest === "No change" ? "No change." : rest),
      amount: price ? price.to : "", changes };
  }
  // Purchase deleted
  m = text.match(new RegExp(`^(.+?) deleted (.+?) ${HISTORY_AMOUNT} \\(paid by (.+?)\\)\\.$`));
  if (m) return { ...base, kind: "purchase", icon: "trash", tone: "danger",
    title: t("{name} deleted {product}", { name: m[1], product: m[2] }),
    detail: t("Paid by {name}", { name: m[4] }), amount: num(m[3]) };
  // Payment recorded, waiting for confirmation
  m = text.match(new RegExp(`^(.+?) said: I paid (.+?) ${HISTORY_AMOUNT} by (.+?)(?:\\. Comment: (.+)| \\((.+)\\))?\\. Waiting for (.+?) to confirm he got the money\\.(?: ${HISTORY_AMOUNT} is extra advance after confirmation\\.)?$`));
  if (m) return { ...base, kind: "payment", icon: "clock", tone: "payment",
    title: t("{from} paid {to}", { from: m[1], to: m[2] }),
    detail: t(m[4]) + " · " + t("Waiting for {name} to confirm", { name: m[7] }) +
      (m[8] ? " · " + t("{amount} extra advance", { amount: num(m[8]) }) : "") +
      ((m[5] || m[6]) ? " · " + t("Comment") + ": " + num(m[5] || m[6]) : ""),
    amount: num(m[3]) };
  // Payment confirmed / not received
  m = text.match(new RegExp(`^(.+?) confirmed he got ${HISTORY_AMOUNT} from (.+?)\\. This payment is finished\\.$`));
  if (m) return { ...base, kind: "payment", icon: "check", tone: "payment",
    title: t("{name} confirmed the money", { name: m[1] }),
    detail: t("From {name}", { name: m[3] }) + " · " + t("Finished"),
    amount: num(m[2]) };
  m = text.match(new RegExp(`^(.+?) said: I did not get ${HISTORY_AMOUNT} from (.+?)\\.$`));
  if (m) return { ...base, kind: "payment", icon: "alert", tone: "danger",
    title: t("{name} did not get the money", { name: m[1] }),
    detail: t("From {name}", { name: m[3] }), amount: num(m[2]) };
  // Payment deleted
  m = text.match(new RegExp(`^(.+?) deleted a payment: (.+?) paid (.+?) ${HISTORY_AMOUNT} \\((.+)\\)\\.$`));
  if (m) return { ...base, kind: "payment", icon: "trash", tone: "danger",
    title: t("{name} deleted a payment", { name: m[1] }),
    detail: `${m[2]} → ${m[3]} · ` + t(
      m[5] === "was finished, so the due came back" ? "Was finished, so the due came back"
      : m[5] === "waiting" ? "Waiting" : m[5] === "rejected" ? "Did not get the money" : m[5]),
    amount: num(m[4]) };
  // Flat name changed, old → new
  m = text.match(/^(.+?) changed the flat name: (.+) → (.+)\.$/);
  if (m) return { ...base, kind: "member", icon: "building", tone: "member",
    title: t("{name} changed the flat name", { name: m[1] }),
    changes: [{ label: t("Flat name"), from: m[2], to: m[3] }] };
  // Members, roles, account and flat events
  const member = (icon: string, title: string, detail = "") =>
    ({ ...base, kind: "member" as HistoryKind, icon, tone: "member", title, detail });
  if ((m = text.match(/^(.+?) joined the flat\.$/)))
    return member("users", t("{name} joined the flat", { name: m[1] }));
  if ((m = text.match(/^(.+?) created the flat "(.+)" and is the main manager\.$/)))
    return member("building", t("{name} created the flat", { name: m[1] }),
      m[2] + " · " + t("Main manager"));
  if ((m = text.match(/^(.+?) made (.+?) a manager\./)))
    return member("shield", t("{name} made {other} a manager", { name: m[1], other: m[2] }));
  if ((m = text.match(/^(.+?) removed (.+?)'s manager role\./)))
    return member("users", t("{name} removed {other}'s manager role", { name: m[1], other: m[2] }),
      t("{name} is a normal member now", { name: m[2] }));
  if ((m = text.match(/^(.+?) \(manager\) made a one-time code for (.+?) to set a new password\.$/)))
    return member("shield", t("{name} made a one-time code for {other}", { name: m[1], other: m[2] }));
  if ((m = text.match(/^(.+?) logged in with a one-time code/)))
    return member("shield", t("{name} logged in with a one-time code", { name: m[1] }));
  if ((m = text.match(/^(.+?) set a new password\.$/)))
    return member("shield", t("{name} set a new password", { name: m[1] }));
  if ((m = text.match(/^(.+?) changed his password\.$/)))
    return member("shield", t("{name} changed the password", { name: m[1] }));
  if ((m = text.match(/^(.+?) saved his bKash \/ Nagad numbers\.$/)))
    return member("wallet", t("{name} saved bKash / Nagad numbers", { name: m[1] }));
  if ((m = text.match(/^(.+?) \(manager\) made a new flat invite code\.$/)))
    return member("users", t("{name} made a new flat invite code", { name: m[1] }));
  if ((m = text.match(/^(.+?) is the main manager\.$/)))
    return member("shield", t("{name} is the main manager", { name: m[1] }));
  if ((m = text.match(/^(.+?) restored this flat from a backup and is the main manager\.$/)))
    return member("download", t("{name} restored this flat from a backup", { name: m[1] }),
      t("Main manager"));
  if ((m = text.match(/^(.+?) \(manager\) restored a backup from ([0-9-]+) \(([0-9]+) purchases, ([0-9]+) payments\)\./)))
    return member("download", t("{name} restored a backup", { name: m[1] }),
      t("Backup from {date} · {purchases} purchases · {payments} payments",
        { date: fmtDate(m[2]), purchases: Number(m[3]), payments: Number(m[4]) }));
  // Anything else (older records): show the sentence in full.
  return { ...base, kind: "member", icon: "history", tone: "member", title: num(text) };
}
const fmtClock = (iso: string) => num(
  new Date(iso).toLocaleTimeString(dateLocale(), { hour: "numeric", minute: "2-digit" }));

function History({ view, onBack }: any) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | HistoryKind>("all");
  const [visibleCount, setVisibleCount] = useState(15);
  const actorName = (id: string | null) =>
    view.members.find((mm: any) => mm.id === id)?.name ?? "";
  const items = [...(view.history ?? [])]
    .sort((a: any, b: any) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0))
    .map((h: any) => ({
      ...h, info: historyInfo(h.text), actor: actorName(h.actorId),
      dateKey: new Date(h.createdAt).toLocaleDateString("en-CA"),
    }));
  const counts = {
    all: items.length,
    purchase: items.filter((h: any) => h.info.kind === "purchase").length,
    payment: items.filter((h: any) => h.info.kind === "payment").length,
    member: items.filter((h: any) => h.info.kind === "member").length,
  };
  const q = toEnglishDigits(query.trim().toLowerCase());
  const filtered = items.filter((h: any) =>
    (filter === "all" || h.info.kind === filter) &&
    (!q || toEnglishDigits(
      `${h.text} ${h.actor} ${h.info.title} ${h.info.detail}`.toLowerCase()).includes(q)));
  const visible = filtered.slice(0, visibleCount);
  const dayLabel = (date: string) => {
    const today = todayStr();
    const y = new Date(); y.setDate(y.getDate() - 1);
    const yesterday = y.toLocaleDateString("en-CA");
    return date === today ? t("Today") : date === yesterday ? t("Yesterday") : fmtDate(date);
  };
  // Group the visible rows by day, recent first (like Purchases).
  const groups: { date: string; items: any[]; total: number }[] = [];
  for (const h of visible) {
    const g = groups.find((x) => x.date === h.dateKey);
    if (g) g.items.push(h);
    else groups.push({ date: h.dateKey, items: [h],
      total: filtered.filter((x: any) => x.dateKey === h.dateKey).length });
  }
  const filters: { id: "all" | HistoryKind; label: string }[] = [
    { id: "all", label: "All" },
    { id: "purchase", label: "Purchases" },
    { id: "payment", label: "Payments" },
    { id: "member", label: "Members" },
  ];
  const reset = () => { setQuery(""); setFilter("all"); setVisibleCount(15); };
  return (
    <>
      <div className="add-head due-head with-back">
        {onBack && (
          <button type="button" className="info-back" aria-label={t("Back to More")}
            onClick={onBack}><Icon name="chevL" size={20} /></button>
        )}
        <div className="page-head-text">
          <h1>{t("History")}</h1>
          <p>{t("Who did what, and when.")}</p>
        </div>
      </div>
      <div className="due-summary" role="status">
        <div className="due-stat get"><span>{t("All changes")}</span><b>{num(counts.all)}</b>
          <small>{t("Last 2 months")}</small></div>
        <div className="due-stat"><span>{t("Purchases")}</span><b>{num(counts.purchase)}</b>
          <small>{t("Added, changed")}</small></div>
        <div className="due-stat wait"><span>{t("Payments")}</span><b>{num(counts.payment)}</b>
          <small>{t("Paid, confirmed")}</small></div>
      </div>
      <div className="card history-card">
        <div className="history-tools">
          <div className="history-search">
            <Icon name="search" size={17} />
            <input value={query} autoComplete="off" aria-label={t("Search history")}
              placeholder={t("Search person, item or amount…")}
              onChange={(e) => { setQuery(e.target.value); setVisibleCount(15); }} />
            {query && (
              <button type="button" className="purchase-clear" aria-label={t("Clear search")}
                onClick={() => { setQuery(""); setVisibleCount(15); }}>
                <Icon name="x" size={15} />
              </button>
            )}
          </div>
          <div className="history-filters" role="group" aria-label={t("History filter")}>
            {filters.map((f) => (
              <button key={f.id} type="button" aria-pressed={filter === f.id}
                className={"history-chip" + (filter === f.id ? " on" : "")}
                onClick={() => { setFilter(f.id); setVisibleCount(15); }}>
                <span className="history-chip-label">{t(f.label)}</span>
                <span className="history-chip-count">{num(counts[f.id])}</span>
              </button>
            ))}
          </div>
        </div>
        {items.length === 0
          ? <Empty icon="history" title={t("Nothing yet")} text={t("Every change will show here, openly for all flatmates.")} />
          : filtered.length === 0
            ? <>
                <Empty icon="search" title={t("No history found")} text={t("Try another person, item or amount.")} />
                <button type="button" className="payment-show-all" onClick={reset}>
                  {t("Show all history")}
                </button>
              </>
            : groups.map((g) => (
              <section className="history-group" key={g.date} aria-label={dayLabel(g.date)}>
                <div className="purchase-group-head">
                  <h3>{dayLabel(g.date)}</h3>
                  <span>{t(g.total === 1 ? "{count} change" : "{count} changes", { count: g.total })}</span>
                </div>
                {g.items.map((h: any) => (
                  <div className="history-row" key={h.id}>
                    <span className={`history-ico tone-${h.info.tone}`} aria-hidden="true">
                      <Icon name={h.info.icon} size={17} />
                    </span>
                    <div className="history-main">
                      <b title={h.info.title}>{h.info.title}</b>
                      {h.info.detail && <span title={h.info.detail}>{h.info.detail}</span>}
                      {h.info.changes.length > 0 && (
                        <span className="history-changes">
                          {h.info.changes.map((c: HistoryChange, i: number) => (
                            <span className="history-change" key={i}>
                              <em>{c.label}:</em> <s>{c.from}</s>
                              <span className="history-change-arrow" aria-hidden="true">→</span>
                              <strong>{c.to}</strong>
                            </span>
                          ))}
                        </span>
                      )}
                    </div>
                    <div className="history-side">
                      {h.info.amount && <b>{h.info.amount}</b>}
                      <span>{fmtClock(h.createdAt)}</span>
                    </div>
                  </div>
                ))}
              </section>
            ))}
        {filtered.length > visible.length && (
          <button type="button" className="payment-show-all"
            onClick={() => setVisibleCount((c) => c + 15)}>
            {t("Show more history ({count})", { count: filtered.length - visible.length })}
            <Icon name="chevD" size={15} />
          </button>
        )}
        {visibleCount > 15 && filtered.length > 15 && (
          <button type="button" className="payment-show-all"
            onClick={() => setVisibleCount(15)}>
            {t("Show less")}
          </button>
        )}
        <p className="history-note">
          <Icon name="clock" size={14} />
          {t("History older than 2 months is removed automatically.")}
        </p>
      </div>
    </>
  );
}

function Members({ view, onBack, act, busy, show, askConfirm, setResetCodeFor }: any) {
  const [downloading, setDownloading] = useState(false);
  const [flatNameInput, setFlatNameInput] = useState(view.flatName ?? "");
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const copyText = async (text: string): Promise<boolean> => {
    try { await navigator.clipboard.writeText(text); return true; }
    catch {
      try {
        const ta = document.createElement("textarea");
        ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.appendChild(ta); ta.select();
        const ok = document.execCommand("copy");
        ta.remove(); return ok;
      } catch { return false; }
    }
  };
  const copyCode = async () => {
    if (await copyText(view.inviteCode)) show(t("Invite code copied."));
    else show(t("Long-press the code to copy it."), true);
  };
  /* Invite link = same one-time code in a link. Opening it goes
     straight to the join flow; after one join a new code (and so
     a new link) is made automatically. */
  const inviteLink = typeof window !== "undefined" && view.inviteCode
    ? `${window.location.origin}/?invite=${encodeURIComponent(view.inviteCode)}` : "";
  const copyInviteLink = async () => {
    if (await copyText(inviteLink)) show(t("Invite link copied."));
    else show(t("Long-press the link to copy it."), true);
  };
  const shareInviteLink = async () => {
    const shareData = {
      title: "Flat Manager",
      text: t("Join {name} on Flat Manager. Open this link to join:",
        { name: view.flatName ?? "Flat Manager" }),
      url: inviteLink,
    };
    if (navigator.share) {
      try { await navigator.share(shareData); return; }
      catch (e: any) {
        if (e?.name === "AbortError") return; // he closed the share sheet
      }
    }
    await copyInviteLink();
  };
  const backupFileRef = useRef<HTMLInputElement>(null);
  const downloadBackup = async (kind: "json" | "excel") => {
    if (!navigator.onLine) {
      show(t("No internet. Changes need internet — please try again when internet is back."), true);
      return;
    }
    setDownloading(true);
    try {
      const r = await fetch(
        (kind === "excel" ? "/api/backup?format=excel" : "/api/backup?format=json")
          + (view.me.managerMode ? "&managerMode=1" : ""),
        { cache: "no-store" });
      if (!r.ok) {
        const data = await r.json().catch(() => null);
        show(translateServerMessage(data?.message ?? "Backup could not be downloaded. Please try again.", LANG), true);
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
      show(t(kind === "excel" ? "Excel file downloaded." : "Backup downloaded. Keep it safe."));
    } catch {
      show(t("No internet connection. Please try again."), true);
    } finally { setDownloading(false); }
  };
  const restoreFromFile = async (file: File) => {
    if (file.size > 2_000_000) {
      show(t("This backup file is too big. Please choose a correct Flat Manager backup file."), true);
      return;
    }
    let text = "";
    try { text = await file.text(); }
    catch { show(t("This file could not be read. Please choose the backup file again."), true); return; }
    // The server checks the file first; nothing changes yet.
    const checked = await act("checkBackup", { backup: text });
    if (!checked?.backupPreview) return;
    const pv = checked.backupPreview;
    const pw = await askConfirm({
      title: t("Restore this backup?"),
      message: t("Backup of {flat}, downloaded on {date}. It has {purchases} purchases and {payments} payments. "
        + "This will replace the purchases, payments and history in this flat. "
        + "Members and accounts will stay.",
        { flat: pv.flatName, date: fmtDate(pv.exportedAt), purchases: pv.purchases, payments: pv.payments }),
      actionLabel: t("Restore backup"), danger: true,
      passwordPrompt: t("Write your password to restore the backup"),
    });
    if (pw) act("restoreBackup", { backup: text, password: pw });
  };
  return (
    <>
      <PageHead onBack={onBack} title={view.flatName ?? t("Members")}
        sub={t("Managers manage the flat. The main manager can never be removed.")} />
      {view.me.isAdmin && view.inviteCode && (
        <div className="invite-card">
          <div className="invite-text">
            <h2>{t("Flat invite code")}</h2>
            <p>{t("One code works for one flatmate only. After they join, a new code comes automatically.")}</p>
          </div>
          <div className="invite-code">{num(view.inviteCode)}</div>
          <div className="invite-actions">
            <button className="btn gold" onClick={copyCode}>
              <Icon name="copy" size={16} />{t("Copy code")}
            </button>
            <button className="btn invite-ghost" disabled={busy}
              onClick={async () => { if (await askConfirm({ title: t("Make a new invite code?"), message: t("The old code will not work. Give the new code to new flatmates."), actionLabel: t("Make new code") })) act("newInviteCode"); }}>
              {t("Make new code")}
            </button>
          </div>
          <div className="invite-link-box">
            <div className="invite-link-head">
              <span className="invite-link-ico"><Icon name="link" size={17} /></span>
              <div className="invite-link-text">
                <b>{t("Flat invite link")}</b>
                <span>{t("Send this link to one flatmate. Opening it joins this flat. It works one time only.")}</span>
              </div>
            </div>
            <div className="invite-link-url" title={inviteLink}>{inviteLink}</div>
            <div className="invite-link-actions">
              <button className="btn gold" disabled={busy || !inviteLink} onClick={copyInviteLink}>
                <Icon name="link" size={16} />{t("Copy invite link")}
              </button>
              <button className="btn invite-ghost" disabled={busy || !inviteLink} onClick={shareInviteLink}>
                <Icon name="share" size={16} />{t("Share")}
              </button>
            </div>
          </div>
          {view.me.isMainAdmin && (
            <div className="rename-row">
              <label htmlFor="flat-name-input">{t("Flat name")}</label>
              <input id="flat-name-input" value={flatNameInput} onChange={(e) => setFlatNameInput(e.target.value)}
                placeholder={t("Write the flat name")} />
              <button className="btn invite-ghost" disabled={busy || !flatNameInput.trim() || flatNameInput.trim() === view.flatName}
                onClick={() => act("renameFlat", { name: flatNameInput })}>{t("Save name")}</button>
            </div>
          )}
        </div>
      )}
      <div className="card-head members-head"><div>
        <h2>{t("Flatmates")}</h2>
        <p className="sub">{t(view.me.isAdmin
          ? "Tap the dots button to manage a flatmate."
          : view.me.realIsAdmin
            ? "Manager mode is off. Turn it on in More to manage flatmates."
            : "Normal members manage only their own entries.")}</p>
      </div></div>
      <div className="member-list">
        {view.members.filter((m: any) => m.active).map((m: any) => (
          <div className="member-item" key={m.id}>
            <span className="member-avatar"><Avatar name={m.name} /></span>
            <div className="member-id">
              <div className="member-name">{m.id === view.me.id ? t("{name} (you)", { name: m.name }) : m.name}</div>
              <div className="member-pills">
                {m.isMainAdmin ? <span className="pill admin">{t("Main manager")}</span>
                  : m.isAdmin ? <span className="pill admin">{t("Manager")}</span>
                  : <span className="pill">{t("Member")}</span>}
                {!m.hasAccount && <span className="pill wait">{t("No account yet")}</span>}
              </div>
            </div>
            <div className={"member-money " + (roundTakaCents(m.balanceCents) < 0 ? "due" : roundTakaCents(m.balanceCents) > 0 ? "back" : "clear")}>
              <span>{t(roundTakaCents(m.balanceCents) < 0 ? "Has due" : roundTakaCents(m.balanceCents) > 0 ? "Will get back" : "All clear")}</span>
              <b>{roundTakaCents(m.balanceCents) === 0 ? "✓" : money(Math.abs(m.balanceCents))}</b>
            </div>
            {view.me.isAdmin && !m.isMainAdmin && m.id !== view.me.id && (
              <div className="member-menu-wrap">
                <button type="button" className="member-menu-btn" disabled={busy}
                  aria-label={t("Manage {name}", { name: m.name })} aria-haspopup="menu" aria-expanded={openMenu === m.id}
                  onClick={() => setOpenMenu(openMenu === m.id ? null : m.id)}>
                  <Icon name="dots" size={20} />
                </button>
                {openMenu === m.id && (
                  <>
                    <button type="button" className="menu-catcher" aria-label={t("Close menu")}
                      onClick={() => setOpenMenu(null)} />
                    <div className="member-menu" role="menu">
                      {!m.isAdmin ? (
                        <button type="button" role="menuitem" disabled={busy}
                          onClick={async () => { setOpenMenu(null); const pw = await askConfirm({
                            title: t("Make {name} a manager?", { name: m.name }),
                            message: t("{name} will become a manager. He can do everything a manager can do: manage members, see the invite code, fix any entry, and make or remove other managers.", { name: m.name }),
                            actionLabel: t("Make manager"),
                            passwordPrompt: t("Write your password to make {name} a manager", { name: m.name }),
                          }); if (pw) act("setAdminRole", { id: m.id, makeAdmin: true, password: pw }); }}>
                          <Icon name="shield" size={17} />{t("Make manager")}
                        </button>
                      ) : (
                        <button type="button" role="menuitem" disabled={busy}
                          onClick={async () => { setOpenMenu(null); if (await askConfirm({
                            title: t("Remove {name}'s manager role?", { name: m.name }),
                            message: t("{name} will become a normal member. He can still use the app and manage his own entries.", { name: m.name }),
                            actionLabel: t("Remove manager"), danger: true,
                          })) act("setAdminRole", { id: m.id, makeAdmin: false }); }}>
                          <Icon name="shield" size={17} />{t("Remove manager")}
                        </button>
                      )}
                      {m.hasAccount && (
                        <button type="button" role="menuitem" disabled={busy}
                          onClick={async () => { setOpenMenu(null);
                            if (await askConfirm({
                              title: t("Reset {name}'s password?", { name: m.name }),
                              message: t("{name} will get a one-time code from you. He logs in with his email and the code, then sets a new password. The code works one time only, for 24 hours.", { name: m.name }),
                              actionLabel: t("Make one-time code"),
                            })) {
                              const data = await act("resetPassword", { id: m.id });
                              if (data?.resetCode) setResetCodeFor({ name: m.name, code: data.resetCode });
                            }
                          }}>
                          <Icon name="mail" size={17} />{t("Reset password")}
                        </button>
                      )}
                      <div className="member-menu-sep" />
                      <button type="button" role="menuitem" className="danger" disabled={busy}
                        onClick={async () => { setOpenMenu(null); const pw = await askConfirm({
                          title: t("Remove {name}?", { name: m.name }),
                          message: t("All of {name}'s information and calculations in this flat will be deleted. His purchases and payments will be removed and everyone's due will be calculated again. His account will stay — he can join another flat. This cannot be undone.", { name: m.name }),
                          actionLabel: t("Remove"), danger: true,
                          passwordPrompt: t("Write your password to remove {name}", { name: m.name }),
                        }); if (pw) act("removeMember", { id: m.id, password: pw }); }}>
                        <Icon name="trash" size={17} />{t("Remove flatmate")}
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
            <h2>{t("Backup")}</h2>
            <p>{t("All flat records in one file. Keep it safe, restore it here later.")}</p>
          </div>
          <div className="backup-actions">
            <button className="btn backup-btn" disabled={busy || downloading}
              onClick={() => downloadBackup("json")}>
              <Icon name="download" size={17} />{t(downloading ? "Downloading…" : "Download backup")}
            </button>
            <button className="btn ghost small" disabled={busy || downloading}
              onClick={() => downloadBackup("excel")}>
              <Icon name="download" size={15} />{t("Excel file")}
            </button>
            <button className="btn ghost small" disabled={busy || downloading}
              onClick={() => backupFileRef.current?.click()}>
              <Icon name="upload" size={15} />{t("Restore")}
            </button>
            <input ref={backupFileRef} type="file" accept=".json,application/json"
              aria-label={t("Choose backup file")} style={{ display: "none" }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) restoreFromFile(f);
              }} />
          </div>
        </div>
      )}
    </>
  );
}
