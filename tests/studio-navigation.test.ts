import assert from "node:assert/strict";
import { test } from "node:test";
import { studioLandingPath, studioNavigation, type StudioNavigationItem } from "../lib/studio/navigation";
import type { Role } from "../lib/studio/permissions";

const links = (items: StudioNavigationItem[]) => items.flatMap(item => item.kind === "link" ? [item] : item.children);
const allIds = ["proposals", "opportunities", "locations", "blogs", "news", "case-studies", "promotions", "logos", "testimonials", "media", "reimbursements", "ai-review", "users", "audit", "security"];

test("admins need explicit grants and cannot reach team administration", () => {
  assert.deepEqual(links(studioNavigation({ role: "admin" })).map(link => link.id), ["security"]);
  assert.equal(studioLandingPath({ role: "admin" }), "/admin/security");
  assert.deepEqual(links(studioNavigation({ role: "admin", modules: ["reimbursements", "ai_review", "proposals"] })).map(link => link.id), ["proposals", "reimbursements", "ai-review", "security"]);
});

for (const role of ["super_admin"] as const) test(`${role} receives the ordered workspace and grouped management navigation`, () => {
  const navigation = studioNavigation({ role, modules: [] });
  assert.deepEqual(navigation.map(item => item.id), ["proposals", "opportunities", "locations", "content", "website", "reimbursements", "ai-review", "settings"]);
  assert.deepEqual(navigation.filter(item => item.kind === "group").map(group => [group.label, group.children.map(link => link.label)]), [
    ["Content", ["Blogs", "News", "Case studies"]],
    ["Website", ["Homepage posters", "Client logos", "Testimonials", "Media"]],
    ["Settings", ["Team & access", "Activity log", "Account security"]],
  ]);
  assert.deepEqual(links(navigation).map(link => link.id), allIds);
  assert.equal(studioLandingPath({ role }), "/admin/proposals");
});

test("each staff module exposes its workspace and account security only", () => {
  const destinations = [
    ["opportunities", "opportunities"], ["proposals", "proposals"], ["locations", "locations"], ["blogs", "blogs"], ["news", "news"],
    ["case_studies", "case-studies"], ["promotions", "promotions"], ["logos", "logos"],
    ["testimonials", "testimonials"], ["media", "media"], ["reimbursements", "reimbursements"], ["ai_review", "ai-review"],
  ];
  for (const [module, id] of destinations) {
    const actor = { role: "member" as const, modules: [module] };
    const navigation = studioNavigation(actor);
    assert.deepEqual(links(navigation).map(link => link.id), [id, "security"], module);
    assert.equal(studioLandingPath(actor), `/admin/${id}`, module);
    assert(navigation.every(item => item.kind === "link" || item.children.length > 0));
  }
});

test("staff groups filter each child and hide groups with no granted modules", () => {
  const navigation = studioNavigation({ role: "member", modules: ["news", "logos"] });
  assert.deepEqual(navigation.map(item => item.id), ["content", "website", "settings"]);
  assert.deepEqual(navigation.map(item => item.kind === "group" ? item.children.map(link => link.id) : []), [["news"], ["logos"], ["security"]]);
  assert.equal(studioLandingPath({ role: "member", modules: ["logos", "news"] }), "/admin/news");
  assert.deepEqual(studioNavigation({ role: "member", modules: ["proposals"] }).map(item => item.id), ["proposals", "settings"]);
});

test("workspace landing follows navigation priority rather than grant order", () => {
  const actor = { role: "member" as const, modules: ["media", "testimonials", "logos", "promotions", "case_studies", "news", "blogs", "locations", "opportunities", "proposals"] };
  const paths = ["proposals", "opportunities", "locations", "blogs", "news", "case-studies", "promotions", "logos", "testimonials", "media"];
  for (const expected of paths) {
    assert.equal(studioLandingPath(actor), `/admin/${expected}`);
    actor.modules.pop();
  }
  assert.equal(studioLandingPath(actor), "/admin/security");
});

test("no-module and enquiries-only members land on account security", () => {
  for (const modules of [undefined, [], ["enquiries"], ["unrecognized"]]) {
    const actor = { role: "member" as const, modules };
    assert.equal(studioLandingPath(actor), "/admin/security");
    assert.deepEqual(studioNavigation(actor), [{ kind: "group", id: "settings", label: "Settings", children: [{ kind: "link", id: "security", label: "Account security", href: "/admin/security" }] }]);
  }
});

test("removed overview/enquiries destinations are absent without changing module grants", () => {
  const actor = { role: "member" as const, modules: ["enquiries", "proposals"] };
  const original = [...actor.modules];
  for (const role of ["super_admin", "admin", "member"] as Role[]) {
    const destinations = links(studioNavigation({ ...actor, role })).map(link => link.href);
    assert(!destinations.includes("/admin"));
    assert(!destinations.includes("/admin/enquiries"));
  }
  assert.deepEqual(actor.modules, original);
});

test("filtered navigation does not leak mutable state between accounts", () => {
  const admin = studioNavigation({ role: "super_admin" });
  const content = admin.find(item => item.id === "content");
  assert(content?.kind === "group");
  content.children.length = 0;
  assert.equal(links(studioNavigation({ role: "super_admin" })).length, allIds.length);
  assert.deepEqual(links(studioNavigation({ role: "member", modules: ["news"] })).map(link => link.id), ["news", "security"]);
});
