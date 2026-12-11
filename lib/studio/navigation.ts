import { hasModule, isSuperAdmin, type Module, type Role } from "./permissions";

type Principal = { role: Role; modules?: readonly string[] };
export type StudioNavigationLinkId = "opportunities" | "proposals" | "locations" | "blogs" | "news" | "case-studies" | "promotions" | "logos" | "testimonials" | "media" | "reimbursements" | "ai-review" | "users" | "audit" | "security";
export type StudioNavigationLink = { kind: "link"; id: StudioNavigationLinkId; label: string; href: string };
export type StudioNavigationGroup = { kind: "group"; id: "content" | "website" | "settings"; label: string; children: StudioNavigationLink[] };
export type StudioNavigationItem = StudioNavigationLink | StudioNavigationGroup;
type LinkDefinition = StudioNavigationLink & { module?: Module; admin?: boolean };
type GroupDefinition = Omit<StudioNavigationGroup, "children"> & { children: readonly LinkDefinition[] };

// Pure shared data: server landing routes and client navigation use one order.
// UI icons and disclosure state belong to the client shell.
const definition: readonly (LinkDefinition | GroupDefinition)[] = [
  { kind: "link", id: "proposals", label: "Proposal generator", href: "/admin/proposals", module: "proposals" },
  { kind: "link", id: "opportunities", label: "Opportunities", href: "/admin/opportunities", module: "opportunities" },
  { kind: "link", id: "locations", label: "Locations", href: "/admin/locations", module: "locations" },
  { kind: "group", id: "content", label: "Content", children: [
    { kind: "link", id: "blogs", label: "Blogs", href: "/admin/blogs", module: "blogs" },
    { kind: "link", id: "news", label: "News", href: "/admin/news", module: "news" },
    { kind: "link", id: "case-studies", label: "Case studies", href: "/admin/case-studies", module: "case_studies" },
  ] },
  { kind: "group", id: "website", label: "Website", children: [
    { kind: "link", id: "promotions", label: "Homepage posters", href: "/admin/promotions", module: "promotions" },
    { kind: "link", id: "logos", label: "Client logos", href: "/admin/logos", module: "logos" },
    { kind: "link", id: "testimonials", label: "Testimonials", href: "/admin/testimonials", module: "testimonials" },
    { kind: "link", id: "media", label: "Media", href: "/admin/media", module: "media" },
  ] },
  { kind: "link", id: "reimbursements", label: "Reimbursements", href: "/admin/reimbursements", module: "reimbursements" },
  { kind: "link", id: "ai-review", label: "AI Review", href: "/admin/ai-review", module: "ai_review" },
  { kind: "group", id: "settings", label: "Settings", children: [
    { kind: "link", id: "users", label: "Team & access", href: "/admin/users", admin: true },
    { kind: "link", id: "audit", label: "Activity log", href: "/admin/audit", admin: true },
    { kind: "link", id: "security", label: "Account security", href: "/admin/security" },
  ] },
];

export function studioNavigation(actor: Principal): StudioNavigationItem[] {
  const visible = (link: LinkDefinition) => link.admin ? isSuperAdmin(actor) : !link.module || hasModule(actor, link.module);
  const linkView = ({ kind, id, label, href }: LinkDefinition): StudioNavigationLink => ({ kind, id, label, href });
  return definition.flatMap((item): StudioNavigationItem[] => {
    if (item.kind === "link") return visible(item) ? [linkView(item)] : [];
    const children = item.children.filter(visible).map(linkView);
    return children.length ? [{ kind: "group", id: item.id, label: item.label, children }] : [];
  });
}

export function studioLandingPath(actor: Principal): string {
  const first = studioNavigation(actor)[0];
  return first?.kind === "link" ? first.href : first?.children[0]?.href ?? "/admin/security";
}
