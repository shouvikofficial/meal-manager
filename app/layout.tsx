import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Meal Manager — Flat Meal & Money",
  description: "Flat meal and money manager. Add what you bought, split equally, see who will pay whom.",
};

export const viewport = {
  themeColor: "#0a2e23",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
