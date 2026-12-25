import type { Metadata, Viewport } from "next";
import { Hanken_Grotesk, Newsreader } from "next/font/google";
import { APP_NAME } from "@/lib/config";
import { googleSiteProof } from "@/lib/site-proof";
import "./globals.css";

const hanken = Hanken_Grotesk({
  variable: "--font-hanken",
  subsets: ["latin"],
});

// Colors the browser's own bars on phones. Keep it the same as --bg in globals.css.
// "cover" lets the page reach the edges of a phone with a notch or a home bar. Only then does the phone say how
// much room those take (env(safe-area-inset-*)), which the bottom link bar and the log window leave clear, and
// which the body leaves clear at the sides when the phone is held sideways (globals.css).
export const viewport: Viewport = {
  themeColor: "#191919",
  colorScheme: "dark",
  viewportFit: "cover",
};

// The reading face for review text. Reviews are the point of the site, so they get a serif.
const newsreader = Newsreader({
  variable: "--font-newsreader",
  subsets: ["latin"],
  // The italic is for a director's name on a film page.
  style: ["normal", "italic"],
});

// Google's code for proving the site is ours, on every page, when one is set (lib/site-proof.ts).
const proof = googleSiteProof();

export const metadata: Metadata = {
  title: APP_NAME,
  description: "Log, rate and review films. No popularity contest, no ads.",
  ...(proof && { verification: { google: proof } }),
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${hanken.variable} ${newsreader.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
