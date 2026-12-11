import type { Location } from "@/lib/types";
import { absoluteURL } from "./content-seo";
import { resolveLocationAmenities } from "./location-amenities";
import { BRAND } from "@/lib/constants";

/** Brand-level Organization schema for the site root (home page). */
export function organizationSchema(cityNames: string[] = []) {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": "https://nammaoffice.com/#organization",
    name: BRAND.name,
    url: "https://nammaoffice.com",
    logo: "https://nammaoffice.com/images/logo.png",
    description: cityNames.length ? `Coworking spaces, private cabins, managed offices and meeting halls across ${cityNames.join(", ")}.` : BRAND.description,
    telephone: BRAND.phone,
    email: BRAND.email,
    address: {
      "@type": "PostalAddress",
      addressRegion: "Tamil Nadu",
      addressCountry: "IN",
    },
    areaServed: cityNames,
    sameAs: [
      BRAND.social.instagram,
      BRAND.social.linkedin,
      BRAND.social.facebook,
      BRAND.social.youtube,
    ],
  };
}

/** Parse explicit public hours only; vague "24 × 6" or holiday notes stay prose. */
export function openingHoursSpecification(value: string) {
  const match = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)(?:\s*[-–—]\s*(Mon|Tue|Wed|Thu|Fri|Sat|Sun))?:\s*(\d{1,2})(?::(\d{2}))?\s*(AM|PM)\s*[-–—]\s*(\d{1,2})(?::(\d{2}))?\s*(AM|PM)$/i.exec(value.trim());
  if (!match) return undefined;
  const clock = (hour: string, minute: string | undefined, period: string) => {
    const h = Number(hour), m = Number(minute || 0);
    return h >= 1 && h <= 12 && m <= 59 ? `${String(h % 12 + (period.toUpperCase() === "PM" ? 12 : 0)).padStart(2, "0")}:${String(m).padStart(2, "0")}` : null;
  };
  const opens = clock(match[3], match[4], match[5]), closes = clock(match[6], match[7], match[8]);
  if (!opens || !closes) return undefined;
  const short = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], full = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  const first = short.indexOf(match[1].toLowerCase()), last = short.indexOf((match[2] || match[1]).toLowerCase());
  const dayOfWeek = Array.from({ length: (last - first + 7) % 7 + 1 }, (_, index) => full[(first + index) % 7]);
  return [{ "@type": "OpeningHoursSpecification", dayOfWeek, opens, closes }];
}

export function localBusinessSchema(location: Location) {
  return {
    "@context": "https://schema.org",
    "@type": "LocalBusiness",
    "@id": `https://nammaoffice.com/locations/${location.city}/${location.slug}#business`,
    parentOrganization: { "@id": "https://nammaoffice.com/#organization" },
    name: `NammaOffice ${location.name}`,
    description: location.description,
    url: `https://nammaoffice.com/locations/${location.city}/${location.slug}`,
    telephone: location.phone,
    email: location.email,
    address: {
      "@type": "PostalAddress",
      streetAddress: location.address,
      addressLocality: location.cityName || location.city.charAt(0).toUpperCase() + location.city.slice(1),
      addressRegion: "Tamil Nadu",
      addressCountry: "IN",
      postalCode: location.address.match(/\b[1-9]\d{5}\b/)?.[0],
    },
    geo: location.coordinates ? {
      "@type": "GeoCoordinates",
      latitude: location.coordinates.lat,
      longitude: location.coordinates.lng,
    } : undefined,
    // Only emit schema-formatted hours; keep free-form staff wording on the page.
    openingHours: /^(Mo|Tu|We|Th|Fr|Sa|Su)[A-Za-z, -]* \d{2}:\d{2}-\d{2}:\d{2}$/.test(location.operatingHours) ? location.operatingHours : undefined,
    openingHoursSpecification: openingHoursSpecification(location.operatingHours),
    hasMap: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location.mapQuery || location.address)}`,
    image: location.images.length ? location.images.map(absoluteURL) : undefined,
    amenityFeature: resolveLocationAmenities(location).map(amenity => ({
      "@type": "LocationFeatureSpecification",
      name: amenity.name,
      description: amenity.description || undefined,
      value: true,
    })),
  };
}

export function locationListSchema(locations: Location[], path: string) {
  return { "@context": "https://schema.org", "@type": "CollectionPage", "@id": absoluteURL(path), url: absoluteURL(path), name: path === "/locations" ? "NammaOffice coworking locations" : `NammaOffice locations in ${locations[0]?.cityName || locations[0]?.city || "Tamil Nadu"}`, isPartOf: { "@id": "https://nammaoffice.com/#website" }, mainEntity: { "@type": "ItemList", numberOfItems: locations.length, itemListElement: locations.map((location, index) => ({ "@type": "ListItem", position: index + 1, name: `NammaOffice ${location.name}`, url: absoluteURL(`/locations/${location.city}/${location.slug}`) })) } };
}

export function faqSchema(faqs: { question: string; answer: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((faq) => ({
      "@type": "Question",
      name: faq.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: faq.answer,
      },
    })),
  };
}

export function breadcrumbSchema(items: { name: string; href: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: `https://nammaoffice.com${item.href}`,
    })),
  };
}

export function websiteSchema() {
  return { "@context": "https://schema.org", "@type": "WebSite", "@id": "https://nammaoffice.com/#website", url: "https://nammaoffice.com/", name: "NammaOffice", inLanguage: "en-IN", publisher: { "@id": "https://nammaoffice.com/#organization" } };
}
