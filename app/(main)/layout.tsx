import GoogleAnalytics from "@/components/analytics/GoogleAnalytics";
import GoogleTagManager from "@/components/analytics/GoogleTagManager";
import MetaPixel from "@/components/analytics/MetaPixel";
import { SmoothScroll } from "@/components/providers/SmoothScroll";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { WhatsAppButton } from "@/components/layout/WhatsAppButton";
import { ScrollToTop } from "@/components/layout/ScrollToTop";
import { Suspense, type ReactNode } from "react";

import { publicResourceAvailability } from "@/lib/studio/public";
import { getLocationDirectory } from "@/lib/studio/locations";
import { LocationDirectoryProvider } from "@/components/providers/LocationDirectory";

export default async function MainLayout({ children }: { children: ReactNode }) {
  const [directory, resources] = await Promise.all([getLocationDirectory(), publicResourceAvailability()]);
  return (
    <LocationDirectoryProvider value={directory}>
      <SmoothScroll />
      <GoogleTagManager />
      <GoogleAnalytics />
      <MetaPixel />
      <Suspense fallback={null}>
        <ScrollToTop />
      </Suspense>
      <Header resources={resources} />
      <main>{children}</main>
      <Footer />
      <WhatsAppButton />
    </LocationDirectoryProvider>
  );
}
