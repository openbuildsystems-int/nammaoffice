import { test } from "node:test";
import assert from "node:assert/strict";
import { previewAddons, addonPrice, addonLineBase, quantityError, priceError, type Addon, type ProposalAddon } from "../lib/proposal-addons";
import { proposalPricing, inclusivePrice } from "../lib/proposal-pricing";
import { addonInput, resolveAddons, validateLocationAddons } from "../lib/studio/proposal-addons";

const item: Addon = { id: "6470311c-1963-454b-bbf6-404ce2af7320", name: "Dedicated internet", category: "Internet", description: "Dedicated connection", unit_label: "connection", billing_period: "monthly", default_price: 1000, is_active: true, revision: 1 };
const site = { addon_id: item.id, price_override: 800 };
const selection: ProposalAddon = { addon_id: item.id, price_override: null, quantity: 2 };
// Exercise the resolver's boundary with rows as the PostgreSQL driver returns them.
const db = { query: async () => ({ rows: [{ ...item, default_price: "1000.00" }] }) } as unknown as Parameters<typeof resolveAddons>[0];
test("three-level pricing preserves explicit zero and missing-price state", async () => {
  assert.equal(addonPrice(item, site), 800);
  assert.equal(addonPrice(item, { ...site, price_override: 0 }), 0);
  assert.equal(addonPrice({ ...item, default_price: null }, { ...site, price_override: null }), null);
  for (const [override, expected, source] of [[null, 800, "location"], [650, 650, "proposal"], [0, 0, "proposal"]] as const) {
    const rows = await resolveAddons(db, [{ ...selection, price_override: override, quote: { unit_price: 1, name: "forged" } }], [site]);
    assert.equal(rows[0].quote?.unit_price, expected);
    assert.equal(rows[0].quote?.price_source, source);
    assert.equal(rows[0].quote?.name, item.name);
  }
  assert.equal((await resolveAddons(db, [selection], [{ ...site, price_override: null }]))[0].quote?.unit_price, 1000);
});
test("catalogue and proposal boundaries reject invalid prices, unavailable, duplicate and stale selections", async () => {
  for (const value of [-1, NaN, Infinity, 0.001, 10000001]) assert.ok(priceError(value));
  for (const value of [0, 0.01, 99.99, 10000000, null]) assert.equal(priceError(value), null);
  const validInput = { name: item.name, unit_label: item.unit_label, billing_period: item.billing_period, default_price: 1000 };
  assert.equal(addonInput.safeParse(validInput).success, true);
  for (const value of [true, "100", -1, 1.111]) assert.equal(addonInput.safeParse({ ...validInput, default_price: value }).success, false);
  await assert.rejects(resolveAddons(db, [selection], []), /no longer available/);
  await assert.rejects(resolveAddons(db, [selection, selection], [site]), /only once/);
  await assert.rejects(resolveAddons(db, [{ ...selection, expected_revision: "0:800" }], [site]), /changed/);
  await assert.rejects(resolveAddons(db, [{ ...selection, quantity: 0 }], [site]));
  await assert.rejects(resolveAddons(db, [{ ...selection, quantity: 1.2345 }], [site]));
  await assert.rejects(validateLocationAddons(db, [site, site]), /only once/);
  const noPrice = { query: async () => ({ rows: [{ ...item, default_price: null }] }) } as unknown as typeof db;
  await assert.rejects(resolveAddons(noPrice, [selection], [{ ...site, price_override: null }]), /Set a price/);
  const inactive = { query: async () => ({ rows: [{ ...item, is_active: false }] }) } as unknown as typeof db;
  await assert.rejects(resolveAddons(inactive, [selection], [site]), /no longer available/);
});
test("monthly, one-time, usage, fractional GST and discounts reconcile independently", () => {
  const resolved = previewAddons([selection], [item], [site])[0];
  const addons = [resolved, { ...resolved, addon_id: "setup", quantity: 1, quote: { ...resolved.quote!, billing_period: "one_time" as const, unit_price: 500 } }, { ...resolved, addon_id: "room", quantity: 3, quote: { ...resolved.quote!, billing_period: "usage" as const, unit_price: 99.99 } }];
  const p = proposalPricing(10, 9000, 10000, "18%", addons);
  assert.equal(p.workspace, 106200);
  assert.equal(p.monthlyAddons, 1888);
  assert.equal(p.total, 108088);
  assert.equal(p.oneTime, 590);
  assert.equal(p.usage, 353.96);
  assert.equal(p.discountMonthly, 11800);
  assert.equal(p.discountPercent, 10);
  assert.equal(inclusivePrice(0.5, 1), 0.51);
  assert.equal(inclusivePrice(9999999.99, 7.25), 10724999.99);
  assert.equal(quantityError(1.5), null);
  assert.equal(addonLineBase(99.99, 1.5), 149.99);
  assert.equal(inclusivePrice(addonLineBase(99.99, 1.5), 18), 176.99);
  assert.equal(addonLineBase(0.01, 0.5), 0.01);
  const missing = previewAddons([selection], [{ ...item, default_price: null }], [{ ...site, price_override: null }]);
  assert.ok(Number.isNaN(proposalPricing(10, 9000, null, "18%", missing).total));
});
