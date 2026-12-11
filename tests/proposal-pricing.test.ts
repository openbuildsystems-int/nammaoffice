import { test } from "node:test";
import assert from "node:assert/strict";
import { gstRate, inclusivePrice, proposalPricing } from "../lib/proposal-pricing";

test("GST totals, paise and negotiated discounts use the same tax basis", () => {
  assert.deepEqual(proposalPricing(12, 8500, 10000, "18% applicable on all charges"), {
    rate: 18, seat: 10030, total: 120360, workspace: 120360, monthlyAddons: 0, oneTime: 0, usage: 0, lines: [],
    discountPerSeat: 1770, discountMonthly: 21240, discountPercent: 15,
  });
  assert.equal(inclusivePrice(99, 18), 116.82);
  assert.equal(proposalPricing(3, 99, 100, "7.25%").total, 318.53);
  assert.equal(proposalPricing(10, 9000, 8000, "18%").discountPercent, 0);
  assert.equal(proposalPricing(10, 9000, null, "18%").discountPercent, 0);
  assert.equal(proposalPricing(10, 0, 8000, "0%").discountPercent, 100);
  assert.equal(proposalPricing(1, 9, 10, "7.25%").discountPerSeat, 1.08);
});

test("ambiguous GST wording never produces a guessed total", () => {
  for (const value of ["", "GST applies", "101%", "-18%", "18% or 12%", "18.001%", "18"]) {
    assert.equal(gstRate(value), null, value);
    assert.ok(Number.isNaN(proposalPricing(3, 99, 100, value).total));
  }
  assert.equal(gstRate(" 0% exempt"), 0);
});
