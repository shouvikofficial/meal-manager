import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { mutate } from "@/lib/store";
import { applyAction, memberForToken, publicView, AppError } from "@/lib/core";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const token = (await cookies()).get("mm_session")?.value ?? null;
  try {
    const result = await mutate((state) => {
      const me = memberForToken(state, token);
      const out = applyAction(state, me?.id ?? null, String(body.action ?? ""), body.args ?? {}, {
        adminEmail: process.env.ADMIN_EMAIL,
        setupCode: process.env.ADMIN_SETUP_CODE,
        localDev: !process.env.DATABASE_URL,
        sessionToken: token,
      });
      const meAfter = out.sessionToken ? memberForToken(state, out.sessionToken) : me;
      return { ...out, view: publicView(state, body.action === "logout" ? null : meAfter) };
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
