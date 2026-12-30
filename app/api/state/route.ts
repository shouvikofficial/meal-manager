import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { loadState } from "@/lib/store";
import { accountForToken, memberForToken, publicView } from "@/lib/core";
import { vapidPublicKey } from "@/lib/push";

export const dynamic = "force-dynamic";

export async function GET() {
  const token = (await cookies()).get("mm_session")?.value ?? null;
  const state = await loadState();
  return NextResponse.json(publicView(state, memberForToken(state, token), {
    vapidPublicKey: vapidPublicKey(),
    account: accountForToken(state, token),
  }));
}
