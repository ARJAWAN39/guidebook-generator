import type { Metadata, Viewport } from "next";
import "@fontsource-variable/jost";
import "./globals.css";
import "./workspace.css";
import "./marketing.css";
import { ThemeProvider } from "./components/ThemeProvider";

export const metadata: Metadata = {
  title: "Guidebook Automation",
  description: "Turn real WordPress workflows into clear, client-ready guidebooks.",
  metadataBase: new URL("https://guidebook.six.my"),
  openGraph: { title: "Guidebook Automation", description: "Turn real WordPress workflows into clear, client-ready guidebooks.", type: "website" },
  twitter: { card: "summary_large_image", title: "Guidebook Automation", description: "Turn real WordPress workflows into clear, client-ready guidebooks." },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#f2eee8" };

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem("guidebook-theme")||localStorage.getItem("guidebook-landing-theme");var m=t==="dark"?"dark":"light";document.documentElement.dataset.theme=m;document.documentElement.style.colorScheme=m;}catch(e){}})();`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
