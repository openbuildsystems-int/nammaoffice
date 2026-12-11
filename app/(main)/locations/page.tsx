import type { Metadata } from "next";
import { getLocationDirectory } from "@/lib/studio/locations";
import { LocationsShowcase } from "@/components/sections/LocationsShowcase";
import { pageMetadata } from "@/lib/seo";
import { JsonLd } from "@/components/seo/JsonLd";
import { breadcrumbSchema, locationListSchema } from "@/lib/schemas";
export async function generateMetadata(): Promise<Metadata> {
  const { cities, locations } = await getLocationDirectory();
  const description = locations.length ? `Explore ${locations.length} NammaOffice ${locations.length === 1 ? "centre" : "centres"} across ${cities.map(c => c.name).join(", ")}. Compare workspaces, amenities and addresses.` : "Explore NammaOffice coworking locations. Compare workspaces, amenities and addresses, and contact us to arrange a visit.";
  return pageMetadata({ title: "Our Coworking Locations", description, path: "/locations" });
}
export default async function LocationsPage() {
  const { locations } = await getLocationDirectory();
  return <><JsonLd data={breadcrumbSchema([{ name: "Home", href: "/" }, { name: "Locations", href: "/locations" }])} /><JsonLd data={locationListSchema(locations, "/locations")} /><LocationsShowcase hideViewAll eyebrow="Our centres" /></>;
}
