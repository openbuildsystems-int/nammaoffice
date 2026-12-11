import type { Metadata } from "next";
import { connection } from "next/server";
import { SITE_ORIGIN, siteRobots } from "@/lib/seo";
import { Inter } from "next/font/google";
import localFont from "next/font/local";
import "./globals.css";
import "@/components/studio/studio.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

/**
 * Satoshi from Indian Type Foundry / Fontshare. Self-hosted: .woff2
 * files live in `public/fonts/`. The CSS variable is named `--font-serif`
 * for historical compatibility - every component reads from it.
 */
const satoshi = localFont({
  src: [
    {
      path: "../public/fonts/Satoshi-Medium.woff2",
      weight: "500",
      style: "normal",
    },
    {
      path: "../public/fonts/Satoshi-Bold.woff2",
      weight: "700",
      style: "normal",
    },
  ],
  variable: "--font-serif",
  display: "swap",
});

const baseMetadata: Metadata = {
  metadataBase: new URL(SITE_ORIGIN),
  title: {
    default: "NammaOffice | Coworking Spaces in Tamil Nadu",
    template: "%s | NammaOffice",
  },
  description:
    "Premium coworking spaces, private cabins, managed offices, and meeting halls across our growing network of centres. Book a tour today.",
  openGraph: {
    type: "website",
    locale: "en_IN",
    siteName: "NammaOffice",
    images: [{ url: "/og-default.jpg", width: 1200, height: 630, alt: "NammaOffice coworking spaces" }],
  },
  twitter: {
    card: "summary_large_image",
  },
};

export async function generateMetadata(): Promise<Metadata> {
  // Do not bake staging/production indexing rules into a reusable Docker image.
  await connection();
  return { ...baseMetadata, robots: siteRobots() };
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${inter.variable} ${satoshi.variable}`}>
      <body>
        {/*
          Post-migration cleanup: the old Wix site may have left a service
          worker (offline-first cache) in returning visitors' browsers, which
          would keep serving the stale Wix copy. The current site uses no
          service worker, so on every load we unregister any that exist and
          clear their caches. Runs only in browsers that reach this new HTML;
          the self-destructing /service-worker.js handles the rest. Safe to
          remove once legacy workers have cleared.
        */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "(function(){try{if('serviceWorker' in navigator){navigator.serviceWorker.getRegistrations().then(function(rs){rs.forEach(function(r){r.unregister();});}).catch(function(){});}if(window.caches&&window.caches.keys){window.caches.keys().then(function(ks){ks.forEach(function(k){window.caches.delete(k);});}).catch(function(){});}}catch(e){}})();",
          }}
        />
        {children}
      </body>
    </html>
  );
}
