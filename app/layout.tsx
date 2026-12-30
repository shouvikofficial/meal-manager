import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Flat Manager — Flat Money, Clear and Fair",
  description: "Flat money manager for flatmates. Add what you bought, split equally, see who will pay whom.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/api/icon/192", type: "image/png", sizes: "192x192" },
      { url: "/logo.svg", type: "image/svg+xml" },
    ],
    // iPhone Home Screen icon must be PNG.
    apple: [{ url: "/api/icon/180", type: "image/png", sizes: "180x180" }],
  },
  appleWebApp: { capable: true, title: "Flat Manager", statusBarStyle: "default" },
};

export const viewport = {
  themeColor: "#0a2e23",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="bn">
      <body>{children}</body>
    </html>
  );
}
