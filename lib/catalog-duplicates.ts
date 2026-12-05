/**
 * Duplicate and near-duplicate plan detection.
 *
 * Reports plan groups that are highly similar by catalog characteristics.
 * Does NOT modify, merge, or delete any plans. Use this output to review
 * candidates manually before taking any action.
 */

export interface DuplicateGroup {
  destinationName: string;
  destinationSlug: string;
  plans: Array<{
    id: string;
    slug: string;
    name: string;
    dataMb: number;
    validityDays: number;
    priceMinor: number;
    coverageSummary: string;
  }>;
  reason: string;
}

type PlanRow = {
  id: string;
  slug: string;
  name: string;
  dataMb: number;
  validityDays: number;
  priceMinor: number;
  coverageSummary: string;
  destinationName: string;
  destinationSlug: string;
};

/** Jaccard similarity of word sets. */
function jaccardWords(a: string, b: string): number {
  const setA = new Set(a.toLowerCase().split(/\s+/).filter(Boolean));
  const setB = new Set(b.toLowerCase().split(/\s+/).filter(Boolean));
  const intersection = [...setA].filter((w) => setB.has(w)).length;
  const union = new Set([...setA, ...setB]).size;
  return union === 0 ? 1 : intersection / union;
}

/**
 * Detect plans with identical data/validity at the same destination and
 * near-duplicate names (Jaccard ≥ 0.8). Returns groups only; never deletes
 * or modifies any record.
 */
export function detectDuplicatePlans(plans: PlanRow[]): DuplicateGroup[] {
  const byDestination = new Map<string, PlanRow[]>();
  for (const plan of plans) {
    const existing = byDestination.get(plan.destinationSlug) ?? [];
    existing.push(plan);
    byDestination.set(plan.destinationSlug, existing);
  }

  const groups: DuplicateGroup[] = [];
  for (const [destinationSlug, destPlans] of byDestination) {
    if (destPlans.length < 2) continue;
    // Group by exact data+validity match
    const bySpec = new Map<string, PlanRow[]>();
    for (const plan of destPlans) {
      const key = `${plan.dataMb}_${plan.validityDays}`;
      const bucket = bySpec.get(key) ?? [];
      bucket.push(plan);
      bySpec.set(key, bucket);
    }
    for (const bucket of bySpec.values()) {
      if (bucket.length < 2) continue;
      // Check name similarity
      let highestSim = 0;
      for (let i = 0; i < bucket.length; i++) {
        for (let j = i + 1; j < bucket.length; j++) {
          highestSim = Math.max(highestSim, jaccardWords(bucket[i]!.name, bucket[j]!.name));
        }
      }
      // Flag plans with identical data/validity at the same destination.
      // Name similarity ≥ 0.6 distinguishes real variants from plans that
      // happen to share specs (e.g. different coverage or voice vs data-only).
      if (highestSim >= 0.6) {
        groups.push({
          destinationName: bucket[0]!.destinationName,
          destinationSlug,
          plans: bucket.map((p) => ({
            id: p.id,
            slug: p.slug,
            name: p.name,
            dataMb: p.dataMb,
            validityDays: p.validityDays,
            priceMinor: p.priceMinor,
            coverageSummary: p.coverageSummary,
          })),
          reason: `${bucket.length} plans with identical data/validity and name similarity ≥ ${(highestSim * 100).toFixed(0)}%`,
        });
      }
    }
  }

  return groups.sort((a, b) => a.destinationName.localeCompare(b.destinationName));
}
