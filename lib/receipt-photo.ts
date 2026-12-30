/* Pure helpers for preparing a receipt photo for Groq Vision
   (2026-12-31): a CamScanner image read fine, but a raw camera
   photo came back "could not read clearly". Raw camera photos
   differ in three ways: EXIF rotation (the pixels are sideways,
   the rotation lives only in metadata the vision model never
   sees), bigger size (the old <=1400px q0.85 shrink blurred
   handwriting), and low contrast / shadows. Worse, in a raw
   photo the writing is often a small grey patch in the middle
   of a big page (Day/Date header, shadows, blank paper), so
   the model sees tiny faint digits — while the same note
   CamScanner-cropped to the writing on white paper reads
   fine, at a few hundred KB. It is not the MB: we already
   shrink. So the client now bakes EXIF orientation into the
   pixels, compresses to <=1600px JPEG q0.85 (~300-500 KB),
   AND always sends a second CamScanner-like version in
   parallel: auto-cropped to the writing band, grayscale
   (colour cast gone, paper white), levels-stretched and
   sharpened. The two readings merge; on-device OCR still
   cross-checks prices and is the offline fallback.
   Everything here is pure so scripts/test-core.mjs can
   unit-test it. */

export const VISION_MAX_PX = 1600;
export const VISION_JPEG_QUALITY = 0.85;
/* Aim for a CamScanner-sized upload: step quality down only
   while the encode is above this, never below the ladder. */
export const VISION_TARGET_BYTES = 550 * 1024;
/* An already-clean scan a little over 1600px still keeps its
   original bytes (re-encoding only loses quality). */
export const KEEP_ORIGINAL_MAX_PX = 1800;
/* Server cap for /api/receipt-vision (base64 headroom under
   Groq's limit); the client re-encodes under this. */
export const VISION_MAX_BYTES = 2.5 * 1024 * 1024;
/* Keep an untouched original only when it is already small
   enough for the cap with headroom. */
export const KEEP_ORIGINAL_MAX_BYTES = 2.2 * 1024 * 1024;
/* Quality ladder toward the ~500 KB target / under the cap. */
export const VISION_QUALITY_LADDER = [0.85, 0.78, 0.7, 0.62];

/** EXIF orientation (1-8) from JPEG header bytes; 1 when absent
    or unparseable. Only the header is needed, so the client
    passes the first ~256 KB of the file. */
export function exifOrientation(buf: Uint8Array): number {
  try {
    if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return 1;
    let i = 2;
    while (i + 4 <= buf.length) {
      if (buf[i] !== 0xff) return 1;
      const marker = buf[i + 1];
      if (marker === 0xda || marker === 0xd9) return 1; // scan data / end
      const len = (buf[i + 2] << 8) | buf[i + 3];
      if (len < 2 || i + 2 + len > buf.length + 2) return 1;
      if (marker === 0xe1 && len >= 8
          && String.fromCharCode(...buf.slice(i + 4, i + 10)) === "Exif\0\0") {
        const t = i + 10; // TIFF header start
        const le = buf[t] === 0x49 && buf[t + 1] === 0x49; // "II"
        const be = buf[t] === 0x4d && buf[t + 1] === 0x4d; // "MM"
        if (!le && !be) return 1;
        const u16 = (o: number) => le
          ? buf[t + o] | (buf[t + o + 1] << 8)
          : (buf[t + o] << 8) | buf[t + o + 1];
        const u32 = (o: number) => le
          ? (buf[t + o] | (buf[t + o + 1] << 8)
            | (buf[t + o + 2] << 16) | (buf[t + o + 3] << 24)) >>> 0
          : ((buf[t + o] << 24) | (buf[t + o + 1] << 16)
            | (buf[t + o + 2] << 8) | buf[t + o + 3]) >>> 0;
        if (u16(2) !== 42) return 1;
        const ifd = u32(4);
        if (t + ifd + 2 > buf.length) return 1;
        const count = u16(ifd);
        for (let e = 0; e < count; e++) {
          const o = ifd + 2 + e * 12;
          if (t + o + 12 > buf.length) return 1;
          if (u16(o) === 0x0112) { // Orientation tag, SHORT, count 1
            const v = u16(o + 8);
            return v >= 1 && v <= 8 ? v : 1;
          }
        }
        return 1;
      }
      i += 2 + len;
    }
  } catch { /* fall through */ }
  return 1;
}

/** Is this a HEIC/HEIF photo? Camera apps (iPhone, some
    Android) save HEIC, which Android Chrome cannot decode at
    all — the receipt flow converts those to JPEG in the app
    (lazy-loaded decoder, only when one is picked). Type and
    name can both be missing/empty from a phone picker, so the
    ISO-BMFF "ftyp" brand in the header bytes is checked too:
    major brand at bytes 8-12, compatible brands after that. */
const HEIF_BRANDS = new Set([
  "heic", "heix", "hevc", "hevx", "heim", "heis", "hevm",
  "hevs", "mif1", "mif2", "msf1", "heif",
]);
export function isHeicPhoto(opts: {
  type?: string; name?: string; head?: Uint8Array;
}): boolean {
  const type = String(opts.type ?? "").toLowerCase().split(";")[0].trim();
  if (type === "image/heic" || type === "image/heif"
      || type === "image/heic-sequence" || type === "image/heif-sequence")
    return true;
  if (/\.(heic|heif)$/i.test(String(opts.name ?? ""))) return true;
  const b = opts.head;
  if (!b || b.length < 12) return false;
  const text = (i: number, n: number) =>
    String.fromCharCode(...b.slice(i, i + n));
  if (text(4, 4) !== "ftyp") return false;
  if (HEIF_BRANDS.has(text(8, 4))) return true;
  // Compatible brands: 4-byte codes from offset 16 to box end.
  const boxSize = ((b[0] << 24) | (b[1] << 16)
    | (b[2] << 8) | b[3]) >>> 0;
  const end = Math.min(b.length, boxSize >= 16 ? boxSize : b.length);
  for (let i = 16; i + 4 <= end; i += 4)
    if (HEIF_BRANDS.has(text(i, 4))) return true;
  return false;
}

/** Display size after EXIF orientation: 5-8 swap width/height. */
export function orientedSize(
  w: number, h: number, orientation: number,
): { w: number; h: number } {
  return orientation >= 5 && orientation <= 8 ? { w: h, h: w } : { w, h };
}

/** Scale (w,h) down to fit maxPx on the long side; never upscale. */
export function fitSize(
  w: number, h: number, maxPx: number,
): { w: number; h: number } {
  const s = Math.min(1, maxPx / Math.max(1, w, h));
  return {
    w: Math.max(1, Math.round(w * s)),
    h: Math.max(1, Math.round(h * s)),
  };
}

/** Keep the original bytes only when nothing needs fixing:
    already upright (no EXIF rotation to bake in), already
    <=1800px, under the upload cap, and a type the vision route
    accepts. A PNG note re-encoded to JPEG read worse, and a
    CamScanner image is already contrast-enhanced — both stay
    untouched. Anything else is re-encoded upright at
    <=1600px q0.85 toward ~500 KB. */
export function keepOriginalPhoto(opts: {
  w: number; h: number; size: number; type: string; orientation: number;
}): boolean {
  const type = String(opts.type ?? "").toLowerCase().split(";")[0].trim();
  return opts.orientation === 1
    && Math.max(opts.w, opts.h) <= KEEP_ORIGINAL_MAX_PX
    && opts.size <= KEEP_ORIGINAL_MAX_BYTES
    && ["image/jpeg", "image/png", "image/webp"].includes(type);
}

const nameTokens = (s: string) => new Set(
  s.toLowerCase().replace(/[\u0981\u0982\u0983\u09bc]/g, "")
    .split(/[^\p{L}\p{M}]+/u).filter(Boolean));
const sameItemName = (a: string, b: string) => {
  const ta = [...nameTokens(a)], tb = [...nameTokens(b)];
  if (!ta.length || !tb.length) return false;
  const inter = ta.filter((t) => tb.includes(t)).length;
  return inter === Math.min(ta.length, tb.length)
    || inter / (ta.length + tb.length - inter) >= 0.5;
};

/** Merge a price-verification pass (price-region crop) into
    the first reading: a matching item takes the verification
    price, everything else keeps the first reading, and a
    verification-only item is NEVER added (the crop cuts names
    off, so a partial name must not become a duplicate row).
    Name matching is token-subset, so the crop reading
    "আলু = ১০০" still fixes "পেঁয়াজ, আলু". A same-image
    re-ask at temperature 0 would just repeat a ১০০→200
    misread; the zoomed price crop is a genuinely different,
    bigger look at the digits. */
export function mergeVerifiedPrices<T extends { product: string; price: number }>(
  items: T[], verified: { product: string; price: number }[],
): T[] {
  return items.map((it) => {
    const hit = verified.find((v) => sameItemName(it.product, v.product));
    return hit && hit.price !== it.price ? { ...it, price: hit.price } : it;
  });
}

/** Price-region crop box inside the scan/writing box: the
    right ~68% of the writing band, where prices sit on both
    handwritten notes and printed receipts, keeping enough of
    each name to match the line. Sent to vision enlarged when
    OCR disagrees with the first reading or found nothing to
    cross-check — the digits fill the frame instead of being
    a small patch the model guesses at (১০০ read as ২০০). */
export function priceCropBox(
  box: { x: number; y: number; w: number; h: number },
): { x: number; y: number; w: number; h: number } {
  const cut = Math.round(box.w * 0.32);
  return { x: box.x + cut, y: box.y, w: box.w - cut, h: box.h };
}

export type VisionOutcome = "items" | "not-list" | "retry" | "fallback";

/** What the client does with one /api/receipt-vision answer.
    - items: show them.
    - not-list: isList:false is authoritative (certificate etc.)
      — show the not-a-list message, NEVER retry or OCR-fallback,
      so a certificate can never become items.
    - retry: the model saw a list but extracted nothing, or the
      read failed outright (combineVisionData then lets the
      other parallel reading decide).
    - fallback: no key / rate limit / signed out / network. */
export function visionOutcome(data: {
  ok?: boolean; isList?: boolean; items?: unknown[]; code?: string;
} | null | undefined): VisionOutcome {
  if (!data) return "fallback";
  if (data.ok && data.isList === false) return "not-list";
  if (data.ok && Array.isArray(data.items) && data.items.length > 0)
    return "items";
  if (data.ok && data.isList === true) return "retry"; // list, but empty
  if (!data.ok && data.code === "failed") return "retry";
  return "fallback";
}

/** Cross-check vision prices against on-device OCR (2026-12-31:
    Groq Vision read পেঁয়াজ, আলু = ১০০ as 200 on the phone, while
    tesseract's Bangla pass read ১০০ correctly — but at confidence
    37, in ONE attempt, so the old "2 passes or conf >= 55" rule
    never overrode and 200 stood). Vision keeps the item names
    (it understands the list far better); OCR only corrects a
    price, never adds items, so junk OCR lines and certificates
    cannot slip in through the merge. An OCR price wins when it
    has more votes than the vision price AND the evidence is
    clear, where clear is any of:
    - two or more OCR passes agreeing, or
    - one pass at decent confidence (>= 55), or
    - a "list-consistent" pass: it matched at least two of the
      vision items and agrees with vision on another item's
      price — that pass is plainly reading the same list, so
      its differing price (১০০, with ডিম ৫০ agreeing) is
      trusted even at handwriting confidence ~35, or
    - a "clean" pass at conf >= 40 whose every item matches a
      vision item (no junk lines): the raw-camera JPG case —
      OCR on the full photo read only "পেঁয়াজ আলু ১০০"
      (conf 46, ডিম line garbled away), so it was neither
      list-consistent nor confident enough and vision's ২০০
      stood unless a later pass happened to repeat ১০০
      before the wait timed out. A gated, name-matched,
      junk-free reading at conf 40+ is plainly the same list.
    Name matching ignores Bangla diacritic spelling variants
    (পেঁয়াজ / পেয়াজ) and small OCR letter errors.
    ocrPriceCheck also reports disagreements the evidence was
    too weak to settle, and whether OCR matched anything at
    all, so the caller can ask vision again on a zoomed
    price-region crop instead of silently keeping ২০০. */
export type OcrPriceCheck<T> = {
  items: T[];
  disagreements: { product: string; visionPrice: number; ocrPrice: number }[];
  hasEvidence: boolean;
};
export function ocrPriceCheck<T extends { product: string; price: number }>(
  items: T[],
  attempts: { items: { product: string; price: number }[]; conf: number }[],
): OcrPriceCheck<T> {
  const norm = (s: string) => s.toLowerCase()
    .replace(/[\u0981\u0982\u0983\u09bc]/g, "");
  const tokens = (s: string) => new Set(
    norm(s).split(/[^\p{L}\p{M}]+/u).filter(Boolean));
  const near = (a: string, b: string) => {
    if (a === b) return true;
    if (Math.min(a.length, b.length) < 3) return false;
    // Small edit distance: OCR letter slips in a name.
    const dp = Array.from({ length: a.length + 1 },
      (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) dp[0][j] = j;
    for (let i = 1; i <= a.length; i++)
      for (let j = 1; j <= b.length; j++)
        dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1,
          dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return dp[a.length][b.length]
      <= Math.max(1, Math.floor(Math.max(a.length, b.length) / 3));
  };
  const matches = (a: string, b: string) => {
    const ta = [...tokens(a)], tb = [...tokens(b)];
    if (!ta.length || !tb.length) return false;
    const inter = ta.filter((t) => tb.some((u) => near(t, u))).length;
    if (!inter) return false;
    // Equal, one name inside the other ("পেঁয়াজ" in "পেঁয়াজ, আলু"),
    // or mostly the same words.
    return inter === Math.min(ta.length, tb.length)
      || inter / (ta.length + tb.length - inter) >= 0.5;
  };
  /* Per attempt: which vision items it matched, whether it
     agrees with vision on at least one of them, and whether
     it is "clean" (every item it found is a vision item). */
  const attemptInfo = attempts.map((a) => {
    const matched = new Set<number>();
    let agrees = false;
    a.items.forEach((o) => items.forEach((it, i) => {
      if (!matches(it.product, o.product)) return;
      matched.add(i);
      if (o.price === it.price) agrees = true;
    }));
    const clean = a.items.length > 0 && a.items.every((o) =>
      items.some((it) => matches(it.product, o.product)));
    return { matched, clean, listConsistent: matched.size >= 2 && agrees };
  });
  const hasEvidence = attemptInfo.some((a) => a.matched.size > 0);
  const disagreements: OcrPriceCheck<T>["disagreements"] = [];
  const merged = items.map((it) => {
    const votes = new Map<number,
      { n: number; conf: number; consistent: boolean; clean: boolean }>();
    attempts.forEach((a, ai) => {
      for (const o of a.items) {
        if (!matches(it.product, o.product)) continue;
        const v = votes.get(o.price)
          ?? { n: 0, conf: 0, consistent: false, clean: false };
        v.n++; v.conf = Math.max(v.conf, a.conf ?? 0);
        if (attemptInfo[ai].listConsistent) v.consistent = true;
        if (attemptInfo[ai].clean && (a.conf ?? 0) >= 40) v.clean = true;
        votes.set(o.price, v);
      }
    });
    const ranked = [...votes.entries()]
      .sort((x, y) => y[1].n - x[1].n || y[1].conf - x[1].conf);
    const [price, v] = ranked[0] ?? [];
    if (price == null || price === it.price) return it;
    const visionVotes = votes.get(it.price)?.n ?? 0;
    const clear = v.n >= 2 || v.conf >= 55 || v.consistent || v.clean;
    if (clear && v.n > visionVotes) return { ...it, price };
    /* Real but unsettled disagreement: let a zoomed
       price-crop vision pass arbitrate (conf floor keeps
       pure-noise attempts from costing a call). */
    if (v.conf >= 30)
      disagreements.push({ product: it.product,
        visionPrice: it.price, ocrPrice: price });
    return it;
  });
  return { items: merged, disagreements, hasEvidence };
}

export function mergeOcrPrices<T extends { product: string; price: number }>(
  items: T[],
  attempts: { items: { product: string; price: number }[]; conf: number }[],
): T[] {
  return ocrPriceCheck(items, attempts).items;
}

/** Ink threshold from a grayscale histogram (Otsu), clamped so
    a shadowed grey page and a clean white scan both split ink
    from paper. Fixed <120 missed faint pencil and counted
    shadows as writing. */
export function inkThreshold(hist: number[]): number {
  const total = hist.reduce((a, b) => a + b, 0);
  if (!total) return 120;
  let sum = 0;
  for (let v = 0; v < 256; v++) sum += v * (hist[v] ?? 0);
  let sumB = 0, wB = 0, best = -1, cut = 120;
  for (let v = 0; v < 256; v++) {
    wB += hist[v] ?? 0;
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += v * (hist[v] ?? 0);
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) { best = between; cut = v; }
  }
  return Math.max(70, Math.min(175, cut));
}

/** CamScanner-like crop box around the writing bounds, with a
    margin so descenders/digits are never clipped. Returns the
    full frame when the bounds are unusable or already cover
    (almost) everything — a full printed receipt stays whole. */
export function scanCropBox(
  w: number, h: number,
  b: { minX: number; minY: number; maxX: number; maxY: number } | null,
): { x: number; y: number; w: number; h: number } {
  const full = { x: 0, y: 0, w, h };
  if (!b || b.maxX <= b.minX || b.maxY <= b.minY) return full;
  const bw = b.maxX - b.minX, bh = b.maxY - b.minY;
  if (bw < w * 0.12 || bh < h * 0.03) return full; // stray mark
  const mx = bw * 0.08 + 20, my = bh * 0.12 + 20;
  const x = Math.max(0, Math.floor(b.minX - mx));
  const y = Math.max(0, Math.floor(b.minY - my));
  const cw = Math.min(w - x, Math.ceil(bw + mx * 2));
  const ch = Math.min(h - y, Math.ceil(bh + my * 2));
  if (cw > w * 0.96 && ch > h * 0.96) return full;
  return { x, y, w: cw, h: ch };
}

/** Levels stretch for the scan version: ink (lo) -> black,
    paper (hi, a high percentile of the crop) -> white, with a
    slight gamma so faint strokes darken without blowing out. */
export function scanLevelsLut(lo: number, hi: number): Uint8ClampedArray {
  const lut = new Uint8ClampedArray(256);
  const span = Math.max(30, hi - lo);
  for (let v = 0; v < 256; v++) {
    const t = Math.max(0, Math.min(1, (v - lo) / span));
    lut[v] = Math.round(255 * Math.pow(t, 0.9));
  }
  return lut;
}

/** Unsharp mask on a grayscale plane (3x3 blur difference):
    handwriting edges get crisper after the crop upscale,
    like CamScanner's sharpening. Amount ~0.5 is gentle. */
export function unsharpGray(
  src: Uint8ClampedArray, w: number, h: number, amount = 0.5,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let sum = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      sum += src[yy * w + xx]; n++;
    }
    const i = y * w + x;
    out[i] = src[i] + amount * (src[i] - sum / n);
  }
  return out;
}

type VisionItem = { product: string; price: number };

/** Merge the two parallel vision readings (original photo +
    CamScanner-like scan crop). The scan crop is the clearer
    look at the digits, so its price wins for a matching item;
    an item only one reading found is kept (a line at the page
    edge can be cropped out, a faint line can be missed in the
    full photo). Order follows the original reading first. */
export function mergeVisionItems(
  original: VisionItem[], scan: VisionItem[],
): VisionItem[] {
  const out: VisionItem[] = original.map((it) => {
    const hit = scan.find((s) => sameItemName(it.product, s.product));
    return hit ? { ...it, price: hit.price } : it;
  });
  for (const s of scan)
    if (!out.some((it) => sameItemName(it.product, s.product)))
      out.push(s);
  return out;
}

export type VisionData = {
  ok?: boolean; isList?: boolean; items?: VisionItem[];
  priceChecked?: boolean; code?: string;
} | null | undefined;

/** Combine the original + scan answers into one. Items from
    EITHER reading win: a raw camera photo the model called
    "not a list" (tiny grey writing) must not veto the scan
    crop that read it clearly — and a certificate's crop is
    still a certificate, so both readings say not-a-list and
    no items appear. Not-a-list from either, with no items
    anywhere, stays authoritative (no OCR fallback). Anything
    else (no key / limit / network on both) falls back to OCR. */
export function combineVisionData(
  original: VisionData, scan: VisionData,
): VisionData {
  const itemsOf = (d: VisionData) =>
    d?.ok && Array.isArray(d.items) ? d.items : [];
  const a = itemsOf(original), b = itemsOf(scan);
  if (a.length || b.length)
    return { ok: true, isList: true, items: mergeVisionItems(a, b),
      priceChecked: original?.priceChecked !== false
        && scan?.priceChecked !== false };
  if (visionOutcome(original) === "not-list"
      || visionOutcome(scan) === "not-list")
    return { ok: true, isList: false, items: [], priceChecked: true };
  return null; // both failed/unavailable -> on-device OCR
}
