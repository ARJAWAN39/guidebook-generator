import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Guidebook Evidence - WordPress Workflow Discovery",
  description: "Safely inventory WordPress workflows, validate navigation, and capture structured evidence for professional guidebooks.",
};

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
