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
   and sends a COLOR crop of the writing band, upscaled,
   with no grayscale/levels/binarise (that treatment
   garbled names and dropped items — 2026-12-31). The full
   original is tried once only if the crop reading has
   <2 items or garbled names (dual
   parallel calls burned Groq free quota 3x per photo and
   merged two imperfect readings — 2026-12-31 audit).
   Online reading is AI-only: on-device OCR never runs,
   waits or merges prices there; it is only the clean-only
   offline / no-Groq-key rescue.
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
export const VISION_QUALITY_LADDER = [0.9, 0.85, 0.78, 0.7, 0.62];
/* HEIC -> JPEG conversion quality: full resolution, near-lossless,
   because the converted photo is shrunk/re-encoded right after —
   converting at 0.9 then shrinking at 0.85 double-compressed the
   handwriting (2026-12-31: HEIC camera note read badly while the
   same note CamScanner-JPG read fine). */
export const HEIC_CONVERT_QUALITY = 0.95;

/** Orientation tag (1-8) from a TIFF header at offset t; 1 when
    absent or unparseable. Shared by JPEG APP1 and HEIC Exif. */
function tiffOrientationAt(buf: Uint8Array, t: number): number {
  try {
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
  } catch { /* fall through */ }
  return 1;
}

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
          && String.fromCharCode(...buf.slice(i + 4, i + 10)) === "Exif\0\0")
        return tiffOrientationAt(buf, i + 10);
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

/* HEIC orientation (2026-12-31 audit): heic2any's converted JPEG
   carries NO EXIF, so if the decoder did not bake the rotation
   into the pixels, shrinkPhoto saw orientation 1 and sent the
   writing sideways — scan-band detection and vision both read
   that badly, while the CamScanner JPG of the same note (already
   upright) read fine. Android HEIF stores rotation in the EXIF
   Orientation tag; iPhone HEIC in the irot box. Parse both from
   the original bytes, then let the aspect guard below decide
   whether the decoder already applied it. */
const findBox = (buf: Uint8Array, type: string): number => {
  const [a, b, c, d] = [...type].map((ch) => ch.charCodeAt(0));
  for (let i = 4; i + 4 <= buf.length; i++)
    if (buf[i] === a && buf[i + 1] === b && buf[i + 2] === c
        && buf[i + 3] === d) return i;
  return -1;
};

/** Coded pixel size from the HEIC ispe box (largest one wins —
    thumbnails have their own small ispe); null when absent. */
export function heicCodedSize(
  buf: Uint8Array,
): { w: number; h: number } | null {
  let best: { w: number; h: number } | null = null;
  let from = 0;
  for (;;) {
    const at = findBox(buf.subarray(from), "ispe");
    if (at < 0) break;
    const i = from + at + 4 + 4; // type + version/flags
    if (i + 8 <= buf.length) {
      const u32 = (o: number) => ((buf[o] << 24) | (buf[o + 1] << 16)
        | (buf[o + 2] << 8) | buf[o + 3]) >>> 0;
      const w = u32(i), h = u32(i + 4);
      if (w > 0 && h > 0 && w < 20000 && h < 20000
          && (!best || w * h > best.w * best.h)) best = { w, h };
    }
    from += at + 4;
  }
  return best;
}

/** EXIF orientation from a HEIC file's Exif item ("Exif\0\0" +
    TIFF, usually in the meta box near the start); 1 when absent. */
export function heicExifOrientation(buf: Uint8Array): number {
  for (let i = 0; i + 6 <= buf.length; i++) {
    if (buf[i] === 0x45 && buf[i + 1] === 0x78 && buf[i + 2] === 0x69
        && buf[i + 3] === 0x66 && buf[i + 4] === 0 && buf[i + 5] === 0) {
      const v = tiffOrientationAt(buf, i + 6);
      if (v !== 1) return v;
    }
  }
  return 1;
}

/** irot rotation as an EXIF-style orientation: the box angle is
    anti-clockwise quarter-turns to apply to the coded image, so
    1 = turn 90° CCW (= EXIF 8), 3 = 90° CW (= EXIF 6). The 180°
    case is skipped (aspect cannot verify it, see below). */
export function heicIrotOrientation(buf: Uint8Array): number {
  const at = findBox(buf, "irot");
  if (at < 0 || at + 5 > buf.length) return 1;
  const angle = buf[at + 4] & 0x03;
  return angle === 1 ? 8 : angle === 3 ? 6 : 1;
}

/** Orientation still to bake into a HEIC-converted JPEG. Only
    sideways (5-8) is applied, and only when the converted aspect
    still matches the coded aspect — if the decoder already
    rotated, the aspect is swapped and rotating again would put
    the writing sideways the other way. Unknown sizes: trust the
    EXIF/irot value (Android decoder does not apply EXIF). */
export function heicEffectiveOrientation(opts: {
  exif: number; irot: number;
  coded: { w: number; h: number } | null;
  converted: { w: number; h: number } | null;
}): number {
  const want = opts.exif >= 5 && opts.exif <= 8 ? opts.exif
    : opts.irot >= 5 && opts.irot <= 8 ? opts.irot : 1;
  if (want === 1) return 1;
  const { coded, converted } = opts;
  if (coded && converted && coded.w !== coded.h
      && converted.w !== converted.h
      && (converted.w > converted.h) !== (coded.w > coded.h))
    return 1; // decoder already rotated it upright
  return want;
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

/* Duplicate collapse for merged readings (2026-12-31: the HEIC
   camera note came back with BOTH "পেঁয়াজাল" and
   "পেঁয়াজ আলু ১০০" — one reading squashed the two words into
   a garbled single token, token matching saw no shared word,
   so merge kept both rows). Names are compared joined (spaces
   and punctuation removed, Bangla diacritic variants stripped)
   with a small edit distance, so a squashed/garbled spelling
   still matches its clean form. Same price + fuzzy-same name
   collapses; a clearly garbled form (single squashed token)
   also collapses into a clean spaced/comma form even when the
   garbled reading carried a different (misread) price — the
   clean row and its price win. Genuinely different items at
   the same price (ডিম / ডাল, চাল / ডাল) and the same clean
   name at two prices (two real lines) are kept. */
const joinedName = (s: string) => s.toLowerCase()
  .replace(/[\u0981\u0982\u0983\u09bc]/g, "")
  .replace(/[^\p{L}\p{M}]+/gu, "");
const editDistance = (a: string, b: string) => {
  const dp = Array.from({ length: a.length + 1 },
    (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
};
/** How clean a name looks: spaced/comma multi-word forms beat a
    squashed single token; vowel signs present beat missing
    ones; digits/symbols inside a name look garbled. */
const cleanNameScore = (s: string) => {
  const tokens = [...nameTokens(s)];
  let score = Math.max(0, tokens.length - 1) * 4;
  if (s.includes(",")) score += 2;
  score += Math.min(3, (s.match(/\p{M}/gu) ?? []).length) * 0.5;
  if (/[0-9০-৯]/.test(s)) score -= 3;
  return score;
};
/** Fuzzy same-name test (price ignored): token match, joined
    equality, or a small edit distance on the joined form with
    the same first letter — tight for short names so ডিম and
    ডাল at the same price never collapse. */
export function fuzzySameName(a: string, b: string): boolean {
  if (sameItemName(a, b)) return true;
  const ja = joinedName(a), jb = joinedName(b);
  if (!ja || !jb) return false;
  if (ja === jb) return true;
  if (ja[0] !== jb[0]) return false;
  const max = Math.max(ja.length, jb.length);
  const allowed = max <= 5 ? 1 : max <= 10 ? 2 : Math.floor(max / 4);
  const d = editDistance(ja, jb);
  return d <= allowed && 1 - d / max >= 0.7;
}
/** One name is clearly the garbled squash of the other
    (পেঁয়াজাল vs পেঁয়াজ আলু): joined forms nearly identical,
    but one is a clean spaced/comma name and the other a
    single squashed token. Identical clean lines are NOT
    garbled duplicates — a real receipt may list the same
    item twice, and those both stay. */
const isGarbledDuplicate = (
  a: { product: string; price: number },
  b: { product: string; price: number },
) => {
  if (!fuzzySameName(a.product, b.product)) return false;
  const ja = joinedName(a.product), jb = joinedName(b.product);
  const max = Math.max(ja.length, jb.length);
  return max > 0 && 1 - editDistance(ja, jb) / max >= 0.7
    && Math.abs(cleanNameScore(a.product)
      - cleanNameScore(b.product)) >= 4;
};
/** Collapse ONLY garbled-vs-clean duplicate rows, keeping the
    cleaner name (and its price) at the first row's position.
    Identical lines from a single reading are never removed. */
export function dedupeGarbledDuplicates<T extends { product: string; price: number }>(
  items: T[],
): T[] {
  const out: T[] = [];
  for (const it of items) {
    if (!it || !String(it.product ?? "").trim()) continue;
    const i = out.findIndex((o) => isGarbledDuplicate(o, it));
    if (i < 0) { out.push(it); continue; }
    if (cleanNameScore(it.product) > cleanNameScore(out[i].product))
      out[i] = it;
  }
  return out;
}

/* Photo-quality note (2026-12-31): a photo taken too far away
   (writing a tiny patch of the frame), in low light (ink and
   paper nearly the same grey), or blurred cannot be read
   reliably. Both readings are still tried, and any items
   found are ALWAYS shown editable — hiding them behind a
   "take it closer" error regressed photos that used to read
   fine. The warning is only a note under the items asking
   the user to check carefully (closer/straight/good light
   next time); it stands alone only when zero items were
   found. A confident, agreeing reading needs no note.
   Metrics come from
   preparePhoto: writing-band area/height as a fraction of the
   frame, ink-vs-paper contrast (0-255), and a Laplacian
   sharpness estimate normalised by contrast. Thresholds are
   conservative: the raw-camera note that reads fine (band
   ~22% of frame, contrast ~100) is nowhere near poor. */
export type PhotoQuality = {
  poor: boolean; bandFraction: number;
  contrast: number; sharpness: number;
};
export function assessPhotoQuality(m: {
  bandFraction: number; bandHeightFraction: number;
  contrast: number; sharpness: number;
}): PhotoQuality {
  const poor = m.bandFraction < 0.04
    || m.bandHeightFraction < 0.05
    || m.contrast < 35
    || (m.sharpness < 0.015 && m.bandFraction < 0.18);
  return { poor, bandFraction: m.bandFraction,
    contrast: m.contrast, sharpness: m.sharpness };
}
/** Names that look like misreads rather than groceries: digits
    or symbols inside, a very long squashed token, or a Latin
    token with no vowel. Clean Bangla/English names pass. */
export function receiptItemsGarbled(
  items: { product: string; price: number }[],
): boolean {
  return items.some((it) => {
    const name = String(it.product ?? "").trim();
    if (name.length < 2) return true;
    if (/[0-9০-৯]/.test(name)) return true;
    if (/[^\p{L}\p{M}\s,()\-/]/u.test(name)) return true;
    const tokens = [...nameTokens(name)];
    if (tokens.length === 1 && joinedName(name).length > 12)
      return true;
    return tokens.some((t) => /^[a-z]{5,}$/.test(t)
      && !/[aeiou]/.test(t));
  });
}
/** How the "take it closer" warning may appear. It must
    NEVER hide items that were read (that was the regression:
    usable lists vanished behind the warning): with items (or
    a total) it is only a check-carefully note under them;
    it stands alone only when zero items were found. No
    warning for a good photo or a confident reading. */
export type CloserPhotoWarning = "none" | "note" | "alone";
export function closerPhotoWarning(opts: {
  poor: boolean; confident?: boolean;
  disagreed?: boolean; garbled?: boolean; failed?: boolean;
  itemCount: number; hasTotal?: boolean;
}): CloserPhotoWarning {
  if (!opts.poor || opts.confident) return "none";
  if (!opts.disagreed && !opts.garbled && !opts.failed) return "none";
  return opts.itemCount > 0 || opts.hasTotal ? "note" : "alone";
}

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
  /* Map over the EXISTING rows only — a verification-only item
     (partial crop name, total line) is never added — then
     dedupe, so the crop pass can fix a price but can never
     create a duplicate row. Rows from the first reading are
     never deduped against each other — a real receipt may
     legitimately list the same item twice. Fuzzy matching
     lets a garbled crop name ("পেঁয়াজাল") still fix its
     clean row. */
  return dedupeGarbledDuplicates(items.map((it) => {
    const hit = verified.find((v) => fuzzySameName(it.product, v.product));
    return hit && hit.price !== it.price ? { ...it, price: hit.price } : it;
  }));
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
      once both images have had their chance — show the
      not-a-list message, NEVER OCR-rescue it, so a
      certificate can never become items (and no 60s OCR wait).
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
    // Squashed garble ("পেঁয়াজাল") matches its clean row too.
    if (fuzzySameName(a, b)) return true;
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
  /* Grey paper (raw camera photo: paper mode ~145, ink ~60)
     breaks plain Otsu: it splits the PAPER itself, cut ~150,
     so half the page counts as ink, the writing band becomes
     the whole page and the scan crop never crops — the model
     again sees tiny grey writing (the 2026-12-31 regression,
     simulated on the user's photo). Ink must be clearly
     darker than the paper mode. White scans are unchanged
     (mode 255, Otsu cut wins). */
  let mode = 0;
  for (let v = 1; v < 256; v++) if ((hist[v] ?? 0) > (hist[mode] ?? 0)) mode = v;
  return Math.max(60, Math.min(175, cut, mode - 35));
}

/** Writing band from ink-row groups (2026-12-31 full check):
    span ALL usable groups, not just the densest one — a long
    printed receipt, or a handwritten list whose lines sit far
    apart, used to crop to the densest group only and silently
    lose the other lines (the first vision call found items,
    so the other image was never tried). Only a leading group
    near the top, clearly separated from what follows (the
    printed Day/Date header on the user's note paper, a shop
    header), is dropped; everything below it stays. */
export function writingBand(
  groups: { top: number; bottom: number; ink: number }[], h: number,
): { top: number; bottom: number } | null {
  const usable = groups.filter((g) => g.bottom - g.top > h * 0.02);
  if (!usable.length) return null;
  const totalInk = usable.reduce((a, g) => a + g.ink, 0);
  /* A separated edge group carrying almost no ink is a header
     or a scribble above/below the list (the CamScanner notes
     have both) — including it only shrinks the writing in
     the crop. A real list line carries a real share of ink. */
  const stray = (g: { ink: number }) => g.ink < totalInk * 0.03;
  let start = 0, end = usable.length - 1;
  while (start < end
      && ((usable[start].top < h * 0.15
          && usable[start + 1].top - usable[start].bottom > h * 0.08)
        || (stray(usable[start])
          && usable[start + 1].top - usable[start].bottom > h * 0.05)))
    start++;
  while (end > start
      && usable[end].top - usable[end - 1].bottom > h * 0.05
      && stray(usable[end]))
    end--;
  return { top: usable[start].top, bottom: usable[end].bottom };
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
  const mx = bw * 0.12 + 28, my = bh * 0.18 + 28; // generous: never clip a line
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
    CamScanner-like scan crop). The ORIGINAL is primary for
    item names (it sees the whole page and read details well;
    the crop can clip or squash names) — the scan name only
    replaces a clearly garbled original name. The scan crop
    is the clearer look at the digits, so its price wins for
    a matching item; an item only one reading found is kept
    (a line at the page edge can be cropped out, a faint line
    can be missed in the full photo). Order follows the
    original reading first. */
export function mergeVisionItems(
  original: VisionItem[], scan: VisionItem[],
): VisionItem[] {
  /* Only duplicates CREATED BY MERGING the two readings
     collapse — never rows within one reading: a real receipt
     may legitimately list the same item twice, so two
     identical lines from a single reading both stay.
     Matching is count-aware (each scan line is consumed by
     at most one original line): a garbled squash in one
     reading ("পেঁয়াজাল") is the same row as the clean name
     in the other, so it takes the scan price and the cleaner
     name instead of surviving as a second row; a second
     identical scan line the original missed is still kept. */
  const used = new Set<number>();
  const out: VisionItem[] = original.map((it) => {
    const i = scan.findIndex((s, si) => !used.has(si)
      && fuzzySameName(it.product, s.product));
    if (i < 0) return it;
    used.add(i);
    const hit = scan[i];
    /* Original name wins unless it is clearly the garbled
       squash of the scan name (clean-score gap >= 4, the
       same bar as dedupeGarbledDuplicates). */
    const product = cleanNameScore(hit.product)
      - cleanNameScore(it.product) >= 4 ? hit.product : it.product;
    return { product, price: hit.price };
  });
  scan.forEach((s, si) => { if (!used.has(si)) out.push(s); });
  return dedupeGarbledDuplicates(out);
}

/** Do the original and scan readings agree on prices? Both
    must have found items and every matched pair must carry
    the same price. Agreement is strong evidence on its own,
    so the caller can skip the zoomed price-crop verify call
    (which could itself misread and overwrite a good price)
    when OCR found nothing to cross-check. */
export function visionReadingsAgree(
  original: VisionItem[], scan: VisionItem[],
): boolean {
  if (!original.length || !scan.length) return false;
  let matched = 0;
  for (const it of original) {
    const hit = scan.find((s) => fuzzySameName(it.product, s.product));
    if (!hit) continue;
    if (hit.price !== it.price) return false;
    matched++;
  }
  return matched > 0;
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

/** Retry vision on the full original when the colour-crop
    reading is thin or garbled (2026-12-31: a 4-item note came
    back with only some items, names garbled — the binarised
    scan crop was hurting the model, and a tight crop can clip
    lines). Primary is now a COLOR crop (no levels/binarise);
    this decides the one allowed retry, so a photo costs at
    most 2 vision calls. No retry on quota/auth/network —
    the same failure would just repeat. */
export function visionRetryNeeded(data: VisionData): boolean {
  if (!data) return false;
  if (!data.ok) return data.code === "failed";
  const items = Array.isArray(data.items) ? data.items : [];
  return items.length < 2 || receiptItemsGarbled(items);
}
