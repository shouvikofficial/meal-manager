/* Receipt / handwritten-note OCR text -> items + total. Pure, unit-tested.
   Printed shop receipts, English or Bangla digits:
     Rice 5kg        550.00
     Chicken 1kg x 320   320
     ডিম 12 pcs      ১৫০
     Total           1,020.00
   Handwritten Bangla notes (user's own, 2026-12-30):
     পেঁয়াজ, আলু = ১০০#
     ডিম - ৫০#
   OCR of handwriting is imperfect ("পেয়াঙ্, আনু - ১০০/", "ডিম - ত০"),
   so known grocery names are fuzzy-corrected and a misread ৫ before
   ০ (ত০/ড০) is recovered. The list is always editable before adding.
   The LAST amount on a line is the line price (qty x unit price
   comes before it). Total/subtotal/VAT/cash lines are not items;
   the receipt total is kept separately so the user can compare.
   Fill/preview only — never submits. */
export type ReceiptItem = { product: string; price: number };
export type ReceiptParse = { items: ReceiptItem[]; total: number | null };

const toEnglishDigits = (v: string): string =>
  v.replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d)));

/* Lines that are never an item. Total-like lines set the total;
   the rest (VAT, discount, cash, change...) are skipped. */
const TOTAL_RE = /(grand\s*total|net\s*(total|amount|payable)|total\s*(amount|payable|due)?|payable|amount\s*due|সর্বমোট|মোট\s*(টাকা|দাম)?)/i;
const SKIP_RE = /(sub\s*total|vat|tax|discount|less|cash|change|balance|paid|due\s*amount|round|service\s*charge|delivery|ছাড়|ভ্যাট|নগদ|ফেরত|বাকি)/i;
const HEADER_RE = /(receipt|invoice|bill|shop|store|super|market|address|phone|mobile|tel|date|time|order|table|cashier|thank|welcome|রসিদ|দোকান|ঠিকানা|মোবাইল|তারিখ)/i;

/* Amount at end of line: 550, 550.00, 1,250.50, ৳550, Tk 550,
   handwritten: = ১০০#, - ৫০#, ১০০/- (the # /- is "taka" in notes),
   = 50tk / 50t / 50F / 50† (handwritten "tk" reads as t, F or †).
   A misread handwritten ৫ before zeros (ত০ / ড০) also counts. */
/* Trailing symbol junk after the price is common when "#" is
   misread: "১০০/%", "১০০/", "১০০]" (user's note, 2026-12-31). */
const AMOUNT_RE = /(?:৳|tk\.?|bdt)?\s*(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(?:৳|taka|tk\.?|bdt|#|\/-|\/|†|t|k|f)?[\s%\])}.,।|\\$/#-]*$/i;
/* Misread ৫০: ত০ / ড০ / ও০ (৫ read as ত/ড/ও), ত% (৫০ read as
   ত%), with the same trailing junk: "ভিম - ও০/", "ডিম - ত০)/ .." */
const MISREAD_FIVE_RE = /(?:^|[\s=\-:])\s*([তডও](?:0+|1|%))\s*(?:#|\/-|\/\$|\/|\$)?[\s%\])}.,।|\\$/#-]*$/;
/* Handwritten English price after = / - where digits read as
   letters (user's scanned note "Peyaj = 50tk / Alu = 20tk",
   2026-12-31): "sok" (5->s, 0->o, tk->k), "Sof", "2oF", "2ot",
   "Jot" (2->J), "5Otk". Only after a separator, so a normal word
   at the end of a printed line is never turned into a price. */
const HAND_PRICE_RE = /[=\-:]\s*([0-9sSoOlIZzJgqB]{2,})(?:taka|tk|t|k|f|#|\/-|†)?\s*$/i;
const HAND_DIGIT: Record<string, string> = {
  s: "5", o: "0", l: "1", i: "1", z: "2", j: "2", g: "9", q: "9", b: "8",
};
function handPrice(token: string): number | null {
  if (!/[a-z]/i.test(token)) return null; // plain digits: AMOUNT_RE's job
  const digits = token.toLowerCase().split("")
    .map((c) => (/\d/.test(c) ? c : HAND_DIGIT[c] ?? "")).join("");
  if (digits.length !== token.length) return null;
  const n = Number(digits);
  return n >= 5 && n <= 100000 ? n : null;
}

/* Common flat groceries: fuzzy-correct OCR misreads of handwriting
   (পেয়াঙ্ -> পেঁয়াজ, আনু/আবু -> আলু, ভিম/তিম -> ডিম). Only close
   matches (edit distance <= 2, same first letter sound) are fixed;
   anything else stays exactly as read, editable in the preview. */
const GROCERY_BN = [
  "চাল", "ডাল", "তেল", "ডিম", "পেঁয়াজ", "আলু", "রসুন", "আদা", "মরিচ",
  "লবণ", "চিনি", "আটা", "ময়দা", "মুরগি", "মাছ", "মাংস", "সবজি",
  "দুধ", "চা", "কফি", "বিস্কুট", "পাউরুটি", "কলা", "আপেল", "লেবু",
  "শসা", "গাজর", "টমেটো", "বেগুন", "কুমড়া", "লাউ", "পটল", "ঢেঁড়স",
  "গ্যাস", "সাবান", "শ্যাম্পু", "টুথপেস্ট", "টিস্যু", "পানি", "ইন্টারনেট",
];
const stripMarks = (s: string): string =>
  s.replace(/[ঁংঃ়্‌]/g, "").replace(/ে/g, "ে");
function editDistance(a: string, b: string): number {
  const m = a.length, n = b.length;
  if (Math.abs(m - n) > 2) return 99;
  const dp = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++)
    dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1,
      dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[m][n];
}
/* Exact OCR misreads seen on the user's handwritten note. */
const MISREAD_WORDS: Record<string, string> = {
  "ভিম": "ডিম", "ভতিম": "ডিম", "তিম": "ডিম", "ভ্ম": "ডিম", "ডিম্": "ডিম",
  "আনু": "আলু", "আবু": "আলু", "আলূ": "আলু",
  "পেয়াঙ্": "পেঁয়াজ", "পেয়াজ": "পেঁয়াজ", "পেয়াঙ": "পেঁয়াজ",
  "প্যয়োড্‌": "পেঁয়াজ", "পয়াঙ": "পেঁয়াজ", "পেয়োঙ্‌": "পেঁয়াজ",
  // User's second handwritten photo (2026-12-31): পেঁয়াজ read
  // as প্য়োও / প্য়ো / প্য়োজ / সপ্য়োঙ্, ডিম as ভতিম / তভিম.
  "প্য়োও": "পেঁয়াজ", "প্য়ো": "পেঁয়াজ", "প্য়োজ": "পেঁয়াজ",
  "সপ্য়োঙ্": "পেঁয়াজ", "সেয়াঙ্": "পেঁয়াজ", "প্য়াঙ্": "পেঁয়াজ",
  "তভিম": "ডিম", "ডেম": "ডিম",
};
/* Roman-Bangla / English grocery names, canonical spelling kept
   as the user writes it ("Peyaj", "Alu"). Aliases cover common
   spellings; fuzzy matching below covers OCR slips (piayaj,
   a1u). Exact misreads of the user's handwritten English note
   (2026-12-31: Peyaj read as gay/egy/Regay/Feya, Alu as Au/Aw)
   are mapped like the Bangla misreads above — the preview list
   stays editable, so a wrong guess is one tap to fix. */
const GROCERY_ROMAN: Record<string, string[]> = {
  Peyaj: ["peyaj", "piayaj", "peyaz", "piyaj", "piaj", "peaj", "onion", "onions"],
  Alu: ["alu", "aloo", "aalu", "potato", "potatoes"],
  Dim: ["dim", "deem", "egg", "eggs"],
  Chal: ["chal", "chaal", "rice"],
  Dal: ["dal", "daal", "lentil", "lentils"],
  Tel: ["tel", "oil"],
  Murgi: ["murgi", "murghi", "chicken"],
  Mach: ["mach", "maach", "fish"],
  Mangsho: ["mangsho", "mangso", "meat", "beef", "mutton"],
  Lobon: ["lobon", "labon", "salt"],
  Chini: ["chini", "sugar"],
  Ata: ["ata", "aata", "flour"],
  Moyda: ["moyda", "maida"],
  Rosun: ["rosun", "roshun", "garlic"],
  Ada: ["ada", "aada", "ginger"],
  Morich: ["morich", "marich", "chili", "chilli"],
  Dudh: ["dudh", "doodh", "milk"],
  Sabji: ["sabji", "shobji", "vegetable", "vegetables"],
  Kola: ["kola", "banana"],
  Lebu: ["lebu", "lemon"],
  Pani: ["pani", "water"],
  Sabun: ["sabun", "soap"],
  Cha: ["cha", "tea"],
  Kofi: ["kofi", "coffee"],
  Ruti: ["ruti", "bread"],
  Gas: ["gas"],
  Internet: ["internet"],
};
const ROMAN_MISREADS: Record<string, string> = {
  gay: "Peyaj", egy: "Peyaj", regay: "Peyaj", fegay: "Peyaj",
  feya: "Peyaj", fey: "Peyaj", pey: "Peyaj", pejay: "Peyaj",
  peyai: "Peyaj", pejaj: "Peyaj", roya: "Peyaj", regs: "Peyaj",
  yas: "Peyaj",
  au: "Alu", aw: "Alu", auw: "Alu",
};
/* Proper English words stay English ("Rice" on a printed receipt
   must not become "Chal"); Roman-Bangla spellings canonicalize. */
const ENGLISH_KEEP = new Set([
  "rice", "chicken", "egg", "eggs", "onion", "onions", "potato",
  "potatoes", "fish", "meat", "beef", "mutton", "salt", "sugar",
  "flour", "garlic", "ginger", "chili", "chilli", "milk",
  "vegetable", "vegetables", "banana", "lemon", "water", "soap",
  "tea", "coffee", "bread", "lentil", "lentils", "oil", "gas",
  "internet",
]);
function fixRomanWord(word: string): string {
  // Digit/letter confusion inside a name: A1u -> alu, 0il -> oil.
  const w = word.toLowerCase().replace(/[^a-z0-9]/g, "")
    .replace(/1/g, "l").replace(/0/g, "o");
  if (ROMAN_MISREADS[w]) return ROMAN_MISREADS[w];
  if (ENGLISH_KEEP.has(w)) return w[0].toUpperCase() + w.slice(1);
  for (const [canon, aliases] of Object.entries(GROCERY_ROMAN))
    if (aliases.includes(w)) return canon;
  if (w.length < 3) return word;
  let best: string | null = null, bestD = 99;
  for (const [canon, aliases] of Object.entries(GROCERY_ROMAN))
    for (const a of aliases) {
      const d = editDistance(w, a);
      if (d < bestD) { bestD = d; best = canon; }
    }
  const limit = w.length <= 4 ? 1 : 2;
  return best && bestD <= limit ? best : word;
}
function isRomanGrocery(word: string): boolean {
  const w = word.toLowerCase();
  return Object.keys(GROCERY_ROMAN).some((c) => c.toLowerCase() === w)
    || Object.values(GROCERY_ROMAN).some((a) => a.includes(w));
}

function fixGroceryWord(word: string): string {
  if (MISREAD_WORDS[word]) return MISREAD_WORDS[word];
  if (/^[a-zA-Z0-9).]+$/.test(word) && /[a-zA-Z]/.test(word))
    return fixRomanWord(word);
  if (!/[\u0980-\u09FF]/.test(word) || word.length < 2) return word;
  if (GROCERY_BN.includes(word)) return word;
  const w = stripMarks(word);
  let best: string | null = null, bestD = 99;
  for (const g of GROCERY_BN) {
    const d = editDistance(w, stripMarks(g));
    if (d < bestD) { bestD = d; best = g; }
  }
  // Short words need a very close match; longer words allow 2 edits.
  const limit = w.length <= 3 ? 1 : 2;
  return best && bestD <= limit ? best : word;
}


/* Strict gate (2026-12-31): a non-receipt photo (certificate,
   notice, book page...) must NOT create items. A line qualifies
   only with a clear price pattern and a short grocery-like name.
   Long sentences, certificate/university/award wording, dates and
   years-as-prices are rejected; if nothing qualifies the UI says
   "this does not look like a shopping receipt or list". */
const NON_RECEIPT_RE = /(certificate|certify|university|college|institute|school|academy|award|awarded|presented|hereby|degree|bachelor|master|graduation|convocation|department|faculty|student|scholarship|merit|examination|semester|session|cgpa|gpa|result|roll\s*(no|number)|registration|signature|principal|professor|dean|chairman|board\s+of|in\s+recognition|successfully\s+completed|course|training|workshop|seminar|conference|page|chapter|figure|section|volume|edition|isbn|সনদ|সার্টিফিকেট|বিশ্ববিদ্যালয়|কলেজ|ইনস্টিটিউট|স্কুল|পুরস্কার|ডিগ্রি|বিভাগ|ছাত্র|ছাত্রী|পরীক্ষা|ফলাফল|অধ্যক্ষ|স্বাক্ষর|সম্মাননা|কোর্স|প্রশিক্ষণ)/i;
const DATE_RE = /(\b\d{1,2}\s*[\/-]\s*\d{1,2}\s*[\/-]\s*\d{2,4}\b|\b\d{1,2}\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b|\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}\b)/i;
const GROCERY_EN = /^(rice|chicken|oil|egg|eggs|milk|fish|meat|beef|mutton|onion|potato|garlic|ginger|chili|chilli|salt|sugar|flour|vegetable|vegetables|banana|apple|lemon|tea|coffee|bread|biscuit|soap|shampoo|tissue|gas|water|internet|dal|lentil|soybean|mustard|tomato|cucumber|carrot|brinjal|pumpkin|papaya|mango|orange|dates|honey|butter|cheese|yogurt|curd|noodles|pasta|spice|turmeric|cumin|coriander)$/i;

function isGroceryLike(product: string): boolean {
  const words = product.split(/[\s,]+/).filter(Boolean);
  return words.some((w) => GROCERY_BN.includes(w) || GROCERY_EN.test(w)
    || isRomanGrocery(w));
}

/* Does this line look like "<short item name> <price>"? */
function qualifiesAsItem(
  line: string, before: string, product: string, amount: number,
): boolean {
  if (NON_RECEIPT_RE.test(line) || DATE_RE.test(line)) return false;
  const words = product.split(/[\s,]+/).filter(Boolean);
  // Item names are short; a sentence is not an item.
  if (words.length === 0 || words.length > 5) return false;
  if (product.length > 40) return false;
  // Mostly letters, not a number/code line with a stray word.
  const letters = (product.match(/[a-zA-Z\u0980-\u09FF]/g) ?? []).length;
  if (letters < 2 || letters < product.replace(/\s/g, "").length * 0.6)
    return false;
  if (amount < 5 || amount > 100000) return false;
  // Clear price pattern: currency mark, decimal, thousand comma,
  // or a handwritten separator (=, -, #, /-) before the amount.
  const clearPrice = /(৳|taka|tk\.?|bdt|#|\/-|†)\s*$/i.test(line)
    || /\d[.,]\d{2}\s*$/.test(line)
    || /(৳|tk\.?|bdt)\s*[\d,]+/i.test(line)
    || /[=\-:]\s*[\d,]+\s*(taka|tk|t|k|f|#|\/-|†)?\s*$/i.test(line)
    || HAND_PRICE_RE.test(line);
  // A bare year (1900-2099) is a date, not a price — unless the
  // price pattern is clear or the name is a known grocery.
  if (amount >= 1900 && amount <= 2099 && !clearPrice
      && !isGroceryLike(product)) return false;
  // Unknown long-ish names need a clear price pattern; short
  // grocery-like names (printed or handwritten) pass bare.
  if (!clearPrice && !isGroceryLike(product) && words.length > 3)
    return false;
  return true;
}

function cleanProduct(raw: string): string {
  let p = raw
    .replace(/[|_~^`]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    // handwritten separators before the price: "আলু =", "ডিম -", "ডিম :"
    // ("=" also reads as a stray "5" / "5." / "52.": "আবু 5. ১০০")
    .replace(/\s*[=\-:：]\s*$/, "")
    .replace(/\s+5[2.]?\.?\s*$/, "")
    // trailing qty / unit-price leftovers: "Chicken 1kg x 320",
    // "Egg 12 pcs @ 12.5", "Rice 5 kg", "Oil 2 x"
    .replace(/\s*\d+(?:\.\d+)?\s*(kg|gm|g|litre|liter|l|ml|pcs|pc|piece|dozen|কেজি|গ্রাম|লিটার|পিস|ডজন)\s*(x|@|×)?\s*\d*(?:\.\d+)?\s*$/i, "")
    .replace(/\s*(x|@|×)\s*\d+(?:\.\d+)?\s*$/i, "")
    .replace(/\s+\d+(?:\.\d+)?\s*$/, "")
    .replace(/^[-–—•*#.\s]+|[-–—•*#.\s]+$/g, "")
    .trim();
  // "পেঁয়াজ, আলু" stays one combined item (one price for both);
  // each comma part gets its grocery name fuzzy-corrected.
  p = p.split(",").map((part) => {
    const words = part.trim().split(/\s+/).map(fixGroceryWord);
    // Leading junk fragment before a known item ("Fe yas" read
    // for Peyaj): drop a 1-2 letter non-grocery first word.
    if (words.length > 1 && words[0].length <= 2
        && !isRomanGrocery(words[0]) && !GROCERY_BN.includes(words[0])
        && (isRomanGrocery(words[words.length - 1])
          || GROCERY_BN.includes(words[words.length - 1])))
      words.shift();
    return words.join(" ");
  }).join(", ");
  if (p) p = p[0].toUpperCase() + p.slice(1);
  return p;
}

export function parseReceiptText(raw: string): ReceiptParse {
  const items: ReceiptItem[] = [];
  let total: number | null = null;
  let totalRank = -1; // grand/net beats plain total beats payable
  for (const rawLine of String(raw ?? "").split(/\r?\n/)) {
    const line = toEnglishDigits(rawLine).replace(/\s+/g, " ").trim();
    if (!line) continue;
    let amount: number | null = null;
    let before = "";
    // Misread-five first: "ডিম - ত0" would otherwise parse amount 0.
    const five = line.match(MISREAD_FIVE_RE);
    const m = five ? null : line.match(AMOUNT_RE);
    // Handwritten English price with letter-digits: "= sok" (50tk),
    // "= 2oF" (20tk). "20tk" also reads merged as "= ok" / "= ot".
    const hand = !five && !m ? line.match(HAND_PRICE_RE) : null;
    const handAmt = hand ? handPrice(hand[1]) : null;
    const merged = !five && !m && !handAmt
      ? line.match(/[=\-:]\s*(ok|ot)\s*$/i) : null;
    if (five) {
      amount = /1$/.test(five[1]) ? 50 : 5 * 10 ** (five[1].length - 1);
      before = line.slice(0, five.index).trim();
    } else if (hand && handAmt) {
      amount = handAmt;
      before = line.slice(0, hand.index).trim();
    } else if (merged) {
      amount = 20;
      before = line.slice(0, merged.index).trim();
    } else if (m) {
      amount = Math.round(Number(m[1].replace(/,/g, "")));
      before = line.slice(0, m.index).trim();
    } else continue;
    if (!Number.isFinite(amount) || amount <= 0) continue;
    if (NON_RECEIPT_RE.test(line) || DATE_RE.test(line)) continue;
    if (TOTAL_RE.test(before) && !/sub/i.test(before)) {
      if (amount >= 1900 && amount <= 2099
          && !/(৳|tk\.?|bdt|#|\/-|\d[.,]\d{2})\s*$/i.test(line)) continue;
      const rank = /grand|net|সর্বমোট/i.test(before) ? 2
        : /total|মোট/i.test(before) ? 1 : 0;
      if (rank >= totalRank) { total = amount; totalRank = rank; }
      continue;
    }
    if (SKIP_RE.test(before) || HEADER_RE.test(before)) continue;
    // Phone / date / invoice-number lines: mostly digits, no name.
    const product = cleanProduct(before);
    if (!product || !/[a-zA-Z\u0980-\u09FF]/.test(product)) continue;
    if (product.length < 2) continue;
    if (!qualifiesAsItem(line, before, product, amount)) continue;
    items.push({ product, price: amount });
    if (items.length >= 30) break;
  }
  return { items, total };
}

/* Known grocery name (Bangla, Roman-Bangla or English)? Used to
   merge items across OCR passes without letting junk lines in. */
export function receiptItemKnown(product: string): boolean {
  return isGroceryLike(product);
}

/* Score an OCR attempt: known grocery names and confidence count
   most, so a junk-filled pass with more "items" cannot beat a
   clean pass with the real items. */
export function receiptAttemptScore(items: ReceiptItem[], conf: number): number {
  let score = conf / 25;
  for (const it of items) {
    const words = it.product.split(/[\s,]+/).filter(Boolean);
    const known = words.length <= 3 && words.some((w) => GROCERY_BN.includes(w) ||
      isRomanGrocery(w) ||
      /^(rice|chicken|oil|egg|eggs|milk|fish|meat|onion|potato|vegetable|gas|water|internet)$/i.test(w));
    if (it.price < 10) continue; // junk lines end in tiny numbers
    score += known ? 3 : 1;
    if (it.price <= 100000) score += 0.5;
  }
  return score;
}

/* OCR rescue gate (2026-12-31): when vision fails (Groq quota
   exhausted after heavy testing), the on-device OCR best pass
   used to fill the form with ANY gated line — the Peyaj 50 /
   Alu 20 note came back as one garbled item "Ari X 84". A
   rescue reading is only shown when its names are clean and
   grocery-like at decent confidence; otherwise the caller
   shows the real vision error (wait / try again) instead of
   garbage the user might save. Vision stays primary; this
   only governs the OCR-only fallback. */
function cleanRescueName(product: string): boolean {
  const name = String(product ?? "").trim();
  if (name.length < 2 || name.length > 40) return false;
  if (/[0-9০-৯]/.test(name)) return false;
  if (/[^\p{L}\p{M}\s,()\-/]/u.test(name)) return false;
  const tokens = name.split(/[\s,]+/).filter(Boolean);
  if (tokens.length === 0 || tokens.length > 4) return false;
  for (const tok of tokens) {
    if (/^[a-zA-Z]+$/.test(tok)) {
      // "Ari X": a 1-2 letter Latin fragment is a misread, not
      // an item (known short names like "Cha"/"Gas" are 3+).
      if (tok.length < 3) return false;
      if (tok.length >= 4 && !/[aeiou]/i.test(tok)) return false;
    } else if (tok.length < 2) return false;
  }
  return true;
}
export type OcrRescue = {
  items: ReceiptItem[]; total: number | null; conf: number;
};
/** Filter an OCR-only result down to a trustworthy rescue, or
    null when nothing clean remains. A single rescued item must
    be a known grocery (one unknown line is exactly how garble
    slipped in); with 2+ clean lines, clean unknown names are
    kept (printed receipts). Confidence must be decent, unless
    2+ known items corroborate across passes. A total alone
    needs strong confidence. Identical lines are kept. */
export function cleanOcrRescue(
  best: { items: ReceiptItem[]; total: number | null; conf?: number }
    | null | undefined,
  attempts: { items: ReceiptItem[]; conf: number }[] = [],
): OcrRescue | null {
  if (!best) return null;
  const conf = best.conf ?? 0;
  const clean = (best.items ?? []).filter((it) =>
    it.price >= 10 && it.price <= 100000 && cleanRescueName(it.product));
  const known = clean.filter((it) => receiptItemKnown(it.product));
  const corroborated = new Set<string>();
  for (const a of attempts) for (const it of a.items) {
    const key = it.product.replace(/[\s,]+/g, " ").trim().toLowerCase();
    if (attempts.filter((x) => x.items.some((y) =>
      y.product.replace(/[\s,]+/g, " ").trim().toLowerCase() === key
      && y.price === it.price)).length >= 2)
      corroborated.add(key);
  }
  const decent = conf >= 40
    || (conf >= 35 && known.length >= 1)
    || corroborated.size >= 2;
  if (!decent) return null;
  let items = clean;
  if (items.length === 1 && !receiptItemKnown(items[0].product))
    items = [];
  if (items.length === 0) {
    // Total alone only on a strong reading.
    return best.total && conf >= 55
      ? { items: [], total: best.total, conf } : null;
  }
  return { items,
    total: items.length === (best.items ?? []).length ? best.total : null,
    conf };
}
