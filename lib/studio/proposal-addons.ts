import { z } from "zod";
import type { PoolClient } from "pg";
import { StudioError } from "./access";
import { normalizeAmenityName } from "./custom-amenities";
import { addonPrice, addonRevision, priceError, quantityError, type Addon, type LocationAddon, type ProposalAddon } from "../proposal-addons";

type DB = Pick<PoolClient, "query">;
const price = z.number().refine(value => !priceError(value), "Enter a non-negative price with at most two decimal places, up to ₹1,00,00,000.");
export const addonInput = z.object({
  name: z.string().trim().min(2).max(100),
  category: z.string().trim().max(80).default(""),
  description: z.string().trim().max(1000).default(""),
  unit_label: z.string().trim().min(1).max(40),
  billing_period: z.enum(["monthly", "one_time", "usage"]),
  default_price: price.nullable(),
  is_active: z.boolean().default(true),
}).strict();
export const addonUpdate = addonInput.extend({ revision: z.number().int().positive() });
const siteInput = z.array(z.object({ addon_id: z.string().uuid(), price_override: price.nullable() }).strict())
  .refine(rows => new Set(rows.map(r => r.addon_id)).size === rows.length, "Select each addon only once.");
const selections = z.array(z.object({
  addon_id: z.string().uuid(),
  quantity: z.number().refine(value => !quantityError(value), "Use a positive addon quantity up to 1,00,000 with at most three decimal places."),
  price_override: price.nullable(),
  expected_revision: z.string().max(100).optional(),
  // Ignore all client-supplied snapshot values. Resolve them below from the DB.
  quote: z.unknown().optional(),
}).strict()).refine(rows => new Set(rows.map(r => r.addon_id)).size === rows.length, "Select each addon only once.");

export const addonNameKey = (name: string) => normalizeAmenityName(name);
export async function readAddons(db: DB, lock = false): Promise<Addon[]> {
  const { rows } = await db.query<Addon>(`SELECT id,name,category,description,unit_label,billing_period,default_price,is_active,revision FROM studio_proposal_addons ORDER BY category,name${lock ? " FOR SHARE" : ""}`);
  return rows.map(row => ({ ...row, default_price: row.default_price === null ? null : Number(row.default_price) }));
}
export async function validateLocationAddons(db: DB, value: unknown): Promise<LocationAddon[]> {
  const rows = siteInput.parse(value ?? []);
  const catalogue = await readAddons(db, true);
  for (const row of rows) {
    // Inactive records may remain configured at a site but cannot be quoted.
    if (!catalogue.some(a => a.id === row.addon_id)) throw new StudioError("An addon no longer exists. Refresh the catalogue and select it again.", 422);
  }
  return rows;
}
export async function resolveAddons(db: DB, value: unknown, available: LocationAddon[]): Promise<ProposalAddon[]> {
  const rows = selections.parse(value ?? []);
  const catalogue = await readAddons(db, true);
  return rows.map(row => {
    const addon = catalogue.find(a => a.id === row.addon_id && a.is_active);
    const site = available.find(a => a.addon_id === row.addon_id);
    if (!addon || !site) throw new StudioError("A selected addon is no longer available at this location. Refresh and remove or replace it.", 409);
    if (row.expected_revision && row.expected_revision !== addonRevision(addon, site)) {
      throw new StudioError(`The price or details for ${addon.name} changed. Reload and review the addon before generating.`, 409);
    }
    const inherited = addonPrice(addon, site);
    const effective = row.price_override ?? inherited;
    if (effective === null) throw new StudioError(`Set a price for ${addon.name} before generating. Enter 0 only if it is complimentary.`, 422);
    return { ...row, expected_revision: addonRevision(addon, site), quote: {
      name: addon.name, category: addon.category, description: addon.description, unit_label: addon.unit_label,
      billing_period: addon.billing_period, unit_price: effective, inherited_price: inherited,
      price_source: row.price_override !== null ? "proposal" : site.price_override !== null ? "location" : "catalogue",
    } };
  });
}
