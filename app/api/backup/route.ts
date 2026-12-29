import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { loadState } from "@/lib/store";
import { buildBackupCsv, memberForToken, AppError } from "@/lib/core";

export const dynamic = "force-dynamic";

/**
 * Backup download. Manager / main manager only — buildBackupCsv checks
 * the role on the server, so a normal member or a logged-out visitor
 * who calls this address directly is refused.
 */
export async function GET() {
  const token = (await cookies()).get("mm_session")?.value ?? null;
  const state = await loadState();
  const me = memberForToken(state, token);
  try {
    const csv = buildBackupCsv(state, me?.id ?? null);
    const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" })
      .format(new Date());
    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="meal-manager-backup-${date}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    const message = e instanceof AppError ? e.message : "Something went wrong. Please try again.";
    if (!(e instanceof AppError)) console.error(e);
    return NextResponse.json({ ok: false, message }, { status: me ? 403 : 401 });
  }
}
