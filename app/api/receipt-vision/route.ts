import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { loadState, mutate } from "@/lib/store";
import {
  memberForToken, claimDailyReceipt, releaseDailyReceipt,
  receiptDailyLimitEnabled,
} from "@/lib/core";
import { TranscribeRateLimiter } from "@/lib/transcribe-server";
import {
  MAX_IMAGE_BYTES, imageFileProblem, imageMime, readReceiptVision,
} from "@/lib/receipt-vision-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/* Receipt photo reading with Gemini Vision primary + Groq Vision
   fallback (the ONLY readers when
   online; the Add page uses on-device OCR only offline or
   when no vision key is configured). Signed-in flat members only; the client sends the
   already-shrunk photo, it goes to Gemini (Groq only if Gemini
   fails) with the server-only GEMINI_API_KEY / GROQ_API_KEY, and only the item list comes back. The photo is
   never stored. isList:false (certificate, notice, ...) is a
   successful answer with no items — the client shows the
   not-a-list message instead of falling back.

   ONE receipt photo per user per Asia/Dhaka day (Shouvik,
   2026-12-31; Groq free = 100 requests/day for everyone, main
   manager included) — but only when env
   RECEIPT_DAILY_LIMIT=on. It is OFF by default while Shouvik
   tests receipt reading; while off nothing is claimed or
   recorded, so test photos never burn a day when it is
   switched back on. When on, server-enforced in DB state: the day
   is claimed in a locked mutate right before the vision call,
   so only an actual vision call counts. The client sends one
   receiptId per picked photo; the full-photo retry of the same
   photo reuses it and counts as the same receipt. If Groq
   itself cannot read (quota/auth/model/no key), the claim is
   given back — no reading happened, the day is not spent. */

/* Burst guard only (30 per 10 min, no minimum gap) — when
   RECEIPT_DAILY_LIMIT=on the real limit is one receipt per
   user per day below. Kept so a buggy
   or abusive client cannot hammer the route; checked BEFORE
   the daily claim so a burst rejection never burns the day. */
const limiter = new TranscribeRateLimiter(30, 10 * 60 * 1000, 0);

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

  /* No key = no vision call is made, so today's receipt must
     not be spent; the client falls through to on-device OCR. */
  if (!process.env.GEMINI_API_KEY && !process.env.GROQ_API_KEY)
    return answer({ ok: false, code: "not_configured",
      message: "Receipt reading is not set up yet." }, 503);

  /* One receiptId per picked photo (the retry reuses it). An old
     cached client without one gets a fresh id per call, so its
     retry is refused as a second receipt — the first reading
     still stands on the client. */
  const rawId = form?.get("receiptId");
  const receiptId = typeof rawId === "string" &&
    /^[A-Za-z0-9-]{8,64}$/.test(rawId)
    ? rawId
    : `srv-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const userKey = me.accountId ?? me.id;

  /* Claim today's receipt in the locked DB state, right before
     the vision call — concurrent photos cannot both slip in.
     Skipped entirely while the daily limit is off (default,
     for testing): no claim, no record, no daily_limit. */
  const claim = receiptDailyLimitEnabled(process.env.RECEIPT_DAILY_LIMIT)
    ? await mutate((s) => {
        const m = memberForToken(s, token);
        if (!m) return "signed_out" as const;
        return claimDailyReceipt(s, m.accountId ?? m.id, receiptId);
      })
    : "off" as const;
  if (claim === "signed_out")
    return answer({ ok: false, code: "signed_out",
      message: "Please log in first." }, 401);
  if (claim === "used")
    return answer({ ok: false, code: "daily_limit",
      message: "Today's receipt photo is already used. Please try tomorrow, or write it / say it by voice." }, 429);

  /* Gemini primary, Groq fallback on Gemini failure/rate
     limit only (readReceiptVision). */
  const result = await readReceiptVision({
    geminiKey: process.env.GEMINI_API_KEY,
    groqKey: process.env.GROQ_API_KEY,
    geminiModel: process.env.GEMINI_VISION_MODEL,
    groqModel: process.env.GROQ_VISION_MODEL,
    image: file as Blob,
    mime: imageMime((file as Blob).type, (file as File).name ?? ""),
  });
  if (!result.ok) {
    /* Groq never read anything (quota/auth/model/no key): give
       today's receipt back, but only when THIS request claimed
       it — a failed retry after a successful first reading
       keeps the day counted. A generic "failed" may have
       consumed quota, so it stays counted. */
    if (claim === "claimed" &&
      (result.code === "rate_limited" || result.code === "auth" ||
       result.code === "model" || result.code === "not_configured")) {
      await mutate((s) => releaseDailyReceipt(s, userKey, receiptId))
        .catch(() => {});
    }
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
