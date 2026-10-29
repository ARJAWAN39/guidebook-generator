import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Guidebook Automation",
  description: "Turn real WordPress workflows into clear, client-ready guidebooks.",
  metadataBase: new URL("https://guidebook.six.my"),
  openGraph: { title: "Guidebook Automation", description: "Turn real WordPress workflows into clear, client-ready guidebooks.", type: "website" },
  twitter: { card: "summary_large_image", title: "Guidebook Automation", description: "Turn real WordPress workflows into clear, client-ready guidebooks." },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#f2eee8" };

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
