/**
 * Smart "What did you buy?" suggestions for one flat.
 *
 * Pure and dependency-free so the browser (Add purchase chips) and the
 * core tests use exactly the same logic. The flat's own most-bought
 * items come first; a flat with few or no purchases is filled up with
 * common items so the chips are always useful.
 */

export type ItemSuggestion = {
  /** Display name: the spelling this flat uses most for the item. */
  name: string;
  /** How many times the flat bought it (0 for a common-item filler). */
  count: number;
  /** Price of the most recent purchase, or null if never bought. */
  lastPriceCents: number | null;
};

export const COMMON_ITEMS = [
  "Rice", "Chicken", "Oil", "Egg", "Vegetables", "Gas", "Water", "Internet",
] as const;

type PurchaseLike = {
  product: string;
  priceCents: number;
  date?: string;
  createdAt?: string;
};

/** "  Chicken   Curry " and "chicken curry" are the same item. */
const cleanName = (v: unknown): string => String(v ?? "").trim().replace(/\s+/g, " ");

/** When a purchase happened, for "most recent" comparisons. The buying
 *  date decides first; the time it was added breaks a same-day tie. */
function recency(p: PurchaseLike, index: number): [number, number, number] {
  const day = p.date ? Date.parse(p.date + "T12:00:00") : NaN;
  const added = p.createdAt ? Date.parse(p.createdAt) : NaN;
  return [
    Number.isFinite(day) ? day : Number.isFinite(added) ? added : 0,
    Number.isFinite(added) ? added : 0,
    // Purchases are stored newest first, so an earlier row is newer.
    -index,
  ];
}
const newer = (a: [number, number, number], b: [number, number, number]): boolean =>
  a[0] !== b[0] ? a[0] > b[0] : a[1] !== b[1] ? a[1] > b[1] : a[2] > b[2];

export function smartItemSuggestions(
  expenses: readonly PurchaseLike[],
  limit = 8,
): ItemSuggestion[] {
  type Group = {
    count: number;
    spellings: Map<string, { count: number; last: [number, number, number] }>;
    last: [number, number, number];
    lastPriceCents: number;
  };
  const groups = new Map<string, Group>();

  (expenses ?? []).forEach((e, index) => {
    const name = cleanName(e?.product);
    if (!name) return;
    const key = name.toLowerCase();
    const when = recency(e, index);
    let g = groups.get(key);
    if (!g) {
      g = { count: 0, spellings: new Map(), last: when, lastPriceCents: e.priceCents };
      groups.set(key, g);
    }
    g.count++;
    const spelling = g.spellings.get(name) ?? { count: 0, last: when };
    spelling.count++;
    if (newer(when, spelling.last)) spelling.last = when;
    g.spellings.set(name, spelling);
    if (newer(when, g.last)) {
      g.last = when;
      g.lastPriceCents = e.priceCents;
    }
  });

  const bought = [...groups.values()]
    .map((g) => {
      // Keep the spelling used most. On a tie prefer a clean spelling
      // ("Rice" over "RICE" or "rice"), then the newest spelling.
      const cleanScore = (s: string) =>
        /[a-z]/.test(s) && /[A-Z]/.test(s) ? 2 : /[a-z]/.test(s) ? 1 : 0;
      const name = [...g.spellings.entries()]
        .sort((a, b) =>
          b[1].count - a[1].count ||
          cleanScore(b[0]) - cleanScore(a[0]) ||
          (newer(b[1].last, a[1].last) ? 1 : -1))[0][0];
      return { name, count: g.count, lastPriceCents: g.lastPriceCents, last: g.last };
    })
    // Most bought first; equally bought items: most recently bought first.
    .sort((a, b) => b.count - a.count || (newer(b.last, a.last) ? 1 : -1));

  const out: ItemSuggestion[] = bought
    .slice(0, limit)
    .map(({ name, count, lastPriceCents }) => ({ name, count, lastPriceCents }));

  if (out.length < limit) {
    const have = new Set(out.map((s) => s.name.toLowerCase()));
    for (const name of COMMON_ITEMS) {
      if (out.length >= limit) break;
      if (!have.has(name.toLowerCase()))
        out.push({ name, count: 0, lastPriceCents: null });
    }
  }
  return out;
}

/** The suggestion matching a typed name (any spelling/case), if bought before. */
export function suggestionFor(
  suggestions: readonly ItemSuggestion[],
  typed: string,
): ItemSuggestion | null {
  const key = cleanName(typed).toLowerCase();
  if (!key) return null;
  return suggestions.find((s) => s.name.toLowerCase() === key && s.lastPriceCents !== null) ?? null;
}
