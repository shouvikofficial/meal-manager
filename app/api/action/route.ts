import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { mutate } from "@/lib/store";
import {
  accountForToken, accountOfMember, applyAction, memberForToken,
  publicView, AppError, prepareRemind, prepareConfirmRemind, finishRemind,
  AuthRateLimiter,
} from "@/lib/core";
import { pushConfigured, sendPushNotifications, vapidPublicKey } from "@/lib/push";

export const dynamic = "force-dynamic";

/* Guessing guard: login, invite-code checks and account/flat
   creation are limited per visitor address, so passwords and the
   one-time invite code cannot be guessed try after try. Normal
   flatmate use (a few wrong tries) never reaches the limit. */
const authLimiter = new AuthRateLimiter(20, 10 * 60 * 1000);
const AUTH_LIMITED_ACTIONS = new Set([
  "login", "checkInviteCode", "createAccount", "createFlat",
  "joinAnotherFlat", "restoreAsNewFlat",
]);

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const token = (await cookies()).get("mm_session")?.value ?? null;
  if (AUTH_LIMITED_ACTIONS.has(String(body.action ?? ""))) {
    const ip = (req.headers.get("x-forwarded-for") ?? "local")
      .split(",")[0].trim() || "local";
    const email = String(body.args?.email ?? "").trim().toLowerCase();
    const key = body.action === "login" ? `login:${ip}:${email}` : `auth:${ip}`;
    if (!authLimiter.allow(key))
      return NextResponse.json(
        { ok: false, message: "Too many tries. Please wait a few minutes, then try again." },
        { status: 429 },
      );
  }
  const viewOf = (state: Parameters<typeof publicView>[0], me: Parameters<typeof publicView>[1],
    account?: NonNullable<Parameters<typeof publicView>[2]>["account"]) =>
    publicView(state, me, { vapidPublicKey: vapidPublicKey(), account });
  try {
    // Manual reminders (due + payment confirm): check + record rate limit inside the
    // locked transaction, send the push OUTSIDE it (never hold the
    // database lock while talking to push services), then prune
    // dead subscriptions / undo the rate limit if nothing delivered.
    if (body.action === "remindDue" || body.action === "remindConfirm") {
      const job = await mutate((state) => {
        const me = memberForToken(state, token);
        return body.action === "remindConfirm"
          ? prepareConfirmRemind(state, me?.id ?? null, String(body.args?.paymentId ?? ""), {
              pushAvailable: pushConfigured(),
            })
          : prepareRemind(state, me?.id ?? null, String(body.args?.targetId ?? ""), {
              pushAvailable: pushConfigured(),
            });
      });
      let result = { sent: 0, goneEndpoints: [] as string[] };
      try {
        result = await sendPushNotifications(job.subscriptions, job.payload);
      } catch (e) {
        console.error(e);
      }
      const view = await mutate((state) => {
        finishRemind(state, job, result);
        return viewOf(state, memberForToken(state, token));
      });
      if (result.sent === 0)
        return NextResponse.json(
          { ok: false, message: "Reminder could not be sent. Please try again.", view },
          { status: 400 },
        );
      return NextResponse.json({
        ok: true, message: `Reminder sent to ${job.debtorName}.`, view,
      });
    }

    const result = await mutate((state) => {
      const me = memberForToken(state, token);
      const account = me ? accountOfMember(state, me) : accountForToken(state, token);
      const out = applyAction(state, me?.id ?? null, String(body.action ?? ""), body.args ?? {}, {
        adminEmail: process.env.ADMIN_EMAIL,
        setupCode: process.env.ADMIN_SETUP_CODE,
        localDev: !process.env.DATABASE_URL,
        sessionToken: token,
        accountId: account?.id ?? null,
      });
      const meAfter = out.sessionToken ? memberForToken(state, out.sessionToken) : me;
      const accountAfter = body.action === "logout" ? null
        : meAfter ? accountOfMember(state, meAfter)
        : accountForToken(state, out.sessionToken ?? token);
      return {
        ...out,
        view: viewOf(state, body.action === "logout" ? null : meAfter, accountAfter),
      };
    });
    const res = NextResponse.json({
      ok: true, message: result.message, view: result.view,
      ...(result.joinOptions ? { joinOptions: result.joinOptions } : {}),
      ...(result.flatName ? { flatName: result.flatName } : {}),
      ...(result.resetCode ? { resetCode: result.resetCode } : {}),
      ...(result.backupPreview ? { backupPreview: result.backupPreview } : {}),
    });
    if (result.sessionToken) {
      const isHttps = req.headers.get("x-forwarded-proto") === "https" || new URL(req.url).protocol === "https:";
      res.cookies.set("mm_session", result.sessionToken, {
        httpOnly: true, sameSite: "lax", secure: isHttps,
        path: "/", maxAge: 30 * 24 * 3600,
      });
    }
    if (body.action === "logout") res.cookies.delete("mm_session");
    return res;
  } catch (e) {
    const message = e instanceof AppError ? e.message : "Something went wrong. Please try again.";
    if (!(e instanceof AppError)) console.error(e);
    return NextResponse.json({ ok: false, message }, { status: 400 });
  }
}
