import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { loadState } from "@/lib/store";
import { memberForToken } from "@/lib/core";
import {
  MAX_AUDIO_BYTES, TranscribeRateLimiter, audioFileProblem,
  cleanTranscribeLang, transcribeWithGroq,
} from "@/lib/transcribe-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 30;

/* iPhone voice fallback: Safari has no SpeechRecognition, so the
   Add page records a short clip (max 15 seconds) and posts it here.
   Signed-in flat members only; the clip goes to Groq Whisper with
   the server-only GROQ_API_KEY and only the text comes back. The
   recording is never stored. Without the key, a clear
   "not_configured" answer lets the app explain in easy words. */

const limiter = new TranscribeRateLimiter();

function answer(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status, headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(req: Request) {
  const token = (await cookies()).get("mm_session")?.value ?? null;
  const state = await loadState();
  const me = memberForToken(state, token);
  if (!me)
    return answer({ ok: false, code: "signed_out",
      message: "Please log in first." }, 401);

  // Refuse oversized bodies before reading them into memory.
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_AUDIO_BYTES + 64 * 1024)
    return answer({ ok: false, code: "too_big",
      message: "That recording is too long. Please say it in a few seconds." }, 413);

  const form = await req.formData().catch(() => null);
  const file = form?.get("audio");
  const problem = audioFileProblem(
    file instanceof Blob
      ? { size: file.size, type: file.type,
          name: (file as File).name ?? "" }
      : null);
  if (problem === "too_big")
    return answer({ ok: false, code: "too_big",
      message: "That recording is too long. Please say it in a few seconds." }, 413);
  if (problem)
    return answer({ ok: false, code: "bad_audio",
      message: "Could not hear clearly. Please try again or write it." }, 400);

  if (!limiter.allow(me.id))
    return answer({ ok: false, code: "rate_limited",
      message: "Too many voice tries. Please wait a little, or write it." }, 429);

  const lang = cleanTranscribeLang(form?.get("lang"));
  const name = (file as File).name || "voice.m4a";
  const result = await transcribeWithGroq({
    apiKey: process.env.GROQ_API_KEY,
    file: file as Blob,
    filename: name,
    lang,
  });
  if (!result.ok) {
    if (result.code === "not_configured")
      return answer({ ok: false, code: "not_configured",
        message: "Voice is not set up on this phone yet. Please write it." }, 503);
    if (result.code === "rate_limited")
      return answer({ ok: false, code: "rate_limited",
        message: "Too many voice tries. Please wait a little, or write it." }, 429);
    return answer({ ok: false, code: "failed",
      message: "Voice could not be written down. Please try again or write it." }, 502);
  }
  return answer({ ok: true, text: result.text });
}
