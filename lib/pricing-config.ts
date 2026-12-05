/**
 * Central pricing for supplier-backed eSIM packages.
 *
 * Every eSIM has exactly one customer-facing selling price used for every
 * payment method. The price satisfies two hard constraints simultaneously:
 *
 *   C1 — NET PROFIT MARGIN ≥ 50%
 *        Net profit / Price ≥ marginTargetBps / 10 000
 *        Rearranged: Price ≥ (cost + feeFixed) / ((marginBps − feeBps) / 10 000)
 *
 *   C2 — MINIMUM NET PROFIT ≥ $1.00
 *        Price × (1 − feeBps/10 000) − cost − feeFixed ≥ minNetProfitMinor
 *        Rearranged: Price ≥ (cost + feeFixed + minNetProfit) / (1 − feeBps/10 000)
 *
 * Both are integer ceiling divisions (BigInt) so there is no floating-point
 * error.  The larger of the two raw ceilings is taken, then rounded UP to the
 * next price ending in .09.  Rounding up only ever increases the final price,
 * so the rounded price satisfies both constraints with equal or greater margin.
 *
 * Net profit (minor units):
 *   net = price − cost − (price × feeBps / 10 000) − feeFixed
 *
 * Supplier retailPrice is stored as a reference benchmark in supplierMetadata
 * but is NEVER used as the selling price.  When retailPrice is below our
 * required profitable price we price above it.
 *
 * Payment fee schedule (Whop, verified 2026-11-25; see docs/ESIM-ACCESS-CATALOG.md):
 *   card  = 2.7 % + $0.30 domestic; + 1.5 % for international cards
 *         = 4.2 % + $0.30 worst case — used as the unified fee since eSIM buyers
 *           are typically travelling.
 *   crypto = no processor fee for ESIMPROVE; the customer pays the BNB Smart Chain
 *            network fee; USDT lands in the receiving wallet.
 * The card fee (worst case) drives the unified price so the target is always
 * protected whichever method the customer chooses.
 *
 * NOT included (flagged, account-specific or not per-eSIM):
 *   regional card rates (e.g. Brazil 8 % + $0.30), negotiated Whop rates,
 *   +1 % Whop currency conversion, optional Whop add-ons (orchestration 0.8 %,
 *   billing 0.5 %, tax 0.5 %/2 %), 3DS/Radar per-transaction fees, dispute fees
 *   ($15) and payout fees (per payout, not per eSIM).
 */

export const DEFAULT_MARGIN_TARGET_BPS = 5000; // 50 % net profit margin target
export const DEFAULT_MIN_NET_PROFIT_MINOR = 100; // $1.00 minimum net profit per eSIM
export const DEFAULT_CARD_FEE_PERCENT = 4.2; // 2.7 % domestic + 1.5 % international (Whop docs)
export const DEFAULT_CARD_FEE_FIXED_MINOR = 30; // $0.30 (Whop docs)

/** Cents value every selling price ends with (prices end in `.09`). */
export const PRICE_ENDING_CENTS = 9;

export interface PricingPolicy {
  /**
   * Minimum net profit margin target, in basis points (50 % → 5000).
   * Constraint: net profit / price ≥ marginTargetBps / 10 000.
   */
  marginTargetBps: number;
  /**
   * Absolute minimum net profit per eSIM, in minor units ($1.00 → 100).
   * Constraint: net profit ≥ minNetProfitMinor.
   */
  minNetProfitMinor: number;
  /**
   * Highest applicable processing fee percentage, in basis points.
   * 4.2 % → 420.  Must be below marginTargetBps.
   */
  feeBps: number;
  /** Fixed per-transaction fee from the payment processor, in minor units. */
  feeFixedMinor: number;
}

function parseUsdMinor(raw: string, name: string): number {
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(raw)) throw new Error(`${name} must be a USD amount such as 1.00`);
  const [whole, fraction = ""] = raw.split(".");
  return Number(whole) * 100 + Number((fraction + "00").slice(0, 2));
}

function parsePercentBps(raw: string, name: string): number {
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(raw)) throw new Error(`${name} must be a percentage such as 50`);
  const bps = Math.round(Number(raw) * 100);
  if (bps >= 5000) throw new Error(`${name} must be below 50`);
  return bps;
}

function parseMarginBps(raw: string, name: string): number {
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(raw)) throw new Error(`${name} must be a percentage such as 50`);
  const bps = Math.round(Number(raw) * 100);
  if (bps <= 0 || bps > 9500) throw new Error(`${name} must be between 0 and 95`);
  return bps;
}

/**
 * Pricing policy from the environment.
 *
 * Environment variables:
 *   ESIMPROVE_MARGIN_TARGET_PCT   — net profit margin target (default: 50)
 *   ESIMPROVE_MIN_NET_PROFIT_USD  — absolute minimum net profit (default: 1.00)
 *   ESIMPROVE_CARD_FEE_PERCENT    — card fee percentage (default: 4.2)
 *   ESIMPROVE_CARD_FEE_FIXED_USD  — card fee fixed component (default: 0.30)
 *
 * Legacy variables ESIMPROVE_PROFIT_FLOOR_USD and ESIMPROVE_PROFIT_PERCENT are
 * no longer read; the new variables must be set explicitly if the defaults need
 * to be changed.
 */
export function pricingPolicy(env: NodeJS.ProcessEnv = process.env): PricingPolicy {
  const marginRaw = (env.ESIMPROVE_MARGIN_TARGET_PCT ?? "").trim();
  const minProfitRaw = (env.ESIMPROVE_MIN_NET_PROFIT_USD ?? "").trim();
  const cardPctRaw = (env.ESIMPROVE_CARD_FEE_PERCENT ?? "").trim();
  const cardFixedRaw = (env.ESIMPROVE_CARD_FEE_FIXED_USD ?? "").trim();

  const feeBps = cardPctRaw
    ? parsePercentBps(cardPctRaw, "ESIMPROVE_CARD_FEE_PERCENT")
    : Math.round(DEFAULT_CARD_FEE_PERCENT * 100);

  const marginTargetBps = marginRaw
    ? parseMarginBps(marginRaw, "ESIMPROVE_MARGIN_TARGET_PCT")
    : DEFAULT_MARGIN_TARGET_BPS;

  if (feeBps >= marginTargetBps) {
    throw new Error(
      `ESIMPROVE_CARD_FEE_PERCENT (${feeBps / 100} %) must be below ESIMPROVE_MARGIN_TARGET_PCT (${marginTargetBps / 100} %)`,
    );
  }

  return {
    marginTargetBps,
    minNetProfitMinor: minProfitRaw
      ? parseUsdMinor(minProfitRaw, "ESIMPROVE_MIN_NET_PROFIT_USD")
      : DEFAULT_MIN_NET_PROFIT_MINOR,
    feeBps,
    feeFixedMinor: cardFixedRaw
      ? parseUsdMinor(cardFixedRaw, "ESIMPROVE_CARD_FEE_FIXED_USD")
      : DEFAULT_CARD_FEE_FIXED_MINOR,
  };
}

/** Problems with the pricing environment, for production configuration checks. */
export function pricingConfigurationProblems(env: NodeJS.ProcessEnv = process.env): string[] {
  try {
    pricingPolicy(env);
    return [];
  } catch (error) {
    return [error instanceof Error ? error.message : String(error)];
  }
}

function assertCost(costMinor: number): void {
  if (!Number.isSafeInteger(costMinor) || costMinor <= 0) {
    throw new Error("costMinor must be a positive integer in minor units");
  }
}

/** Rounds a minor-unit price UP to the next value ending in `.09`. Never rounds down. */
export function roundUpToNineCentPrice(priceMinor: number): number {
  if (!Number.isSafeInteger(priceMinor) || priceMinor < 0) {
    throw new Error("priceMinor must be a non-negative integer in minor units");
  }
  const remainder = priceMinor % 100;
  if (remainder === PRICE_ENDING_CENTS) return priceMinor;
  const addition = (PRICE_ENDING_CENTS - remainder + 100) % 100;
  return priceMinor + addition;
}

/**
 * Selling price (minor units) that satisfies both pricing constraints, then
 * rounded UP to end in `.09`.
 *
 * C1 — margin constraint (net profit / price ≥ marginTargetBps / 10 000):
 *       minC1 = ⌈ (cost + feeFixed) × 10 000 / (marginTargetBps − feeBps) ⌉
 *
 * C2 — absolute net profit constraint (net profit ≥ minNetProfitMinor):
 *       minC2 = ⌈ (cost + feeFixed + minNetProfit) × 10 000 / (10 000 − feeBps) ⌉
 *
 * price = roundUpToNineCentPrice(max(minC1, minC2))
 *
 * Both ceilings use BigInt to avoid floating-point rounding errors.
 * Rounding to .09 only ever increases the price, so both constraints remain
 * satisfied after rounding.
 */
export function sellingPriceFromCost(costMinor: number, policy: PricingPolicy = pricingPolicy()): number {
  assertCost(costMinor);

  const { marginTargetBps, feeBps, feeFixedMinor, minNetProfitMinor } = policy;
  if (feeBps >= marginTargetBps) {
    throw new Error("feeBps must be below marginTargetBps");
  }

  // C1: price ≥ (cost + feeFixed) × 10 000 / (marginTargetBps − feeBps)
  const numerC1 = BigInt(costMinor + feeFixedMinor) * 10_000n;
  const denomC1 = BigInt(marginTargetBps - feeBps);
  const c1 = (numerC1 + denomC1 - 1n) / denomC1; // ceil

  // C2: price ≥ (cost + feeFixed + minNetProfit) × 10 000 / (10 000 − feeBps)
  const numerC2 = BigInt(costMinor + feeFixedMinor + minNetProfitMinor) * 10_000n;
  const denomC2 = BigInt(10_000 - feeBps);
  if (denomC2 <= 0n) throw new Error("feeBps must be below 10000");
  const c2 = (numerC2 + denomC2 - 1n) / denomC2; // ceil

  const unrounded = c1 > c2 ? c1 : c2;
  if (unrounded > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("Price exceeds safe integer range");
  return roundUpToNineCentPrice(Number(unrounded));
}

/** Net profit (minor units) for a card sale at `priceMinor`. May include fractional cents. */
export function netProfitMinor(priceMinor: number, costMinor: number, policy: PricingPolicy = pricingPolicy()): number {
  const fee = (priceMinor * policy.feeBps) / 10_000 + policy.feeFixedMinor;
  return priceMinor - costMinor - fee;
}

/** Net profit margin (0–1) for a sale at `priceMinor`. */
export function netProfitMargin(priceMinor: number, costMinor: number, policy: PricingPolicy = pricingPolicy()): number {
  if (priceMinor <= 0) return 0;
  return netProfitMinor(priceMinor, costMinor, policy) / priceMinor;
}

/** Effective markup over cost in basis points (informational; stored on plans). */
export function effectiveMarkupBps(priceMinor: number, costMinor: number): number {
  return Math.round(((priceMinor - costMinor) / costMinor) * 10_000);
}

/** Fees deliberately not built into prices; shown in reports and docs. */
export function pricingAssumptions(policy: PricingPolicy = pricingPolicy()) {
  return {
    pricingRule: `50% NET MARGIN and $${(policy.minNetProfitMinor / 100).toFixed(2)} minimum net profit — both constraints satisfied`,
    marginTarget: `${policy.marginTargetBps / 100}% of selling price`,
    minNetProfit: `$${(policy.minNetProfitMinor / 100).toFixed(2)} per eSIM`,
    priceRounding: "up to the next price ending in .09",
    unifiedPriceBasis: "the same stored price for card and crypto; card is the highest-cost method",
    cardFeeIncluded: `${policy.feeBps / 100}% + $${(policy.feeFixedMinor / 100).toFixed(2)} per card payment`,
    cryptoFeeIncluded: "none (the customer pays the network gas)",
    retailPriceRole: "stored as a reference/competitor benchmark in supplierMetadata; never used as the selling price",
    notIncluded: [
      "Regional card rates above the base (e.g. 2.9%/4.9%/8% + $0.30 in some Latin American countries)",
      "Negotiated or account-specific Whop rates",
      "Whop currency conversion (+1%) if adaptive pricing or conversion applies",
      "Optional Whop add-ons when enabled (orchestration 0.8%, billing 0.5%, tax 0.5%/2%)",
      "3DS ($0.03) / Radar ($0.07) per-transaction fees if enabled",
      "Dispute fees ($15) and payout/withdrawal fees (per payout, not per eSIM)",
    ],
  };
}
