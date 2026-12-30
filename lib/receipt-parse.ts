/* Receipt OCR text -> items + total. Pure, unit-tested.
   Printed shop receipts, English or Bangla digits:
     Rice 5kg        550.00
     Chicken 1kg x 320   320
     ডিম 12 pcs      ১৫০
     Total           1,020.00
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

/* Amount at end of line: 550, 550.00, 1,250.50, ৳550, Tk 550 */
const AMOUNT_RE = /(?:৳|tk\.?|bdt)?\s*(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(?:৳|tk\.?|bdt|\/-)?\s*$/i;

function cleanProduct(raw: string): string {
  let p = raw
    .replace(/[|_~^`]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    // trailing qty / unit-price leftovers: "Chicken 1kg x 320",
    // "Egg 12 pcs @ 12.5", "Rice 5 kg", "Oil 2 x"
    .replace(/\s*\d+(?:\.\d+)?\s*(kg|gm|g|litre|liter|l|ml|pcs|pc|piece|dozen|কেজি|গ্রাম|লিটার|পিস|ডজন)\s*(x|@|×)?\s*\d*(?:\.\d+)?\s*$/i, "")
    .replace(/\s*(x|@|×)\s*\d+(?:\.\d+)?\s*$/i, "")
    .replace(/\s+\d+(?:\.\d+)?\s*$/, "")
    .replace(/^[-–—•*#.\s]+|[-–—•*#.\s]+$/g, "")
    .trim();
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
    const m = line.match(AMOUNT_RE);
    if (!m) continue;
    const amount = Math.round(Number(m[1].replace(/,/g, "")));
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const before = line.slice(0, m.index).trim();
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
