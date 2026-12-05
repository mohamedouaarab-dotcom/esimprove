/**
 * Unified pricing policy: one customer-facing price for every eSIM and every
 * payment method, satisfying BOTH:
 *   • Net profit margin ≥ 50% of the selling price
 *   • Net profit ≥ $1.00 per eSIM
 * Price rounded UP to end in .09.
 *
 * Pure calculation tests: no database, no provider, no network.
 */
import { describe, expect, it } from "vitest";
import {
  DEFAULT_CARD_FEE_FIXED_MINOR,
  DEFAULT_CARD_FEE_PERCENT,
  DEFAULT_MARGIN_TARGET_BPS,
  DEFAULT_MIN_NET_PROFIT_MINOR,
  effectiveMarkupBps,
  netProfitMargin,
  netProfitMinor,
  pricingAssumptions,
  pricingConfigurationProblems,
  pricingPolicy,
  roundUpToNineCentPrice,
  sellingPriceFromCost,
} from "@/lib/pricing-config";

const POLICY = pricingPolicy({} as NodeJS.ProcessEnv);

describe("pricing policy defaults", () => {
  it("uses 50% margin target, $1.00 min profit, and Whop's documented international card fee", () => {
    expect(POLICY).toEqual({
      marginTargetBps: DEFAULT_MARGIN_TARGET_BPS,
      minNetProfitMinor: DEFAULT_MIN_NET_PROFIT_MINOR,
      feeBps: 420,
      feeFixedMinor: DEFAULT_CARD_FEE_FIXED_MINOR,
    });
    expect(DEFAULT_MARGIN_TARGET_BPS).toBe(5000);
    expect(DEFAULT_MIN_NET_PROFIT_MINOR).toBe(100);
    expect(DEFAULT_CARD_FEE_PERCENT).toBe(4.2);
    expect(DEFAULT_CARD_FEE_FIXED_MINOR).toBe(30);
  });

  it("explains the assumptions without inventing fee rates", () => {
    const assumptions = pricingAssumptions(POLICY);
    expect(assumptions.pricingRule).toContain("50%");
    expect(assumptions.pricingRule).toContain("$1.00");
    expect(assumptions.priceRounding).toContain(".09");
    expect(assumptions.unifiedPriceBasis).toContain("card and crypto");
    expect(assumptions.cryptoFeeIncluded).toContain("none");
    expect(assumptions.cardFeeIncluded).toContain("4.2%");
    expect(assumptions.retailPriceRole).toContain("benchmark");
    expect(assumptions.retailPriceRole).toContain("never");
  });
});

describe("selling price — documented examples", () => {
  // Expected prices calculated with the two-constraint formula:
  //   C1 = ceil((cost + 30) × 10000 / (5000 − 420))   ← 50% margin
  //   C2 = ceil((cost + 130) × 10000 / 9580)            ← $1.00 min profit
  //   price = roundUpToNineCentPrice(max(C1, C2))

  it("$0.30 supplier cost → $2.09 (C2 binds: $0.30 too cheap for 50%)", () => {
    // C1=131, C2=168, max=168, round→209
    expect(sellingPriceFromCost(30, POLICY)).toBe(209);
    const profit = netProfitMinor(209, 30, POLICY);
    expect(profit).toBeGreaterThanOrEqual(100); // ≥ $1.00
    expect(profit / 209).toBeGreaterThanOrEqual(0.5); // ≥ 50%
  });

  it("$0.55 supplier cost → $2.09", () => {
    // C1=186, C2=194, max=194, round→209
    expect(sellingPriceFromCost(55, POLICY)).toBe(209);
    const profit = netProfitMinor(209, 55, POLICY);
    expect(profit).toBeGreaterThanOrEqual(100);
    expect(profit / 209).toBeGreaterThanOrEqual(0.5);
  });

  it("$1.00 supplier cost → $3.09 (C1 binds)", () => {
    // C1=284, C2=241, max=284, round→309
    expect(sellingPriceFromCost(100, POLICY)).toBe(309);
    const profit = netProfitMinor(309, 100, POLICY);
    expect(profit).toBeGreaterThanOrEqual(100);
    expect(profit / 309).toBeGreaterThanOrEqual(0.5);
  });

  it("$5.00 supplier cost → $12.09 (C1 binds)", () => {
    // C1=1158, C2=658, max=1158, round→1209
    expect(sellingPriceFromCost(500, POLICY)).toBe(1209);
    const profit = netProfitMinor(1209, 500, POLICY);
    expect(profit).toBeGreaterThanOrEqual(100);
    expect(profit / 1209).toBeGreaterThanOrEqual(0.5);
  });

  it("$20.00 supplier cost → $45.09 (C1 binds)", () => {
    // C1=4433, C2=2224, max=4433, round→4509
    expect(sellingPriceFromCost(2000, POLICY)).toBe(4509);
    const profit = netProfitMinor(4509, 2000, POLICY);
    expect(profit).toBeGreaterThanOrEqual(100);
    expect(profit / 4509).toBeGreaterThanOrEqual(0.5);
  });
});

describe("50% margin and $1.00 profit guarantees across all costs", () => {
  it("every price ends in .09, net profit ≥ $1.00, and margin ≥ 50%", () => {
    for (let cost = 1; cost <= 100_000; cost += 13) {
      const price = sellingPriceFromCost(cost, POLICY);
      expect(price % 100).toBe(9);
      const net = netProfitMinor(price, cost, POLICY);
      expect(net).toBeGreaterThanOrEqual(100); // ≥ $1.00
      expect(net / price).toBeGreaterThanOrEqual(0.4999); // ≥ 50% (floating-point tolerance)
    }
  });

  it("crypto (zero processor fee) always earns more than card since no fee is deducted", () => {
    for (let cost = 1; cost <= 20_000; cost += 97) {
      const price = sellingPriceFromCost(cost, POLICY);
      const cardNet = netProfitMinor(price, cost, POLICY);
      const cryptoNet = price - cost; // no processor fee for crypto
      expect(cryptoNet).toBeGreaterThan(cardNet);
    }
  });
});

describe("rounding — both constraints still satisfied after rounding up to .09", () => {
  it("rounds up to the next price ending in .09", () => {
    expect(roundUpToNineCentPrice(241)).toBe(309);
    expect(roundUpToNineCentPrice(300)).toBe(309);
    expect(roundUpToNineCentPrice(309)).toBe(309);
    expect(roundUpToNineCentPrice(310)).toBe(409);
    expect(roundUpToNineCentPrice(1)).toBe(9);
    expect(roundUpToNineCentPrice(99)).toBe(109);
    expect(roundUpToNineCentPrice(1308)).toBe(1309);
  });

  it("never reduces the price", () => {
    for (let price = 0; price < 5000; price += 7) {
      expect(roundUpToNineCentPrice(price)).toBeGreaterThanOrEqual(price);
    }
  });

  it("rounding only increases price so constraints are still satisfied after rounding", () => {
    // Spot-check that rounding up cannot flip a compliant price into a non-compliant one.
    for (let cost = 1; cost <= 5000; cost += 11) {
      const price = sellingPriceFromCost(cost, POLICY);
      const margin = netProfitMargin(price, cost, POLICY);
      const profit = netProfitMinor(price, cost, POLICY);
      expect(price % 100).toBe(9);
      expect(profit).toBeGreaterThanOrEqual(99.9); // allow 0.1 floating-point slack
      expect(margin).toBeGreaterThanOrEqual(0.4999);
    }
  });
});

describe("different payment fee schedules", () => {
  it("higher fees raise the price to maintain the margin target", () => {
    const highFee = { ...POLICY, feeBps: 490, feeFixedMinor: 50 }; // 4.9% + $0.50
    const standard = sellingPriceFromCost(500, POLICY);
    const high = sellingPriceFromCost(500, highFee);
    expect(high).toBeGreaterThan(standard);
    expect(netProfitMinor(high, 500, highFee) / high).toBeGreaterThanOrEqual(0.4999);
    expect(netProfitMinor(high, 500, highFee)).toBeGreaterThanOrEqual(100);
  });

  it("zero fee: price equals cost / (1 − marginTarget), rounded to .09", () => {
    const noFee = { ...POLICY, feeBps: 0, feeFixedMinor: 0 };
    const price = sellingPriceFromCost(500, noFee);
    // C1 = ceil(500×10000/5000) = ceil(1000000/5000) = 1000; round→1009
    expect(price).toBe(1009);
    expect(price % 100).toBe(9);
    // With no fee, net = price − cost; margin = (price-cost)/price = 500/1009 ≈ 49.6%
    // After rounding up: 1009-500 = 509; margin = 509/1009 ≈ 50.4%
    expect((price - 500) / price).toBeGreaterThanOrEqual(0.4999);
  });
});

describe("missing or below-cost retailPrice scenarios", () => {
  it("price is not affected when retailPrice is absent (not passed to pricing function)", () => {
    // sellingPriceFromCost never receives retailPrice — it is a competitor benchmark only.
    // Confirm that the price for a typical plan is correct regardless.
    const price = sellingPriceFromCost(160, POLICY); // Spain $1.60 cost
    // C1=415, round→509
    expect(price).toBe(509);
    expect(netProfitMinor(509, 160, POLICY)).toBeGreaterThanOrEqual(100);
  });

  it("price stays profitable even when retailPrice would be below cost", () => {
    // Hypothetical: supplier says retailPrice = $0.50 but cost = $2.00.
    // Our price must still meet the margin target, not follow retailPrice.
    const price = sellingPriceFromCost(200, POLICY); // $2.00 cost
    // C1=ceil(230×10000/4580)=503, round→509
    expect(price).toBe(509);
    expect(netProfitMinor(509, 200, POLICY)).toBeGreaterThanOrEqual(100);
    expect(netProfitMinor(509, 200, POLICY) / 509).toBeGreaterThanOrEqual(0.4999);
  });
});

describe("input validation", () => {
  it("rejects non-positive or unsafe costs", () => {
    expect(() => sellingPriceFromCost(0, POLICY)).toThrow();
    expect(() => sellingPriceFromCost(-1, POLICY)).toThrow();
    expect(() => sellingPriceFromCost(1.5, POLICY)).toThrow();
  });

  it("rejects feeBps ≥ marginTargetBps", () => {
    expect(() => sellingPriceFromCost(100, { ...POLICY, feeBps: 5000 })).toThrow();
    expect(() => sellingPriceFromCost(100, { ...POLICY, feeBps: 5001 })).toThrow();
  });

  it("reports the informational markup over cost", () => {
    expect(effectiveMarkupBps(509, 160)).toBe(21813);
    expect(effectiveMarkupBps(4509, 2000)).toBe(12545);
  });
});

describe("environment configuration", () => {
  it("supports explicit overrides for margin target, min profit, and fee", () => {
    expect(
      pricingPolicy({
        ESIMPROVE_MARGIN_TARGET_PCT: "60",
        ESIMPROVE_MIN_NET_PROFIT_USD: "2.00",
        ESIMPROVE_CARD_FEE_PERCENT: "2.7",
        ESIMPROVE_CARD_FEE_FIXED_USD: "0.30",
      } as unknown as NodeJS.ProcessEnv),
    ).toEqual({ marginTargetBps: 6000, minNetProfitMinor: 200, feeBps: 270, feeFixedMinor: 30 });
  });

  it("legacy ESIMPROVE_PROFIT_FLOOR_USD and ESIMPROVE_PROFIT_PERCENT are ignored", () => {
    expect(
      pricingPolicy({
        ESIMPROVE_PROFIT_FLOOR_USD: "2.50",
        ESIMPROVE_PROFIT_PERCENT: "10",
      } as unknown as NodeJS.ProcessEnv),
    ).toEqual(POLICY); // unchanged — legacy vars no longer read
  });

  it("rejects malformed values before they can misprice the catalogue", () => {
    expect(() =>
      pricingPolicy({ ESIMPROVE_CARD_FEE_PERCENT: "abc" } as unknown as NodeJS.ProcessEnv),
    ).toThrow();
    expect(() =>
      pricingPolicy({ ESIMPROVE_CARD_FEE_PERCENT: "60" } as unknown as NodeJS.ProcessEnv),
    ).toThrow();
    expect(() =>
      pricingPolicy({ ESIMPROVE_MIN_NET_PROFIT_USD: "cheap" } as unknown as NodeJS.ProcessEnv),
    ).toThrow();
    expect(() =>
      pricingPolicy({ ESIMPROVE_MARGIN_TARGET_PCT: "not-a-number" } as unknown as NodeJS.ProcessEnv),
    ).toThrow();
    expect(pricingConfigurationProblems({} as NodeJS.ProcessEnv)).toEqual([]);
    expect(
      pricingConfigurationProblems({
        ESIMPROVE_CARD_FEE_FIXED_USD: "nope",
      } as unknown as NodeJS.ProcessEnv),
    ).toHaveLength(1);
  });

  it("rejects card fee ≥ margin target at parse time", () => {
    // 50% fee would make it impossible to meet the 50% margin target
    expect(() =>
      pricingPolicy({ ESIMPROVE_CARD_FEE_PERCENT: "50" } as unknown as NodeJS.ProcessEnv),
    ).toThrow();
  });
});
