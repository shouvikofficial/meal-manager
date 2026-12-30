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
   handwritten: = ১০০#, - ৫০#, ১০০/- (the # /- is "taka" in notes).
   A misread handwritten ৫ before zeros (ত০ / ড০) also counts. */
const AMOUNT_RE = /(?:৳|tk\.?|bdt)?\s*(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(?:৳|tk\.?|bdt|#|\/-|\/)?\s*$/i;
const MISREAD_FIVE_RE = /(?:^|[\s=\-:])\s*([তড]0+)\s*(?:#|\/-|\/)?[\s.।]*$/;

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
  "ভিম": "ডিম", "তিম": "ডিম", "ভ্ম": "ডিম", "ডিম্": "ডিম",
  "আনু": "আলু", "আবু": "আলু", "আলূ": "আলু",
  "পেয়াঙ্": "পেঁয়াজ", "পেয়াজ": "পেঁয়াজ", "পেয়াঙ": "পেঁয়াজ",
  "প্যয়োড্‌": "পেঁয়াজ", "পয়াঙ": "পেঁয়াজ", "পেয়োঙ্‌": "পেঁয়াজ",
};
function fixGroceryWord(word: string): string {
  if (MISREAD_WORDS[word]) return MISREAD_WORDS[word];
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

function cleanProduct(raw: string): string {
  let p = raw
    .replace(/[|_~^`]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    // handwritten separators before the price: "আলু =", "ডিম -", "ডিম :"
    .replace(/\s*[=\-:：]\s*$/, "")
    // trailing qty / unit-price leftovers: "Chicken 1kg x 320",
    // "Egg 12 pcs @ 12.5", "Rice 5 kg", "Oil 2 x"
    .replace(/\s*\d+(?:\.\d+)?\s*(kg|gm|g|litre|liter|l|ml|pcs|pc|piece|dozen|কেজি|গ্রাম|লিটার|পিস|ডজন)\s*(x|@|×)?\s*\d*(?:\.\d+)?\s*$/i, "")
    .replace(/\s*(x|@|×)\s*\d+(?:\.\d+)?\s*$/i, "")
    .replace(/\s+\d+(?:\.\d+)?\s*$/, "")
    .replace(/^[-–—•*#.\s]+|[-–—•*#.\s]+$/g, "")
    .trim();
  // "পেঁয়াজ, আলু" stays one combined item (one price for both);
  // each comma part gets its grocery name fuzzy-corrected.
  p = p.split(",").map((part) =>
    part.trim().split(/\s+/).map(fixGroceryWord).join(" ")).join(", ");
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
    if (five) {
      amount = 5 * 10 ** (five[1].length - 1);
      before = line.slice(0, five.index).trim();
    } else if (m) {
      amount = Math.round(Number(m[1].replace(/,/g, "")));
      before = line.slice(0, m.index).trim();
    } else continue;
    if (!Number.isFinite(amount) || amount <= 0) continue;
    if (TOTAL_RE.test(before) && !/sub/i.test(before)) {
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
    items.push({ product, price: amount });
    if (items.length >= 30) break;
  }
  return { items, total };
}

/* Score an OCR attempt: known grocery names and confidence count
   most, so a junk-filled pass with more "items" cannot beat a
   clean pass with the real items. */
export function receiptAttemptScore(items: ReceiptItem[], conf: number): number {
  let score = conf / 25;
  for (const it of items) {
    const words = it.product.split(/[\s,]+/).filter(Boolean);
    const known = words.length <= 3 && words.some((w) => GROCERY_BN.includes(w) ||
      /^(rice|chicken|oil|egg|eggs|milk|fish|meat|onion|potato|vegetable|gas|water|internet)$/i.test(w));
    if (it.price < 10) continue; // junk lines end in tiny numbers
    score += known ? 3 : 1;
    if (it.price <= 100000) score += 0.5;
  }
  return score;
}
