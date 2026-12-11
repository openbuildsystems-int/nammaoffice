import type { Metadata } from "next";
import { JsonLd } from "@/components/seo/JsonLd";
import { faqSchema } from "@/lib/schemas";
import { getFaqsByCategory } from "@/lib/data/faqs";
import { pageMetadata } from "@/lib/seo";

// The franchise page itself is a client component, so its SEO metadata +
// structured data live here in a server-rendered route layout.
export const metadata: Metadata = pageMetadata({ title: "Franchise Opportunity", description: "Partner with NammaOffice to launch a coworking centre in your city, with support from real estate to operations.", path: "/franchise", image: { url: "/images/elevate/franchise-hero.jpg", alt: "NammaOffice franchise coworking workspace" } });

export default function FranchiseLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const franchiseFaqs = getFaqsByCategory("franchise");
  return (
    <>
      <JsonLd data={faqSchema(franchiseFaqs)} />
      {children}
    </>
  );
}
