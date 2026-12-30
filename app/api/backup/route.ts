import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { loadState } from "@/lib/store";
import { buildBackupCsv, buildBackupJson, memberForToken, AppError } from "@/lib/core";

export const dynamic = "force-dynamic";

/**
 * Backup download. Manager / main manager only — the builders check
 * the role on the server, so a normal member or a logged-out visitor
 * who calls this address directly is refused.
 * Default: restorable JSON backup. ?format=excel: Excel-openable CSV.
 */
export async function GET(req: Request) {
  const token = (await cookies()).get("mm_session")?.value ?? null;
  const state = await loadState();
  const me = memberForToken(state, token);
  const params = new URL(req.url).searchParams;
  const excel = params.get("format") === "excel";
  // Manager mode must be on (toggle in More); checked again in core.
  const managerMode = params.get("managerMode") === "1";
  try {
    const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" })
      .format(new Date());
    if (excel) {
      return new NextResponse(buildBackupCsv(state, me?.id ?? null, { managerMode }), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="flat-manager-backup-${date}.csv"`,
          "Cache-Control": "no-store",
        },
      });
    }
    return new NextResponse(buildBackupJson(state, me?.id ?? null, { managerMode }), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="flat-manager-backup-${date}.json"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    const message = e instanceof AppError ? e.message : "Something went wrong. Please try again.";
    if (!(e instanceof AppError)) console.error(e);
    return NextResponse.json({ ok: false, message }, { status: me ? 403 : 401 });
  }
}
