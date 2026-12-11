/** Stored seat/parking rates are before tax. Display money rounded to paise. */
import { addonLineBase, type ProposalAddon } from "./proposal-addons";
export function gstRate(value: string): number | null {
  const match = /^\s*(\d{1,3}(?:\.\d{1,2})?)\s*%(?!.*%)/.exec(value);
  const rate = match ? Number(match[1]) : NaN;
  return Number.isFinite(rate) && rate <= 100 ? rate : null;
}

export const GST_ERROR = "Enter a GST percentage between 0% and 100%, for example 18%.";
export const money = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
export const inclusivePrice = (base: number, rate: number) => {
  const paise = Math.round(base * 100);
  if (!Number.isSafeInteger(paise) || !Number.isFinite(rate)) return NaN;
  // Integer arithmetic matches the renderer's Decimal ROUND_HALF_UP, including
  // fractional GST rates and half-paise boundaries.
  const tax = (BigInt(paise) * BigInt(Math.round(rate * 100)) + BigInt(5000)) / BigInt(10000);
  return Number(BigInt(paise) + tax) / 100;
};

export function proposalPricing(seats: number, price: number, standard: number | null | undefined, gst: string, addons: ProposalAddon[] = []) {
  const rate = gstRate(gst);
  const discount = standard != null && standard > price ? standard - price : 0;
  const lines = (addons ?? []).map(addon => ({
    ...addon, total: rate === null || !addon.quote ? NaN : inclusivePrice(addonLineBase(addon.quote.unit_price, addon.quantity), rate),
  }));
  const sum = (period: string) => money(lines.filter(a => a.quote?.billing_period === period).reduce((n, a) => n + a.total, 0));
  const monthlyAddons = (addons ?? []).some(a => !a.quote) ? NaN : sum("monthly");
  const workspace = rate === null ? NaN : inclusivePrice(seats * price, rate);
  return {
    rate,
    seat: rate === null ? NaN : inclusivePrice(price, rate),
    workspace,
    total: money(workspace + monthlyAddons),
    monthlyAddons,
    oneTime: sum("one_time"),
    usage: sum("usage"),
    lines,
    discountPerSeat: rate === null ? NaN : discount ? money(inclusivePrice(standard!, rate) - inclusivePrice(price, rate)) : 0,
    discountMonthly: rate === null ? NaN : discount ? money(inclusivePrice(seats * standard!, rate) - inclusivePrice(seats * price, rate)) : 0,
    discountPercent: standard && discount ? money(discount / standard * 100) : 0,
  };
}
