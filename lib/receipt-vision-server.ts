/* Server-only receipt reading with Groq Vision (2026-12-31):
   on-device OCR kept misreading the user's handwritten Bangla
   note (পেঁয়াজ, আলু = ১০০# / ডিম - ৫০# read as ১০১, second line
   lost), so when online the shrunk photo goes to /api/receipt-vision
   and a vision model extracts the item+price list. The photo is
   never stored; only the list comes back, into the same editable
   preview (never auto-submits). On any failure (no key, limit,
   offline) the client falls back to the on-device OCR passes.
   The GROQ_API_KEY lives only on the server — never in the client
   bundle, never in the repository. Pure helpers here so
   scripts/test-core.mjs can unit-test them with mocked responses. */
import { parseReceiptText, type ReceiptItem } from "./receipt-parse.ts";
import { VISION_MAX_BYTES } from "./receipt-photo.ts";

export const GROQ_CHAT_URL =
  "https://api.groq.com/openai/v1/chat/completions";
/* Current Groq vision model (docs checked 2026-12-31): Llama 4
   Scout/Maverick were shut down in 2026; qwen/qwen3.8-27b is the
   multimodal model on the free tier. GROQ_VISION_MODEL env can
   override it without a code change when Groq rotates models. */
export const GROQ_VISION_MODEL = "qwen/qwen3.8-27b";
/* Gemini is the PRIMARY receipt reader (2026-12-31, Shouvik
   added GEMINI_API_KEY): the flash-latest alias always points
   at Google's current free-tier Flash model, so model rotation
   needs no code change. GEMINI_VISION_MODEL env can pin a
   specific model. Groq above is fallback only. */
export const GEMINI_VISION_MODEL = "gemini-flash-latest";
export const geminiVisionUrl = (model = GEMINI_VISION_MODEL) =>
  "https://generativelanguage.googleapis.com/v1beta/models/" +
  `${encodeURIComponent(model)}:generateContent`;

/* The client sends upright <=1600px q0.85 JPEGs (~500 KB:
   original + CamScanner-like scan crop in parallel), re-encoded
   under this cap; 2.5 MB keeps base64 under Groq's limit.
   Single source of truth in lib/receipt-photo.ts. */
export const MAX_IMAGE_BYTES = VISION_MAX_BYTES;
export const MIN_IMAGE_BYTES = 1024;

const IMAGE_TYPES: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png",
  "image/webp": "webp", "image/gif": "gif",
};
const IMAGE_EXTS = new Set(["jpg", "jpeg", "png", "webp", "gif"]);

export function imageFileProblem(
  file: { size: number; type?: string; name?: string } | null | undefined,
): "missing" | "too_small" | "too_big" | "bad_type" | null {
  if (!file || typeof file.size !== "number") return "missing";
  if (file.size < MIN_IMAGE_BYTES) return "too_small";
  if (file.size > MAX_IMAGE_BYTES) return "too_big";
  const type = String(file.type ?? "").toLowerCase().split(";")[0].trim();
  const ext = String(file.name ?? "").toLowerCase().split(".").pop() ?? "";
  // Some galleries hand back an empty type; the extension decides.
  if (type && !IMAGE_TYPES[type]
      && type !== "application/octet-stream") return "bad_type";
  if (!type && !IMAGE_EXTS.has(ext)) return "bad_type";
  return null;
}

/** Mime to declare in the data URL; defaults to jpeg (the client
    re-encodes big photos to JPEG, small originals keep their type). */
export function imageMime(type?: string, name?: string): string {
  const t = String(type ?? "").toLowerCase().split(";")[0].trim();
  if (IMAGE_TYPES[t]) return t;
  const ext = String(name ?? "").toLowerCase().split(".").pop() ?? "";
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  if (ext === "gif") return "image/gif";
  return "image/jpeg";
}

/* Strict extraction prompt. The gate matters as much as the
   reading: a certificate / notice / book page must come back
   isList:false with no items, never invented shopping items. */
export const RECEIPT_VISION_PROMPT = [
  "You read a photo for a flat expense app in Bangladesh.",
  "Decide if the photo is a shopping receipt or a shopping list",
  "with item names AND prices (printed or handwritten, Bangla or",
  "English, Bangla or English digits). The photo may be a raw",
  "camera photo — slightly rotated, shadowed or low contrast —",
  "or a clean scan; read it either way when item names and",
  "prices are written there. Handwritten notes use",
  "separators like = or - and # or /- or tk after the price;",
  "that mark is NOT part of the price (১০০# means price 100,",
  "৫০# means 50). A comma can join items sharing one price",
  "(পেঁয়াজ, আলু = ১০০# is ONE item \"পেঁয়াজ, আলু\" price 100).",
  "If it is NOT a shopping receipt/list with prices — for example",
  "a certificate, ID card, notice, book page, screenshot, person",
  "or scenery — answer isList false and items empty. Never invent",
  "items or prices that are not written in the photo.",
  "If it is a receipt/list, extract every item line: name exactly",
  "as written (keep Bangla script for Bangla names, keep English",
  "for English names) and its final line price. Skip",
  "shop name, address, phone, date, subtotal, VAT, discount, cash,",
  "change and total lines — only real items with their prices.",
  /* Bangla handwriting name care (2026-12-31: ডাল was read as
     জাল and ভাত as ডাল while prices were right). */
  "For item names, use grocery context. Grocery",
  "context disambiguates similar handwritten letters: prefer",
  "the real food/grocery word the strokes most plausibly form.",
  "Common flat grocery names include চাল, ডাল, ভাত, আটা, ময়দা,",
  "তেল, ডিম, আলু, পেঁয়াজ, রসুন, আদা, মরিচ, হলুদ, লবণ, চিনি,",
  "দুধ, মাছ, মুরগি, গরুর মাংস, সবজি, বেগুন, টমেটো, শসা,",
  "লেবু, কলা, আপেল, চা, কফি, বিস্কুট, সাবান, শ্যাম্পু, ডিটারজেন্ট,",
  "গ্যাস, পানি, বিদ্যুৎ, ইন্টারনেট. This list is only a spelling",
  "aid, NOT items to copy: never output a listed name unless",
  "that word is actually written on that line, and keep a",
  "clearly written different item name exactly as written.",
  "Look closely at similar Bangla letters before naming an",
  "item: ড vs জ (ডাল is lentils, জাল is a net — on a grocery",
  "list ডাল is far more likely), ভ vs ড (ভাত is rice/food,",
  "ডাল is lentils — check the first letter's shape), ব vs র,",
  "প vs য, ক vs ধ, ম vs স, চ vs ট, ল vs ন, শ vs স, and the",
  "vowel signs ি/ী, ু/ূ, ে/ৈ, ো/ৌ. Re-read each item name",
  "letter by letter against the photo and choose the real",
  "grocery word that best matches the strokes; a nonsense or",
  "non-food word on a shopping list usually means a similar",
  "letter was misread, so check that line again.",
  /* Bangla digit care (2026-12-31: ১০০ was read as 200 while
     ৫০ was right). The model must echo each price exactly as
     written in priceText and convert digit by digit; the server
     re-derives the number from priceText and trusts that over
     the converted price when they disagree. */
  "Bangla digits are ০=0 ১=1 ২=2 ৩=3 ৪=4 ৫=5 ৬=6 ৭=7 ৮=8 ৯=9.",
  "Be careful: ১ (one) is a single simple stroke, ২ (two) has a",
  "curved top — do not confuse ১০০ (100) with ২০০ (200). For",
  "every price, first copy it exactly as written into priceText",
  "(for example \"১০০\"), then convert it digit by digit into",
  "price as a plain whole-taka number. Before answering,",
  "double-check every single digit of every price against the",
  "photo, especially the first digit. Handwritten ১ is usually",
  "one short, mostly straight vertical stroke with little or",
  "no curve at the top; handwritten ২ starts with a clear",
  "rounded hook/curve at the top before going down. If the",
  "first mark has no rounded hook, read it as ১, not ২ — so",
  "১০০ must stay 100 and never become 200. Compare the first",
  "digit's shape with any other ১ and ২ written in the same",
  "photo before deciding, and make priceText match that shape",
  "exactly (write \"১০০\" in priceText when the stroke is ১).",
  /* Digit-count care (2026-12-31: ভাত - ১৫/- read as 258 —
     the /- taka mark was counted as an extra digit). */
  "Count the digits of every price before answering: count",
  "only digit shapes, one by one, and make priceText have",
  "exactly that many digits — never add a digit and never",
  "drop one. The marks /- , # , = , - and tk after or before",
  "a price are taka/separator marks, NOT digits: the slash",
  "and dash strokes of /- must never become a digit like 8",
  "or 1. So ১৫/- is exactly TWO digits, priceText \"১৫\",",
  "price 15 — never three digits like 258. Compare each",
  "price's width with the other prices in the same photo:",
  "a two-digit price (১৫, ৫০, ২০) is clearly narrower than",
  "a three-digit price (৫০০, ২০০, ১০০) written by the same",
  "hand. Flat grocery prices are usually round, common",
  "amounts (১০, ১৫, ২০, ২৫, ৩০, ৪০, ৫০, ৬০, ৮০, ১০০, ১২০,",
  "১৫০, ১৮০, ২০০, ২৫০, ৩০০, ৪০০, ৫০০): if your reading",
  "gives an odd amount like 258, stop and re-count the",
  "digit shapes on that line — but never change a clearly",
  "written price just to make it round.",
  "Reply with ONLY this JSON, no other text:",
  '{"isList": true, "items": [{"name": "চাল", "priceText": "৫৫০", "price": 550}, {"name": "তেল", "priceText": "১৮০", "price": 180}]}',
].join(" ");

export function buildGroqVisionBody(dataUrl: string, model = GROQ_VISION_MODEL) {
  return {
    model,
    messages: [{
      role: "user",
      content: [
        { type: "text", text: RECEIPT_VISION_PROMPT },
        { type: "image_url", image_url: { url: dataUrl } },
      ],
    }],
    temperature: 0,
    /* Thinking mode for the one current Groq vision model:
       default (no reasoning) kept misreading Bangla ১ as ২.
       Only sent for qwen3.8 — other models reject the value. */
    ...(model.includes("qwen3.8")
      ? { reasoning_effort: "low", reasoning_format: "hidden" }
      : {}),
    max_completion_tokens: 2048,
    response_format: { type: "json_object" },
  };
}

export type VisionParse = {
  isList: boolean;
  items: ReceiptItem[];
  /* True when every kept item carried a usable priceText (the
     price exactly as written), so its digits were cross-checked
     server-side. The parallel scan-crop reading + OCR cross-
     check verify the digits client-side either way. */
  priceChecked: boolean;
};

const toEnglishDigits = (v: string): string =>
  v.replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d)));

function cleanPrice(raw: unknown): number | null {
  const n = typeof raw === "number" ? raw
    : typeof raw === "string"
      ? Number(toEnglishDigits(raw).replace(/[^0-9.]/g, ""))
      : NaN;
  if (!Number.isFinite(n)) return null;
  const price = Math.round(n);
  return price >= 5 && price <= 100000 ? price : null;
}

/** Price re-derived from priceText (exactly as written, e.g.
    "১০০", "৫০#", "50tk"). Only a bare number with an optional
    currency mark counts — anything with other words (a quantity
    like "5kg 550") is ignored so digits never merge. */
function priceFromText(raw: unknown): number | null {
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  const s = String(raw).trim();
  if (!/^[৳\s]*[০-৯0-9][০-৯0-9.,]*\s*(#|\/-|tk|টাকা)?$/i.test(s)) return null;
  return cleanPrice(s.replace(/,/g, ""));
}

/** Parse + validate the model's reply. Returns null when the
    reply is not usable JSON (client then falls back to OCR).
    isList:false is authoritative: items are forced empty.
    Every item is re-checked through the same strict gate as OCR
    text (parseReceiptText), so certificate wording, sentences
    and year-like prices can never slip in through the AI. */
export function parseVisionContent(content: unknown): VisionParse | null {
  if (typeof content !== "string" || !content.trim()) return null;
  let text = content.trim()
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "")
    .trim();
  const start = text.indexOf("{"), end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  text = text.slice(start, end + 1);
  let data: any;
  try { data = JSON.parse(text); } catch { return null; }
  if (!data || typeof data !== "object" || typeof data.isList !== "boolean")
    return null;
  if (!data.isList) return { isList: false, items: [], priceChecked: true };
  if (!Array.isArray(data.items)) return null;
  const items: ReceiptItem[] = [];
  let priceChecked = true;
  for (const raw of data.items.slice(0, 30)) {
    const name = String(raw?.name ?? raw?.product ?? "")
      .replace(/\s+/g, " ").trim().slice(0, 60);
    /* Digit cross-check: when the model echoed the price as
       written, the number re-derived from those digits wins
       over its own conversion (১০০ converted to 200 was the
       reported misread; priceText "১০০" fixes it to 100). */
    const fromText = priceFromText(raw?.priceText);
    const price = fromText ?? cleanPrice(raw?.price);
    if (!name || price == null) continue;
    // Strict gate, same as OCR: rebuild a line and parse it back.
    const gated = parseReceiptText(`${name} = ${price}#`);
    const item = gated.items.find((it) => it.price === price);
    if (item) {
      items.push(item);
      if (fromText == null) priceChecked = false;
    }
  }
  return { isList: true, items, priceChecked };
}

export type VisionErrorCode =
  | "not_configured" | "rate_limited" | "auth" | "model" | "failed";
export type VisionResult =
  | { ok: true; isList: boolean; items: ReceiptItem[]; priceChecked: boolean }
  | { ok: false; code: VisionErrorCode };

/** Distinct Groq failure codes so the UI can say the real
    cause instead of a generic "could not read": 429 = quota /
    rate limit (wait), 401/403 = key problem, 400/404 with a
    model error = the configured model is gone/renamed.
    Everything else stays "failed". Pure, unit-tested. */
export function groqVisionErrorCode(
  status: number, bodyText = "",
): VisionErrorCode {
  if (status === 429) return "rate_limited";
  if (status === 401 || status === 403) return "auth";
  if ((status === 400 || status === 404)
      && /model/i.test(bodyText)) return "model";
  return "failed";
}

/** Call Groq Vision. fetch is injectable for tests. The key is
    passed in by the route from process.env and is only ever sent
    to Groq in the Authorization header. The image goes as a
    base64 data URL and is never stored anywhere. */
export async function readReceiptWithGroq(opts: {
  apiKey?: string;
  image: Blob;
  mime: string;
  model?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}): Promise<VisionResult> {
  const apiKey = opts.apiKey?.trim();
  if (!apiKey) return { ok: false, code: "not_configured" };
  const buf = Buffer.from(await opts.image.arrayBuffer());
  const dataUrl = `data:${opts.mime};base64,${buf.toString("base64")}`;
  const doFetch = opts.fetchFn ?? fetch;
  let res: Response;
  try {
    res = await doFetch(GROQ_CHAT_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(buildGroqVisionBody(
        dataUrl, opts.model?.trim() || GROQ_VISION_MODEL)),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 45_000),
    });
  } catch {
    return { ok: false, code: "failed" };
  }
  if (!res.ok) {
    // Body is only scanned for the word "model" — never logged
    // or returned (it can echo request details).
    const bodyText = await res.text().catch(() => "");
    return { ok: false, code: groqVisionErrorCode(res.status, bodyText) };
  }
  const data = await res.json().catch(() => null) as
    { choices?: { message?: { content?: unknown } }[] } | null;
  const parsed = parseVisionContent(data?.choices?.[0]?.message?.content);
  if (!parsed) return { ok: false, code: "failed" };
  return { ok: true, isList: parsed.isList, items: parsed.items,
    priceChecked: parsed.priceChecked };
}

/* ---- Gemini primary, Groq fallback (2026-12-31) ---- */

export function buildGeminiVisionBody(base64: string, mime: string) {
  return {
    contents: [{
      role: "user",
      parts: [
        { text: RECEIPT_VISION_PROMPT },
        { inlineData: { mimeType: mime, data: base64 } },
      ],
    }],
    generationConfig: {
      temperature: 0,
      maxOutputTokens: 2048,
      responseMimeType: "application/json",
    },
  };
}

/** Same distinct codes as Groq. Gemini reports a bad key as
    400 API_KEY_INVALID, so the body is scanned for that phrase
    (never logged/returned). */
export function geminiVisionErrorCode(
  status: number, bodyText = "",
): VisionErrorCode {
  if (status === 429) return "rate_limited";
  if (status === 401 || status === 403) return "auth";
  if (status === 400 && /api[ _-]?key/i.test(bodyText)) return "auth";
  if ((status === 400 || status === 404)
      && /model/i.test(bodyText)) return "model";
  return "failed";
}

/** Call Gemini Vision. Same prompt, same strict gate
    (parseVisionContent) as Groq. Key only in x-goog-api-key
    header, trimmed (a trailing newline in env breaks headers). */
export async function readReceiptWithGemini(opts: {
  apiKey?: string;
  image: Blob;
  mime: string;
  model?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}): Promise<VisionResult> {
  const apiKey = opts.apiKey?.trim();
  if (!apiKey) return { ok: false, code: "not_configured" };
  const buf = Buffer.from(await opts.image.arrayBuffer());
  const doFetch = opts.fetchFn ?? fetch;
  let res: Response;
  try {
    res = await doFetch(
      geminiVisionUrl(opts.model?.trim() || GEMINI_VISION_MODEL), {
        method: "POST",
        headers: {
          "x-goog-api-key": apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(
          buildGeminiVisionBody(buf.toString("base64"), opts.mime)),
        signal: AbortSignal.timeout(opts.timeoutMs ?? 45_000),
      });
  } catch {
    return { ok: false, code: "failed" };
  }
  if (!res.ok) {
    const bodyText = await res.text().catch(() => "");
    return { ok: false, code: geminiVisionErrorCode(res.status, bodyText) };
  }
  const data = await res.json().catch(() => null) as
    { candidates?: { content?: { parts?: { text?: unknown }[] } }[] } | null;
  const text = (data?.candidates?.[0]?.content?.parts ?? [])
    .map((p) => (typeof p?.text === "string" ? p.text : ""))
    .join("");
  const parsed = parseVisionContent(text);
  if (!parsed) return { ok: false, code: "failed" };
  return { ok: true, isList: parsed.isList, items: parsed.items,
    priceChecked: parsed.priceChecked };
}

/** Gemini first; Groq only when Gemini cannot read (no key,
    rate limit, auth/model, network, unusable reply, or a list
    with zero items). A Gemini isList:false (certificate) is
    authoritative — no Groq call, so quota is not wasted and a
    non-list can never become items. If both fail, Groq's code
    wins unless Groq has no key, then Gemini's code is shown. */
export async function readReceiptVision(opts: {
  geminiKey?: string;
  groqKey?: string;
  geminiModel?: string;
  groqModel?: string;
  image: Blob;
  mime: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}): Promise<VisionResult> {
  const gemini = await readReceiptWithGemini({
    apiKey: opts.geminiKey, image: opts.image, mime: opts.mime,
    model: opts.geminiModel, fetchFn: opts.fetchFn,
    timeoutMs: opts.timeoutMs,
  });
  if (gemini.ok && (!gemini.isList || gemini.items.length > 0))
    return gemini;
  const groq = await readReceiptWithGroq({
    apiKey: opts.groqKey, image: opts.image, mime: opts.mime,
    model: opts.groqModel, fetchFn: opts.fetchFn,
    timeoutMs: opts.timeoutMs,
  });
  if (groq.ok) return groq;
  if (groq.code !== "not_configured") return groq;
  // No Groq key: keep Gemini's answer/code (incl. empty list).
  return gemini.ok ? gemini : gemini.code === "not_configured"
    ? groq : gemini;
}
