import { translate, localizeDigits, type Lang } from "./i18n.ts";

/* History rows: server stores one easy-English sentence per change.
   This reads every known sentence (current + older shapes) back into
   a compact row in the UI language, so switching EN/বাংলা changes
   old entries too. Names, products, flat names and comments stay
   exactly as written; only template words and digits localize. */
export type HistoryKind = "purchase" | "payment" | "member";
export type HistoryChange = { label: string; from: string; to: string };
export type HistoryInfo = {
  kind: HistoryKind; icon: string; tone: string;
  title: string; detail: string; amount: string; changes: HistoryChange[];
};
const AMT = "(৳[0-9,]+(?:\\.[0-9]+)?)";

export function historyInfo(rawText: string, lang: Lang): HistoryInfo {
  const t = (en: string, vars?: Record<string, string | number>) =>
    translate(lang, en, vars);
  const num = (v: string | number) => localizeDigits(lang, v);
  const fmtDate = (iso: string) => {
    const d = new Date(iso.length === 10 ? iso + "T12:00:00" : iso);
    return Number.isNaN(d.getTime()) ? num(iso) : num(d.toLocaleDateString(
      lang === "bn" ? "bn-BD-u-nu-beng" : "en-GB",
      { day: "numeric", month: "short", year: "numeric" }));
  };
  const base = { detail: "", amount: "", changes: [] as HistoryChange[] };
  // Old history may hold poisha amounts: show whole taka only.
  const text = String(rawText ?? "").trim().replace(
    /৳([0-9,]+(?:\.[0-9]+)?)/g,
    (_m, amt: string) => "৳" + Math.round(Number(amt.replace(/,/g, ""))).toLocaleString("en-US"));
  let m: RegExpMatchArray | null;

  // Purchase added (current + older without split/each/paid-by parts)
  m = text.match(new RegExp(
    `^(.+?) added (.+?) ${AMT}(?: \\(paid by (.+?)\\))?\\.` +
    `(?: Split between (.+?)\\.)?(?: Each person pays ${AMT}(?:–${AMT})?\\.)?$`));
  if (m) return { ...base, kind: "purchase", icon: "receipt", tone: "purchase",
    title: t("{name} added {product}", { name: m[1], product: m[2] }),
    detail: [m[4] ? t("Paid by {name}", { name: m[4] }) : "",
      m[6] ? t("Each person pays {amount}",
        { amount: m[7] ? `${num(m[6])}–${num(m[7])}` : num(m[6]) }) : "",
      m[5] ? t("Split: {names}", { names: m[5] }) : ""].filter(Boolean).join(" · "),
    amount: num(m[3]) };
  // Purchase changed, old → new
  m = text.match(/^(.+?) changed a purchase\. (.+)$/);
  if (m) {
    const rest = m[2].replace(/\.$/, "");
    const changes: HistoryChange[] = [];
    const labels = "Split between|Name|Product|Item|Price|Date|Paid by|Payer";
    const re = new RegExp(`(${labels}): (.+?) → (.+?)(?=\\. (?:${labels}): |$)`, "g");
    for (const c of rest.matchAll(re)) {
      const label = c[1] === "Product" || c[1] === "Item" ? "Name"
        : c[1] === "Payer" ? "Paid by" : c[1];
      const value = (v: string) =>
        label === "Date" ? fmtDate(v) : label === "Price" ? num(v) : v;
      changes.push({ label: t(label), from: value(c[2]), to: value(c[3]) });
    }
    const price = changes.find((c) => c.label === t("Price"));
    return { ...base, kind: "purchase", icon: "edit", tone: "purchase",
      title: t("{name} changed a purchase", { name: m[1] }),
      detail: changes.length ? "" : t(rest === "No change" ? "No change." : rest),
      amount: price ? price.to : "", changes };
  }
  // Purchase deleted
  m = text.match(new RegExp(`^(.+?) deleted (.+?) ${AMT}(?: \\(paid by (.+?)\\))?\\.$`));
  if (m) return { ...base, kind: "purchase", icon: "trash", tone: "danger",
    title: t("{name} deleted {product}", { name: m[1], product: m[2] }),
    detail: m[4] ? t("Paid by {name}", { name: m[4] }) : "", amount: num(m[3]) };
  // Payment recorded (current + older note-in-brackets / no-waiting shapes)
  m = text.match(new RegExp(
    `^(.+?)(?: said: I paid| paid) (.+?) ${AMT}(?: by (.+?))?` +
    `(?:\\. (?:Comment|Note): (.+?)| \\((.+?)\\))?\\.` +
    `(?: Waiting for (.+?) to confirm(?: he got the money)?\\.)?` +
    `(?: ${AMT} is extra advance(?: after confirmation)?\\.)?$`));
  if (m && !/deleted a payment/.test(text))
    return { ...base, kind: "payment", icon: "clock", tone: "payment",
      title: t("{from} paid {to}", { from: m[1], to: m[2] }),
      detail: [m[4] ? t(m[4]) : "",
        m[7] ? t("Waiting for {name} to confirm", { name: m[7] }) : "",
        m[8] ? t("{amount} extra advance", { amount: num(m[8]) }) : "",
        (m[5] || m[6]) ? t("Comment") + ": " + num(m[5] || m[6]) : "",
      ].filter(Boolean).join(" · "),
      amount: num(m[3]) };
  // Payment confirmed / not received
  m = text.match(new RegExp(
    `^(.+?) confirmed (?:he got|getting) ${AMT} from (.+?)(?:\\. This payment is finished)?\\.$`));
  if (m) return { ...base, kind: "payment", icon: "check", tone: "payment",
    title: t("{name} confirmed the money", { name: m[1] }),
    detail: t("From {name}", { name: m[3] }) + " · " + t("Finished"),
    amount: num(m[2]) };
  m = text.match(new RegExp(
    `^(.+?)(?: said: I did not get| did not get| rejected) ${AMT} from (.+?)\\.$`));
  if (m) return { ...base, kind: "payment", icon: "alert", tone: "danger",
    title: t("{name} did not get the money", { name: m[1] }),
    detail: t("From {name}", { name: m[3] }), amount: num(m[2]) };
  // Payment deleted
  m = text.match(new RegExp(
    `^(.+?) deleted a payment: (.+?) paid (.+?) ${AMT}(?: \\((.+)\\))?\\.$`));
  if (m) return { ...base, kind: "payment", icon: "trash", tone: "danger",
    title: t("{name} deleted a payment", { name: m[1] }),
    detail: `${m[2]} → ${m[3]}` + (m[5] ? " · " + t(
      m[5] === "was finished, so the due came back"
        ? "Was finished, so the due came back"
        : m[5] === "waiting" ? "Waiting"
        : m[5] === "rejected" || m[5] === "confirmed"
          ? (m[5] === "rejected" ? "Did not get the money" : "Finished")
          : m[5]) : ""),
    amount: num(m[4]) };
  // Flat name changed
  m = text.match(/^(.+?) changed the flat name: (.+) → (.+)\.$/);
  if (m) return { ...base, kind: "member", icon: "building", tone: "member",
    title: t("{name} changed the flat name", { name: m[1] }),
    changes: [{ label: t("Flat name"), from: m[2], to: m[3] }] };
  // Members, roles, account and flat events
  const member = (icon: string, title: string, detail = ""): HistoryInfo =>
    ({ ...base, kind: "member", icon, tone: "member", title, detail });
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
  if ((m = text.match(/^(.+?) removed (.+?) from (?:the|this) flat\./)))
    return member("users", t("{name} removed {other} from the flat", { name: m[1], other: m[2] }));
  if ((m = text.match(/^(.+?) left (?:the|this) flat\./)))
    return member("users", t("{name} left the flat", { name: m[1] }));
  if ((m = text.match(/^(.+?) \(manager\) made a one-time code for (.+?) to set a new password\.$/)))
    return member("shield", t("{name} made a one-time code for {other}", { name: m[1], other: m[2] }));
  if ((m = text.match(/^(.+?) logged in with a one-time code/)))
    return member("shield", t("{name} logged in with a one-time code", { name: m[1] }),
      t("Must set a new password"));
  if ((m = text.match(/^(.+?) set a new password\.$/)))
    return member("shield", t("{name} set a new password", { name: m[1] }));
  if ((m = text.match(/^(.+?) changed (?:his|her|the) password\.$/)))
    return member("shield", t("{name} changed the password", { name: m[1] }));
  if ((m = text.match(/^(.+?) saved (?:his|her) bKash \/ Nagad numbers\.$/)))
    return member("wallet", t("{name} saved bKash / Nagad numbers", { name: m[1] }));
  if ((m = text.match(/^(.+?) \(manager\) made a new flat invite code\.$/)))
    return member("users", t("{name} made a new flat invite code", { name: m[1] }));
  if ((m = text.match(/^(.+?) restored this flat from a backup and is the main manager\.$/)))
    return member("download", t("{name} restored this flat from a backup", { name: m[1] }),
      t("Main manager"));
  if ((m = text.match(/^(.+?) \(manager\) restored a backup from ([0-9-]+) \(([0-9]+) purchases, ([0-9]+) payments\)\./)))
    return member("download", t("{name} restored a backup", { name: m[1] }),
      t("Backup from {date} · {purchases} purchases · {payments} payments",
        { date: fmtDate(m[2]), purchases: Number(m[3]), payments: Number(m[4]) }) +
      " · " + t("Members and accounts stayed the same"));
  if ((m = text.match(/^(.+?) is the main manager\.$/)))
    return member("shield", t("{name} is the main manager", { name: m[1] }));
  // Unknown older sentence: translate known template fragments so no
  // English template words remain in Bangla; the rest stays as written.
  let title = text;
  if (lang === "bn") {
    const phrases: [RegExp, string][] = [
      [/\(paid by (.+?)\)/g, "($1 টাকা দিয়েছেন)"],
      [/Each person pays/g, "প্রত্যেকে দেবে"],
      [/Split between/g, "ভাগ"],
      [/Waiting for (.+?) to confirm(?: he got the money)?/g, "$1-এর নিশ্চিত করার অপেক্ষায়"],
      [/is extra advance(?: after confirmation)?/g, "অতিরিক্ত অগ্রিম"],
      [/This payment is finished/g, "এই পেমেন্ট শেষ হয়েছে"],
      [/changed a purchase/g, "একটি কেনাকাটা বদলেছেন"],
      [/deleted a payment/g, "একটি পেমেন্ট মুছেছেন"],
      [/joined the flat/g, "ফ্ল্যাটে যোগ দিয়েছেন"],
      [/created the flat/g, "ফ্ল্যাট তৈরি করেছেন"],
      [/is the main manager/g, "প্রধান ম্যানেজার"],
      [/Comment:/g, "মন্তব্য:"], [/Note:/g, "মন্তব্য:"],
      [/\badded\b/g, "যোগ করেছেন"], [/\bdeleted\b/g, "মুছেছেন"],
      [/\bconfirmed\b/g, "নিশ্চিত করেছেন"], [/\bpaid\b/g, "দিয়েছেন"],
      [/\bCash\b/g, "ক্যাশ"],
    ];
    for (const [re, bn] of phrases) title = title.replace(re, bn);
  }
  return { ...base, kind: "member", icon: "history", tone: "member", title: num(title) };
}
