import type { NavChild, NavItem } from "@/lib/types";

/**
 * Top nav order chosen by client:
 *   Home · About · Locations · Amenities · Franchise · Resources · Forms
 *
 * Contact is intentionally NOT a top-level page - the live Wix site
 * doesn't have one either. Phone, email and WhatsApp in the header /
 * footer / floating button are the contact funnels; visitors who want
 * a tour book one via the Bookings form.
 *
 * "Forms" houses the registration forms
 * (Company / User / Vendor), the combined Bookings + Gate Pass form,
 * and the Service Desk ticket form. Bookings and Gate Pass were
 * separate menu items but they post to the same Zoho form, so the
 * single entry just toggles `requestType` inside the page.
 * Amenities scrolls to the home-page #amenities anchor.
 */
export const resourceLinks: NavChild[] = [
  { label: "Blogs", href: "/blogs", description: "Ideas and stories for better work.", icon: "Newspaper" },
  { label: "Client Stories", href: "/case-studies", description: "Case studies from teams building their businesses at NammaOffice.", icon: "Sparkles" },
  { label: "News & Videos", href: "/news", description: "Updates, events and videos from our centres.", icon: "Newspaper" },
];

export const navigation: NavItem[] = [
  { label: "Home", href: "/" },
  { label: "About", href: "/#about" },
  { label: "Locations", href: "/#centres" },
  { label: "Amenities", href: "/#amenities" },
  { label: "Franchise", href: "/franchise" },
  {
    label: "Tier2 Rising",
    href: "/opportunities",
    children: [
      { label: "Back To Roots - Job Opportunities", href: "/opportunities", description: "Find a job, post a role and manage your applications.", icon: "Briefcase" },
      { label: "SheRise - Workspaces for Women", href: "/sherise", description: "Space for women to work, build and lead.", icon: "Building2" },
      { label: "iShoot - Podcast Studio", href: "/ishoot", description: "A space for podcasts, conversations and live commerce.", icon: "Mic" },
    ],
  },
  {
    label: "Resources",
    href: "/blogs",
    children: resourceLinks,
  },
  {
    label: "Forms",
    href: "/forms",
    children: [
      {
        label: "Company Form",
        href: "/registration/company",
        description: "Register Pvt Ltd, LLP, OPC, partnership or proprietorship.",
        icon: "Building2",
      },
      {
        label: "User Form",
        href: "/registration/user",
        description: "Member onboarding - KYC, vehicle and contact details.",
        icon: "UserPlus",
      },
      {
        label: "Vendor Form",
        href: "/registration/vendor",
        description: "Apply to become an approved NammaOffice vendor.",
        icon: "Briefcase",
      },
      {
        label: "Bookings & Gate Pass",
        href: "/bookings",
        description: "Book a meeting hall or request a TIDEL gate pass.",
        icon: "CalendarCheck",
      },
      {
        label: "Service Request",
        href: "/service-request",
        description: "Raise a service-desk ticket - facilities, IT, housekeeping.",
        icon: "LifeBuoy",
      },
    ],
  },
];

export type ResourceAvailability = { blog: boolean; "case-study": boolean; news: boolean };
const resourceKinds: Record<string, keyof ResourceAvailability> = {
  "/blogs": "blog", "/case-studies": "case-study", "/news": "news",
};
export function navigationForResources(available: ResourceAvailability): NavItem[] {
  const children = resourceLinks.filter(link => available[resourceKinds[link.href]]);
  return navigation.flatMap(item => item.label !== "Resources" ? [item] : children.length ? [{ ...item, href: children[0].href, children }] : []);
}
