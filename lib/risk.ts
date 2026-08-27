import type { Severity } from "./types";

/**
 * Severity weights used to roll a set of findings up into one number.
 *
 * The weights are deliberately steep: one critical finding should outrank a
 * pile of moderate ones, because that is how a platform team actually triages.
 */
export const SEVERITY_WEIGHT: Record<Severity, number> = {
  CRITICAL: 40,
  HIGH: 15,
  MODERATE: 5,
  LOW: 1,
};

export const SEVERITY_ORDER: Severity[] = [
  "CRITICAL",
  "HIGH",
  "MODERATE",
  "LOW",
];

export interface SeverityCounts {
  criticalCount: number;
  highCount: number;
  moderateCount: number;
  lowCount: number;
}

export function riskScore(counts: SeverityCounts): number {
  return (
    counts.criticalCount * SEVERITY_WEIGHT.CRITICAL +
    counts.highCount * SEVERITY_WEIGHT.HIGH +
    counts.moderateCount * SEVERITY_WEIGHT.MODERATE +
    counts.lowCount * SEVERITY_WEIGHT.LOW
  );
}

export type RiskBand = "clear" | "low" | "elevated" | "severe";

export function riskBand(score: number): RiskBand {
  if (score === 0) return "clear";
  if (score < 25) return "low";
  if (score < 80) return "elevated";
  return "severe";
}

export const RISK_BAND_LABEL: Record<RiskBand, string> = {
  clear: "No known exposure",
  low: "Low",
  elevated: "Elevated",
  severe: "Severe",
};

export function totalFindings(counts: SeverityCounts): number {
  return (
    counts.criticalCount +
    counts.highCount +
    counts.moderateCount +
    counts.lowCount
  );
}
