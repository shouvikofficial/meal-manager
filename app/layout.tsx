import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Meal Manager",
  description: "Flat meal and money manager. Add what you bought, split equally, see who will pay whom.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
