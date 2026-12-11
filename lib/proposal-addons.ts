/** Shared proposal addon contract. Stored prices are before GST, in rupees. */
export type BillingPeriod = "monthly" | "one_time" | "usage";
export const BILLING_LABELS: Record<BillingPeriod, string> = {
  monthly: "Monthly", one_time: "One-time", usage: "Usage-based",
};
export type Addon = {
  id: string; name: string; category: string; description: string;
  unit_label: string; billing_period: BillingPeriod; default_price: number | null;
  is_active: boolean; revision: number;
};
export type LocationAddon = { addon_id: string; price_override: number | null };
export type AddonQuote = {
  name: string; category: string; description: string; unit_label: string;
  billing_period: BillingPeriod; unit_price: number; inherited_price: number | null;
  price_source: "catalogue" | "location" | "proposal";
};
export type ProposalAddon = {
  addon_id: string; quantity: number; price_override: number | null;
  /** Detect a catalogue/location edit between opening a form and generating. */
  expected_revision?: string;
  /** Server-owned snapshot; never trusted when received from a browser. */
  quote?: AddonQuote;
};
export const addonRevision = (addon: Addon, site: LocationAddon) =>
  `${addon.revision}:${site.price_override ?? "inherit"}`;
export const addonPrice = (addon: Addon, site: LocationAddon) =>
  site.price_override ?? addon.default_price;
export function priceError(value: number | null, required = false): string | null {
  if (value === null) return required ? "Set a price or enter 0 for a complimentary addon." : null;
  return !Number.isFinite(value) || value < 0 || value > 10_000_000 || Math.abs(value * 100 - Math.round(value * 100)) > 0.000001
    ? "Enter a price from ₹0 to ₹1,00,00,000 with at most two decimal places." : null;
}
export function quantityError(value: number): string | null {
  return !Number.isFinite(value) || value < 0.001 || value > 100000 || Math.abs(value * 1000 - Math.round(value * 1000)) > 0.000001
    ? "Enter an addon quantity from 0.001 to 1,00,000, with at most three decimal places." : null;
}
/** Hours, area and metered usage may be fractional. Round the base line to paise. */
export function addonLineBase(price: number, quantity: number): number {
  if (priceError(price) || quantityError(quantity)) return NaN;
  return Number((BigInt(Math.round(price * 100)) * BigInt(Math.round(quantity * 1000)) + BigInt(500)) / BigInt(1000)) / 100;
}
export function previewAddons(selections: ProposalAddon[], catalogue: Addon[], available: LocationAddon[]): ProposalAddon[] {
  return selections.map(selection => {
    const addon = catalogue.find(a => a.id === selection.addon_id && a.is_active);
    const site = available.find(a => a.addon_id === selection.addon_id);
    if (!addon || !site) return { ...selection, quote: undefined };
    const inherited = addonPrice(addon, site);
    const price = selection.price_override ?? inherited;
    return { ...selection, expected_revision: addonRevision(addon, site), quote: price == null ? undefined : {
      name: addon.name, category: addon.category, description: addon.description, unit_label: addon.unit_label,
      billing_period: addon.billing_period, unit_price: price, inherited_price: inherited,
      price_source: selection.price_override !== null ? "proposal" : site.price_override !== null ? "location" : "catalogue",
    } };
  });
}
