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

export const GROQ_CHAT_URL =
  "https://api.groq.com/openai/v1/chat/completions";
/* Current Groq vision model (docs checked 2026-12-31): Llama 4
   Scout/Maverick were shut down in 2026; qwen/qwen3.8-27b is the
   multimodal model on the free tier. GROQ_VISION_MODEL env can
   override it without a code change when Groq rotates models. */
export const GROQ_VISION_MODEL = "qwen/qwen3.8-27b";

/* The client shrinks photos to <=1400px first, so a real receipt
   is well under 1 MB; 2.5 MB leaves headroom and keeps the base64
   request under Groq's limit. */
export const MAX_IMAGE_BYTES = 2.5 * 1024 * 1024;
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
  "English, Bangla or English digits). Handwritten notes use",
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
  "for English names) and its final line price in whole taka as a",
  "plain number (convert Bangla digits to English digits). Skip",
  "shop name, address, phone, date, subtotal, VAT, discount, cash,",
  "change and total lines — only real items with their prices.",
  "Reply with ONLY this JSON, no other text:",
  '{"isList": true, "items": [{"name": "ডিম", "price": 50}]}',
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
    max_completion_tokens: 2048,
    response_format: { type: "json_object" },
  };
}

export type VisionParse = { isList: boolean; items: ReceiptItem[] };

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
  if (!data.isList) return { isList: false, items: [] };
  if (!Array.isArray(data.items)) return null;
  const items: ReceiptItem[] = [];
  for (const raw of data.items.slice(0, 30)) {
    const name = String(raw?.name ?? raw?.product ?? "")
      .replace(/\s+/g, " ").trim().slice(0, 60);
    const price = cleanPrice(raw?.price);
    if (!name || price == null) continue;
    // Strict gate, same as OCR: rebuild a line and parse it back.
    const gated = parseReceiptText(`${name} = ${price}#`);
    const item = gated.items.find((it) => it.price === price);
    if (item) items.push(item);
  }
  return { isList: true, items };
}

export type VisionResult =
  | { ok: true; isList: boolean; items: ReceiptItem[] }
  | { ok: false; code: "not_configured" | "rate_limited" | "failed" };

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
  if (res.status === 429) return { ok: false, code: "rate_limited" };
  if (!res.ok) return { ok: false, code: "failed" };
  const data = await res.json().catch(() => null) as
    { choices?: { message?: { content?: unknown } }[] } | null;
  const parsed = parseVisionContent(data?.choices?.[0]?.message?.content);
  if (!parsed) return { ok: false, code: "failed" };
  return { ok: true, isList: parsed.isList, items: parsed.items };
}
