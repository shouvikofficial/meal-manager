import { ICON_PNG_BASE64 } from "@/lib/icon-data";

/**
 * PWA PNG icons (180 / 192 / 512) for Chrome installability and the
 * iPhone Home Screen. The PNG bytes live base64-embedded in
 * lib/icon-data.ts because the file-push tool only accepts text.
 */
export const dynamic = "force-static";

export function generateStaticParams() {
  return Object.keys(ICON_PNG_BASE64).map((size) => ({ size }));
}

export async function GET(
  _req: Request, { params }: { params: Promise<{ size: string }> },
) {
  const { size } = await params;
  const base64 = ICON_PNG_BASE64[size];
  if (!base64) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(base64, "base64"), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
