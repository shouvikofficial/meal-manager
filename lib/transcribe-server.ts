/* Server-only voice transcription for phones without
   SpeechRecognition (iPhone Safari / installed PWA): the browser
   records a short clip and sends it to /api/transcribe, which calls
   Groq Whisper with the GROQ_API_KEY environment variable. The key
   lives only on the server — never in the client bundle, never in
   the repository. Without the key the route answers
   "not_configured" and the app shows an easy message instead.
   Pure helpers here so scripts/test-core.mjs can unit-test them. */

export const GROQ_TRANSCRIBE_URL =
  "https://api.groq.com/openai/v1/audio/transcriptions";
export const GROQ_WHISPER_MODEL = "whisper-large-v3-turbo";

/* A 15-second phone clip is well under 1 MB; 3 MB leaves headroom
   for high-bitrate recorders while refusing anything silly. */
export const MAX_AUDIO_BYTES = 3 * 1024 * 1024;
export const MIN_AUDIO_BYTES = 512;

export type TranscribeLang = "bn" | "en";

/** Only the two speech languages the BN/EN toggle offers. */
export function cleanTranscribeLang(raw: unknown): TranscribeLang {
  return raw === "en" ? "en" : "bn";
}

/* Audio types Groq accepts, keyed by file extension. iPhone
   MediaRecorder produces audio/mp4; Chrome/Android audio/webm. */
const AUDIO_EXTS = new Set([
  "mp4", "m4a", "webm", "ogg", "wav", "mp3", "mpeg", "mpga", "flac",
]);

export function audioFileProblem(
  file: { size: number; type?: string; name?: string } | null | undefined,
): "missing" | "too_small" | "too_big" | "bad_type" | null {
  if (!file || typeof file.size !== "number") return "missing";
  if (file.size < MIN_AUDIO_BYTES) return "too_small";
  if (file.size > MAX_AUDIO_BYTES) return "too_big";
  const type = String(file.type ?? "").toLowerCase().split(";")[0].trim();
  const ext = String(file.name ?? "").toLowerCase().split(".").pop() ?? "";
  // Some recorders hand back an empty type; the extension decides.
  if (type && !type.startsWith("audio/")
      && type !== "application/octet-stream") return "bad_type";
  if (!AUDIO_EXTS.has(ext)) return "bad_type";
  return null;
}

/** Short example prompt: helps Whisper hear grocery names and
    prices in the chosen language instead of guessing. */
export function transcribePrompt(lang: TranscribeLang): string {
  return lang === "bn"
    ? "কেনাকাটার তালিকা: চাল ৫০০ টাকা, তেল ২০০ টাকা, ডিম ১৫০ টাকা, পেঁয়াজ ১০০ টাকা।"
    : "Shopping list: rice 500 taka, oil 200 taka, eggs 150 taka, onion 100 taka.";
}

export function buildGroqForm(
  file: Blob, filename: string, lang: TranscribeLang,
): FormData {
  const form = new FormData();
  form.append("file", file, filename);
  form.append("model", GROQ_WHISPER_MODEL);
  form.append("language", lang);
  form.append("response_format", "json");
  form.append("temperature", "0");
  form.append("prompt", transcribePrompt(lang));
  return form;
}

export type TranscribeResult =
  | { ok: true; text: string }
  | { ok: false; code: "not_configured" | "rate_limited" | "failed" };

/** Call Groq Whisper. fetch is injectable for tests. The key is
    passed in by the route from process.env and is only ever sent
    to Groq in the Authorization header. */
export async function transcribeWithGroq(opts: {
  apiKey: string | undefined;
  file: Blob;
  filename: string;
  lang: TranscribeLang;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}): Promise<TranscribeResult> {
  const apiKey = opts.apiKey?.trim();
  if (!apiKey) return { ok: false, code: "not_configured" };
  const doFetch = opts.fetchFn ?? fetch;
  let res: Response;
  try {
    res = await doFetch(GROQ_TRANSCRIBE_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: buildGroqForm(opts.file, opts.filename, opts.lang),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 30_000),
    });
  } catch {
    return { ok: false, code: "failed" };
  }
  if (res.status === 429) return { ok: false, code: "rate_limited" };
  if (!res.ok) return { ok: false, code: "failed" };
  const data = await res.json().catch(() => null) as
    { text?: unknown } | null;
  const text = typeof data?.text === "string"
    ? data.text.trim().slice(0, 1000) : "";
  return { ok: true, text };
}

/* Rate sanity: one signed-in member cannot hammer the (paid/free
   quota) transcription service. In-memory per server instance —
   best-effort on serverless, which is fine for a flat app: the
   real guards are the session check and the size limit. */
export class TranscribeRateLimiter {
  private hits = new Map<string, number[]>();
  private maxPerWindow: number;
  private windowMs: number;
  private minGapMs: number;
  constructor(maxPerWindow = 20, windowMs = 10 * 60 * 1000, minGapMs = 1500) {
    this.maxPerWindow = maxPerWindow;
    this.windowMs = windowMs;
    this.minGapMs = minGapMs;
  }
  /** Record an attempt; false means "too many, wait a little". */
  allow(key: string, now = Date.now()): boolean {
    const recent = (this.hits.get(key) ?? [])
      .filter((ts) => now - ts < this.windowMs);
    const last = recent[recent.length - 1];
    if (recent.length >= this.maxPerWindow
        || (last != null && now - last < this.minGapMs)) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(key, recent);
    if (this.hits.size > 500) { // keep the map from growing forever
      for (const [k, v] of this.hits)
        if (!v.some((ts) => now - ts < this.windowMs)) this.hits.delete(k);
    }
    return true;
  }
}
