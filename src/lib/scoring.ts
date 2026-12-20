import { Shelter, UrgencyLevel } from "./types";

export interface UrgencyResult {
  urgencyScore: number;
  urgencyLevel: UrgencyLevel;
  breakdown: {
    coldWeight: number;
    vulnerabilityWeight: number;
    recencyWeight: number;
  };
}

/**
 * Weather-weighted urgency ranking (WristHeat pattern):
 * Combines overnight temperature drop, vulnerable headcount (elderly & children),
 * and hours since the last winter-aid delivery.
 */
export function computeUrgency(
  params: Pick<
    Shelter,
    "overnightTempC" | "elderlyCount" | "childrenCount" | "vulnerableCount" | "hoursSinceLastDelivery"
  >
): UrgencyResult {
  const coldWeight = Math.max(0, 20 - params.overnightTempC) * 4.5;
  const vulnerabilityWeight =
    params.elderlyCount * 1.4 +
    params.childrenCount * 1.2 +
    params.vulnerableCount * 0.6;
  const recencyWeight = Math.min(params.hoursSinceLastDelivery, 48) * 1.1;

  const urgencyScore = Math.round(coldWeight + vulnerabilityWeight + recencyWeight);
  const urgencyLevel: UrgencyLevel =
    urgencyScore >= 115 ? "RED" : urgencyScore >= 78 ? "AMBER" : "GREEN";

  return {
    urgencyScore,
    urgencyLevel,
    breakdown: {
      coldWeight: Math.round(coldWeight),
      vulnerabilityWeight: Math.round(vulnerabilityWeight),
      recencyWeight: Math.round(recencyWeight),
    },
  };
}

export function sortSheltersByUrgency(shelters: Shelter[]): Shelter[] {
  return [...shelters].sort((a, b) => {
    // Open shelters before full shelters, then by urgency score desc
    if (a.status !== b.status) {
      return a.status === "OPEN" ? -1 : 1;
    }
    return b.urgencyScore - a.urgencyScore;
  });
}

export function getUrgencyRankValue(level: UrgencyLevel): number {
  if (level === "RED") return 3;
  if (level === "AMBER") return 2;
  return 1;
}
