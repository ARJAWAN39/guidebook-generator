import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Guidebook Automation",
  description: "Generate professional WordPress guidebooks from real workflow evidence.",
  metadataBase: new URL("https://guidebook.six.my"),
  openGraph: { title: "Guidebook Automation", description: "Generate professional WordPress guidebooks from real workflow evidence.", type: "website" },
  twitter: { card: "summary_large_image", title: "Guidebook Automation", description: "Generate professional WordPress guidebooks from real workflow evidence." },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#070b16" };

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
