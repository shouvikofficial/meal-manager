/* Voice purchase parsing: "চাল পাঁচশো টাকা" / "rice five hundred taka"
   -> { product: "চাল", price: 500 }. Pure, unit-tested.
   Bangla and English (and mixed) work in either UI language: the
   recognizer is set to the UI language, but number words from both
   languages are always understood. Fill-only: never submits. */
const toEnglishDigits = (v: string): string =>
  v.replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d)));

const BN_ONES: Record<string, number> = {
  "শূন্য": 0, "এক": 1, "দুই": 2, "দু": 2, "তিন": 3, "চার": 4, "পাঁচ": 5,
  "ছয়": 6, "সাত": 7, "আট": 8, "নয়": 9, "দশ": 10, "এগারো": 11, "বারো": 12,
  "তেরো": 13, "চৌদ্দ": 14, "পনেরো": 15, "ষোলো": 16, "সতেরো": 17,
  "আঠারো": 18, "উনিশ": 19, "বিশ": 20, "একুশ": 21, "বাইশ": 22, "তেইশ": 23,
  "চব্বিশ": 24, "পঁচিশ": 25, "ছাব্বিশ": 26, "সাতাশ": 27, "আঠাশ": 28,
  "ঊনত্রিশ": 29, "ত্রিশ": 30, "একত্রিশ": 31, "বত্রিশ": 32, "তেত্রিশ": 33,
  "চৌত্রিশ": 34, "পঁয়ত্রিশ": 35, "ছত্রিশ": 36, "সাঁইত্রিশ": 37,
  "আটত্রিশ": 38, "ঊনচল্লিশ": 39, "চল্লিশ": 40, "একচল্লিশ": 41,
  "বিয়াল্লিশ": 42, "তেতাল্লিশ": 43, "চুয়াল্লিশ": 44, "পঁয়তাল্লিশ": 45,
  "ছেচল্লিশ": 46, "সাতচল্লিশ": 47, "আটচল্লিশ": 48, "ঊনপঞ্চাশ": 49,
  "পঞ্চাশ": 50, "একান্ন": 51, "বাহান্ন": 52, "তিপ্পান্ন": 53, "চুয়ান্ন": 54,
  "পঞ্চান্ন": 55, "ছাপ্পান্ন": 56, "সাতান্ন": 57, "আটান্ন": 58, "ঊনষাট": 59,
  "ষাট": 60, "একষট্টি": 61, "বাষট্টি": 62, "তেষট্টি": 63, "চৌষট্টি": 64,
  "পঁয়ষট্টি": 65, "ছেষট্টি": 66, "সাতষট্টি": 67, "আটষট্টি": 68,
  "ঊনসত্তর": 69, "সত্তর": 70, "একাত্তর": 71, "বাহাত্তর": 72, "তিয়াত্তর": 73,
  "চুয়াত্তর": 74, "পঁচাত্তর": 75, "ছিয়াত্তর": 76, "সাতাত্তর": 77,
  "আটাত্তর": 78, "ঊনআশি": 79, "আশি": 80, "একাশি": 81, "বিরাশি": 82,
  "তিরাশি": 83, "চুরাশি": 84, "পঁচাশি": 85, "ছিয়াশি": 86, "সাতাশি": 87,
  "আটাশি": 88, "ঊননব্বই": 89, "নব্বই": 90, "একানব্বই": 91, "বিরানব্বই": 92,
  "তিরানব্বই": 93, "চুরানব্বই": 94, "পঁচানব্বই": 95, "ছিয়ানব্বই": 96,
  "সাতানব্বই": 97, "আটানব্বই": 98, "নিরানব্বই": 99,
  // common spoken variants / Roman Bangla
  "পাচ": 5, "ছয়শো": 600, "ek": 1, "dui": 2, "tin": 3, "char": 4,
  "pach": 5, "choy": 6, "sat": 7, "at": 8, "noy": 9, "dosh": 10,
  "bish": 20, "trish": 30, "chollish": 40, "ponchash": 50,
};
const EN_ONES: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
  seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30,
  forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
/* Multipliers; attached forms like পাঁচশো are split before lookup. */
const MULT: Record<string, number> = {
  "শো": 100, "শত": 100, "sho": 100, "hundred": 100,
  "হাজার": 1000, "hajar": 1000, "thousand": 1000,
  "লাখ": 100000, "lakh": 100000, "lac": 100000,
};
/* Attached hundred forms: পাঁচশো, দুইশো, দেড়শো (150), আড়াইশো (250) */
const ATTACHED: Record<string, number> = {
  "একশো": 100, "দুইশো": 200, "দুশো": 200, "তিনশো": 300, "চারশো": 400,
  "পাঁচশো": 500, "ছয়শো": 600, "সাতশো": 700, "আটশো": 800, "নয়শো": 900,
  "দেড়শো": 150, "আড়াইশো": 250, "pachsho": 500, "duisho": 200,
};
const FRACTIONS: Record<string, number> = {
  "দেড়": 1.5, "আড়াই": 2.5, "সাড়ে": 0.5, // সাড়ে তিনশো handled via +0.5*mult
};
const FILLER = new Set([
  "টাকা", "টাকার", "টাকায়", "taka", "tk", "৳", "কিনেছি", "কিনলাম",
  "কিনে", "কিনছি", "দাম", "দিয়ে", "দিয়া", "আর", "এবং", "bought",
  "buy", "for", "price", "cost", "please", "আমি", "একটা", "কেজি",
  "kg", "লিটার", "পিস", "টা", "টি", "er", "ta", "and", "ও",
  "শুধু", "only", "split", "between",
]);

function tokenValue(tok: string): { kind: "num" | "mult"; value: number } | null {
  if (/^\d+(\.\d+)?$/.test(tok)) return { kind: "num", value: Number(tok) };
  if (tok in ATTACHED) return { kind: "num", value: ATTACHED[tok] };
  if (tok in BN_ONES) return { kind: "num", value: BN_ONES[tok] };
  if (tok in EN_ONES) return { kind: "num", value: EN_ONES[tok] };
  if (tok in FRACTIONS) return { kind: "num", value: FRACTIONS[tok] };
  if (tok in MULT) return { kind: "mult", value: MULT[tok] };
  return null;
}

/** Value of a run of number tokens, e.g. [পাঁচ, শো, পঞ্চাশ] = 550,
    [two, thousand, five, hundred] = 2500, [সাড়ে, তিন, শো] = 350. */
function phraseValue(tokens: string[]): number | null {
  let total = 0, current = 0, seen = false, halfPending = false;
  for (const tok of tokens) {
    if (tok === "সাড়ে") { halfPending = true; seen = true; continue; }
    const v = tokenValue(tok);
    if (!v) return null;
    seen = true;
    if (v.kind === "mult") {
      const base = current === 0 ? 1 : current;
      if (v.value >= 1000) { total += base * v.value; current = 0; }
      else current = base * v.value + (halfPending ? v.value / 2 : 0);
      halfPending = false;
    } else if (halfPending && v.value >= 100) {
      // সাড়ে তিনশো = 350: attached hundred form + half a hundred
      current += v.value + 50; halfPending = false;
    } else if (current >= 100 && v.value < 100) current += v.value;
    else current += v.value;
  }
  if (!seen) return null;
  return Math.round(total + current);
}

export function parseVoicePurchase(raw: string):
  { product: string; price: number | null } {
  const text = toEnglishDigits(String(raw ?? ""))
    .toLowerCase()
    .replace(/[৳,।.!?;:()"']/g, " ")
    .replace(/(\d)\s*(টাকা|taka|tk)/g, "$1 $2")
    .trim();
  const tokens = text.split(/\s+/).filter(Boolean);
  // Find the longest number phrase (prefer the last one on a tie,
  // since price usually comes after the item name).
  let best: { start: number; end: number; value: number } | null = null;
  for (let i = 0; i < tokens.length; i++) {
    if (!tokenValue(tokens[i]) && tokens[i] !== "সাড়ে") continue;
    for (let j = i + 1; j <= tokens.length; j++) {
      const slice = tokens.slice(i, j);
      if (!slice.every((tk) => tokenValue(tk) || tk === "সাড়ে")) break;
      const value = phraseValue(slice);
      if (value == null || value <= 0) continue;
      if (!best || j - i >= best.end - best.start)
        best = { start: i, end: j, value };
    }
  }
  const rest = tokens.filter((_, i) =>
    !best || i < best.start || i >= best.end)
    .filter((tk) => !FILLER.has(tk));
  const product = rest.join(" ").trim();
  return {
    product: product ? product[0].toUpperCase() + product.slice(1) : "",
    price: best ? best.value : null,
  };
}

/* --- Voice language: UI language and speech language are separate.
   The recognizer takes ONE language, so: listen in the chosen speech
   language first; if that transcript does not parse into item+price
   (e.g. English recognizer hearing Bangla -> gibberish, no price),
   automatically listen once more in the other language. --- */
export type VoiceLang = "bn" | "en";
export type VoiceParse = { product: string; price: number | null };

export const otherVoiceLang = (l: VoiceLang): VoiceLang =>
  l === "bn" ? "en" : "bn";
export const voiceRecognizerLang = (l: VoiceLang): string =>
  l === "bn" ? "bn-BD" : "en-US";
export const isCompleteVoiceParse = (p: VoiceParse | null): boolean =>
  !!p && p.product.trim().length > 0 && p.price != null && p.price > 0;

/** Retry once in the other language when the first listen did not
    parse fully — never after Stop, never when the mic is blocked,
    never a third time. */
export function shouldRetryVoice(o: {
  parsed: VoiceParse | null; attempt: number;
  stopped: boolean; micBlocked: boolean;
}): boolean {
  return o.attempt === 0 && !o.stopped && !o.micBlocked
    && !isCompleteVoiceParse(o.parsed);
}

/** Keep the best of both listens: a complete second parse wins;
    otherwise each field falls back to whichever listen heard it. */
export function mergeVoiceParse(
  first: VoiceParse | null, second: VoiceParse | null): VoiceParse {
  if (isCompleteVoiceParse(second)) return second as VoiceParse;
  if (isCompleteVoiceParse(first)) return first as VoiceParse;
  return {
    product: (second?.product || first?.product || "").trim(),
    price: second?.price ?? first?.price ?? null,
  };
}

/* --- Advanced voice: many items in one sentence, and split people
   by voice. "চাল ৫০০, তেল ২০০, ডিম ১৫০ টাকা শুধু আমি আর Siam" /
   "rice 500, oil 200 only me and Shihan" ->
   items [{চাল,500},{তেল,200},{ডিম,150}], split me + Siam.
   Still fill/preview only — never submits. --- */
export type VoiceItem = { product: string; price: number };
export type VoiceCommand = {
  items: VoiceItem[];
  /** Canonical flatmate names heard for the split (not including me). */
  splitNames: string[];
  splitMe: boolean;
  splitAll: boolean;
  hasSplit: boolean;
};
const EMPTY_COMMAND: VoiceCommand = {
  items: [], splitNames: [], splitMe: false, splitAll: false, hasSplit: false,
};
/* Bangla recognizer often writes Latin flatmate names in Bangla script. */
const NAME_ALIASES: Record<string, string[]> = {
  siam: ["সিয়াম"], shihan: ["শিহান"], shouvik: ["শৌভিক", "শোভিক"],
  kamal: ["কামাল"], nabil: ["নাবিল"], rahim: ["রহিম"], karim: ["করিম"],
};
const ME_TOKENS = new Set(["আমি", "আমাকে", "আমার", "me", "myself"]);
const JOIN_TOKENS = new Set(["আর", "এবং", "ও", "and", ","]);
const ALL_TOKENS = new Set([
  "সবাই", "সবাইকে", "সবার", "everyone", "everybody",
]);

type NameVariant = { name: string; tokens: string[] };
function nameVariants(memberNames: string[]): NameVariant[] {
  const out: NameVariant[] = [];
  for (const name of memberNames) {
    const clean = name.trim();
    if (!clean) continue;
    const variants = new Set<string>([
      clean.toLowerCase(), clean.split(/\s+/)[0].toLowerCase(),
      ...(NAME_ALIASES[clean.toLowerCase()] ?? []),
      ...(NAME_ALIASES[clean.split(/\s+/)[0].toLowerCase()] ?? []),
    ]);
    for (const v of variants)
      out.push({ name: clean, tokens: v.split(/\s+/) });
  }
  // Longest first so "Md Rakib" wins over "Md".
  return out.sort((a, b) => b.tokens.length - a.tokens.length);
}
function matchNameAt(tokens: string[], i: number,
  variants: NameVariant[]): { name: string; end: number } | null {
  for (const v of variants) {
    if (v.tokens.every((tk, k) => tokens[i + k] === tk))
      return { name: v.name, end: i + v.tokens.length };
  }
  return null;
}

/** Consume a split clause starting at i: names, me, joiners.
    Returns where it stopped and who was heard; null if nobody. */
function consumeSplitClause(tokens: string[], i: number,
  variants: NameVariant[]):
  { end: number; names: string[]; me: boolean } | null {
  const names: string[] = [];
  let me = false;
  let j = i;
  while (j < tokens.length) {
    const tok = tokens[j];
    if (JOIN_TOKENS.has(tok) || tok === "for" || tok === "জন্য") { j++; continue; }
    if (ME_TOKENS.has(tok)) { me = true; j++; continue; }
    const m = matchNameAt(tokens, j, variants);
    if (m) {
      if (!names.includes(m.name)) names.push(m.name);
      j = m.end; continue;
    }
    break;
  }
  if (!me && names.length === 0) return null;
  return { end: j, names, me };
}

export function parseVoiceCommand(raw: string,
  memberNames: string[] = []): VoiceCommand {
  const text = toEnglishDigits(String(raw ?? ""))
    .toLowerCase()
    .replace(/[৳।.!?;:()"']/g, " ")
    .replace(/,/g, " , ")
    .replace(/(\d)\s*(টাকা|taka|tk)/g, "$1 $2")
    .trim();
  let tokens = text.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return { ...EMPTY_COMMAND, items: [] };
  const variants = nameVariants(memberNames);
  let splitNames: string[] = [];
  let splitMe = false;
  let splitAll = false;

  const dropRange = (start: number, end: number) => {
    tokens = [...tokens.slice(0, start), ...tokens.slice(end)];
  };

  // "সবাই / everyone / সবার জন্য" -> split between all flatmates.
  const allAt = tokens.findIndex((tk) => ALL_TOKENS.has(tk));
  if (allAt >= 0) {
    splitAll = true;
    let end = allAt + 1;
    if (tokens[end] === "জন্য" || tokens[end] === "for") end++;
    const start = tokens[allAt - 1] === "শুধু" || tokens[allAt - 1] === "only"
      ? allAt - 1 : allAt;
    dropRange(start, end);
  }

  // Cue clause: "শুধু আমি আর Siam" / "only me and Shihan" /
  // "split between me and Shihan" / "split with Siam".
  if (!splitAll) {
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (tok !== "শুধু" && tok !== "only" && tok !== "split") continue;
      let j = i + 1;
      let withMe = false;
      while (["between", "with", "এর", "মধ্যে", "for", "জন্য"].includes(tokens[j])) {
        if (tokens[j] === "with") withMe = true;
        j++;
      }
      const clause = consumeSplitClause(tokens, j, variants);
      if (!clause) continue;
      splitNames = clause.names;
      splitMe = clause.me || withMe;
      dropRange(i, clause.end);
      break;
    }
  }

  // "আমি আর Siam এর মধ্যে ভাগ হবে" — ভাগ clause, names anywhere.
  if (!splitAll && splitNames.length === 0 && !splitMe
      && tokens.includes("ভাগ")) {
    const keep: string[] = [];
    for (let i = 0; i < tokens.length;) {
      const tok = tokens[i];
      if (ME_TOKENS.has(tok)) { splitMe = true; i++; continue; }
      const m = matchNameAt(tokens, i, variants);
      if (m) {
        if (!splitNames.includes(m.name)) splitNames.push(m.name);
        i = m.end; continue;
      }
      if (["ভাগ", "মধ্যে", "এর", "হবে", "করে", "দাও", "between"]
          .includes(tok)) { i++; continue; }
      keep.push(tok); i++;
    }
    if (splitMe || splitNames.length > 0) tokens = keep;
    else { splitMe = false; splitNames = []; }
  }

  // Trailing names after the price: "চাল ৫০০ আমি আর Siam".
  if (!splitAll && splitNames.length === 0 && !splitMe
      && tokens.some((tk) => tokenValue(tk))) {
    let end = tokens.length;
    const names: string[] = [];
    let me = false;
    while (end > 0) {
      const tok = tokens[end - 1];
      if (ME_TOKENS.has(tok)) { me = true; end--; continue; }
      if (JOIN_TOKENS.has(tok) || FILLER.has(tok)) { end--; continue; }
      let matched = false;
      for (const v of variants) {
        const start = end - v.tokens.length;
        if (start >= 0 && v.tokens.every((tk, k) => tokens[start + k] === tk)) {
          if (!names.includes(v.name)) names.unshift(v.name);
          end = start; matched = true; break;
        }
      }
      if (!matched) break;
    }
    // Only a real split if a name was heard and items remain before it.
    if (names.length > 0 && end > 0
        && tokens.slice(0, end).some((tk) => tokenValue(tk))) {
      splitNames = names; splitMe = me;
      tokens = tokens.slice(0, end);
    }
  }

  // Items: name tokens then a price phrase, repeated.
  // "চাল ৫০০ তেল দুইশো ডিম ১৫০ টাকা" / "rice 500, oil two hundred".
  const items: VoiceItem[] = [];
  let nameTokens: string[] = [];
  let pendingPrice: number | null = null; // price-first: "৫০০ টাকার চাল"
  const cleanProduct = (tks: string[]) => {
    const p = tks.filter((tk) => !FILLER.has(tk) && tk !== ",")
      .join(" ").trim();
    return p ? p[0].toUpperCase() + p.slice(1) : "";
  };
  const isDigit = (tk: string) => /^\d+(\.\d+)?$/.test(tk);
  for (let i = 0; i < tokens.length;) {
    const tok = tokens[i];
    if (tok === ",") { i++; continue; }
    if (!tokenValue(tok) && tok !== "সাড়ে") {
      nameTokens.push(tok); i++; continue;
    }
    // Consume one price phrase.
    let j = i + 1;
    if (isDigit(tok)) {
      // "500" alone, or "5 hundred fifty" — never merge "500 200".
      if (j < tokens.length && tokenValue(tokens[j])?.kind === "mult") {
        j++;
        while (j < tokens.length && !isDigit(tokens[j])
            && tokenValue(tokens[j])?.kind === "num"
            && (tokenValue(tokens[j])?.value ?? 0) < 100) j++;
      }
    } else {
      while (j < tokens.length && !isDigit(tokens[j])
          && (tokenValue(tokens[j]) || tokens[j] === "সাড়ে")) j++;
    }
    const price = phraseValue(tokens.slice(i, j));
    i = j;
    if (price == null || price <= 0) continue;
    const product = cleanProduct(nameTokens);
    nameTokens = [];
    if (product && pendingPrice != null) {
      // Price-first run: this name belongs to the earlier price,
      // and the price just heard starts the next item.
      items.push({ product, price: pendingPrice });
      pendingPrice = price;
    } else if (product) items.push({ product, price });
    else if (pendingPrice == null) pendingPrice = price;
  }
  if (pendingPrice != null) {
    const product = cleanProduct(nameTokens);
    if (product) items.push({ product, price: pendingPrice });
    nameTokens = [];
  }
  // One unpriced item heard ("চাল"): keep it so the field still fills,
  // matching the single-item flow. Price 0 marks "no price heard".
  if (items.length === 0) {
    const product = cleanProduct(nameTokens);
    if (product) items.push({ product, price: 0 });
    else if (pendingPrice != null)
      items.push({ product: "", price: pendingPrice });
  }
  return {
    items, splitNames, splitMe, splitAll,
    hasSplit: splitAll || splitMe || splitNames.length > 0,
  };
}

export const isCompleteVoiceCommand = (c: VoiceCommand | null): boolean =>
  !!c && ((c.items.length > 0 && c.items.every((it) => it.product && it.price > 0))
    || (c.hasSplit && c.items.length === 0));

export function shouldRetryVoiceCommand(o: {
  parsed: VoiceCommand | null; attempt: number;
  stopped: boolean; micBlocked: boolean;
}): boolean {
  return o.attempt === 0 && !o.stopped && !o.micBlocked
    && !isCompleteVoiceCommand(o.parsed);
}

/** Best of both listens: complete second wins; otherwise more priced
    items win, and a split heard in either listen is kept. */
export function mergeVoiceCommand(
  first: VoiceCommand | null, second: VoiceCommand | null): VoiceCommand {
  if (isCompleteVoiceCommand(second)) return second as VoiceCommand;
  if (isCompleteVoiceCommand(first)) return first as VoiceCommand;
  const priced = (c: VoiceCommand | null) =>
    c?.items.filter((it) => it.product && it.price > 0).length ?? 0;
  const base = priced(second) >= priced(first) ? second : first;
  const other = base === second ? first : second;
  const splitFrom = base?.hasSplit ? base : other;
  return {
    items: base?.items.length ? base.items : (other?.items ?? []),
    splitNames: splitFrom?.splitNames ?? [],
    splitMe: splitFrom?.splitMe ?? false,
    splitAll: splitFrom?.splitAll ?? false,
    hasSplit: splitFrom?.hasSplit ?? false,
  };
}
