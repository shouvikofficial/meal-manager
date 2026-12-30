import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { loadState } from "@/lib/store";
import { memberForToken } from "@/lib/core";
import { TranscribeRateLimiter } from "@/lib/transcribe-server";
import {
  MAX_IMAGE_BYTES, imageFileProblem, imageMime, readReceiptWithGroq,
} from "@/lib/receipt-vision-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/* Receipt photo reading with Groq Vision (primary reader when
   online; the Add page falls back to on-device OCR on any
   failure). Signed-in flat members only; the client sends the
   already-shrunk photo, it goes to Groq with the server-only
   GROQ_API_KEY, and only the item list comes back. The photo is
   never stored. isList:false (certificate, notice, ...) is a
   successful answer with no items — the client shows the
   not-a-list message instead of falling back. */

/* 30 per 10 min: one photo legitimately uses two calls
   (original + CamScanner-like scan crop, always both, sent
   in parallel with a client stagger past the 500ms minimum
   gap) and sometimes a third price-crop verify — so about
   ten photos per 10 minutes per member. */
const limiter = new TranscribeRateLimiter(20, 10 * 60 * 1000, 500);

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
  if (declared > MAX_IMAGE_BYTES + 64 * 1024)
    return answer({ ok: false, code: "too_big",
      message: "This photo is too big. Please choose a smaller photo." }, 413);

  const form = await req.formData().catch(() => null);
  const file = form?.get("image");
  const problem = imageFileProblem(
    file instanceof Blob
      ? { size: file.size, type: file.type,
          name: (file as File).name ?? "" }
      : null);
  if (problem === "too_big")
    return answer({ ok: false, code: "too_big",
      message: "This photo is too big. Please choose a smaller photo." }, 413);
  if (problem)
    return answer({ ok: false, code: "bad_image",
      message: "Please choose a photo of the receipt." }, 400);

  if (!limiter.allow(me.id))
    return answer({ ok: false, code: "rate_limited",
      message: "Too many receipt tries. Please wait a little, or write it." }, 429);

  const result = await readReceiptWithGroq({
    apiKey: process.env.GROQ_API_KEY,
    image: file as Blob,
    mime: imageMime((file as Blob).type, (file as File).name ?? ""),
    model: process.env.GROQ_VISION_MODEL,
  });
  if (!result.ok) {
    if (result.code === "not_configured")
      return answer({ ok: false, code: "not_configured",
        message: "Receipt reading is not set up yet." }, 503);
    if (result.code === "rate_limited")
      return answer({ ok: false, code: "rate_limited",
        message: "Too many receipt tries. Please wait a little, or write it." }, 429);
    if (result.code === "auth" || result.code === "model")
      return answer({ ok: false, code: result.code,
        message: "Receipt reading is not working right now. Please write it, or try again later." }, 502);
    return answer({ ok: false, code: "failed",
      message: "Could not read the receipt. Please try again or write it." }, 502);
  }
  return answer({ ok: true, isList: result.isList, items: result.items,
    priceChecked: result.priceChecked });
}
