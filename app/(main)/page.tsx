import type { Metadata } from "next";
import { pageMetadata } from "@/lib/seo";
import { activeHeroPromotion } from "@/lib/studio/promotions";
import { HeroSection } from "@/components/sections/HeroSection";
import { StoryStrip } from "@/components/sections/StoryStrip";
import { LocationsShowcase } from "@/components/sections/LocationsShowcase";
import { ClientLogos } from "@/components/sections/ClientLogos";
import { getClients } from "@/lib/data/get-clients";
import { Testimonials } from "@/components/sections/Testimonials";
import { StatsBand } from "@/components/sections/StatsBand";
import { AmenitiesShowcase } from "@/components/sections/AmenitiesShowcase";
import { JsonLd } from "@/components/seo/JsonLd";
import { getLocationDirectory } from "@/lib/studio/locations";
import { organizationSchema, websiteSchema } from "@/lib/schemas";

export async function generateMetadata(): Promise<Metadata> {
  const { cities } = await getLocationDirectory();
  const area = cities.length ? `in ${cities.map(c => c.name).join(", ")}` : "in Tamil Nadu";
  const description = `Coworking spaces, private cabins and managed offices ${area}. Find your NammaOffice workspace.`;
  return pageMetadata({ title: "NammaOffice | Coworking Spaces in Tamil Nadu", absoluteTitle: true, description, path: "/" });
}

/**
 * Home page - long-form parallax single-page that combines hero,
 * about story, locations showcase, stats, and amenities. The
 * Amenities section is anchored at #amenities and the nav menu
 * scrolls here directly - there is no separate /amenities route.
 */
export default async function HomePage() {
  const { cities } = await getLocationDirectory();
  return (
    <>
      <JsonLd data={organizationSchema(cities.map(c => c.name))} />
      <JsonLd data={websiteSchema()} />
      <HeroSection initialPromotion={await activeHeroPromotion()} />
      <StoryStrip />
      <LocationsShowcase />
      <ClientLogos clients={await getClients()} />
      <Testimonials />
      <StatsBand />
      <AmenitiesShowcase />
    </>
  );
}
