/** Shared policy; server callers load these values from the database on every request. */
import type { Kind } from "./validation";
export const roles = ["super_admin", "admin", "member"] as const;
export type Role = typeof roles[number];
export const contentModules = ["blogs", "news", "case_studies", "logos", "testimonials", "promotions", "locations", "media", "opportunities"] as const;
export const modules = [...contentModules, "proposals", "reimbursements", "ai_review", "enquiries"] as const;
export type Module = typeof modules[number];
export const roleLabels: Record<Role, string> = { super_admin: "Super admin", admin: "Admin", member: "Staff" };
export const moduleLabels: Record<Module, string> = { blogs: "Blogs", news: "News", case_studies: "Case studies", logos: "Client logos", testimonials: "Testimonials", promotions: "Homepage posters", locations: "Locations", media: "Media library", proposals: "Proposal generator", reimbursements: "Reimbursements", ai_review: "AI Review", enquiries: "Enquiries", opportunities: "Opportunities" };
export const entryModuleByKind = { blog: "blogs", news: "news", "case-study": "case_studies", logo: "logos", testimonial: "testimonials", promotion: "promotions", location: "locations", opportunity: "opportunities" } as const satisfies Record<Kind, Module>;
type Principal = { role: Role; modules?: readonly string[] };
export const isAdmin = (actor: Principal) => actor.role === "super_admin" || actor.role === "admin";
export const isSuperAdmin = (actor: Principal) => actor.role === "super_admin";
/** Only the installation owner has implicit access. Admin is a capability
 * within granted modules, never a way to bypass the owner's module grants. */
export const hasModule = (actor: Principal, module: Module) => isSuperAdmin(actor) || (actor.role === "admin" || actor.role === "member") && Boolean(actor.modules?.includes(module));
export const permittedEntryKinds = (actor: Principal): Kind[] => (Object.keys(entryModuleByKind) as Kind[]).filter(kind => hasModule(actor, entryModuleByKind[kind]));
/** Editorial access never implies permission to upload or manage media. */
export const hasContentAccess = (actor: Principal) => permittedEntryKinds(actor).length > 0;
export const canBrowseMedia = (actor: Principal) => hasModule(actor, "media") || hasContentAccess(actor);
export const canManage = (actor: Principal, target: Principal) => isSuperAdmin(actor) && roles.includes(target.role);
export const canAssignRole = (actor: Principal, role: Role) => isSuperAdmin(actor) && roles.includes(role);
