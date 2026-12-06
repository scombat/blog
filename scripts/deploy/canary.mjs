// Canary decision, kept pure so it is unit tested (canary.test.mjs).
// Validated thresholds (docs/infrastructure.md): 10 % of traffic for
// 10 minutes with synthetic traffic; roll back if the smoke checks fail, or
// if the new version's 5xx rate exceeds 1 %, or twice the current version's.

export const CANARY = Object.freeze({
  percentage: 10,
  durationMs: 10 * 60 * 1000,
  intervalMs: 30 * 1000,
  maxErrorRate: 0.01,
  maxRatioToCurrent: 2,
});

export function rate({ requests, errors }) {
  return requests > 0 ? errors / requests : 0;
}

/** Adds two { requests, errors } tallies. */
export function add(a, b) {
  return { requests: a.requests + b.requests, errors: a.errors + b.errors };
}

/**
 * @param {{ smokeFailures: string[], candidate: {requests:number, errors:number}, current: {requests:number, errors:number} | null }} input
 * @returns {{ promote: boolean, reason: string }}
 */
export function decide({ smokeFailures, candidate, current }, limits = CANARY) {
  if (smokeFailures.length > 0) {
    return {
      promote: false,
      reason: `smoke checks failed: ${smokeFailures[0]}`,
    };
  }
  if (candidate.requests === 0) {
    return { promote: false, reason: "the new version received no traffic" };
  }
  const candidateRate = rate(candidate);
  if (candidateRate > limits.maxErrorRate) {
    return {
      promote: false,
      reason: `5xx rate ${pct(candidateRate)} above ${pct(limits.maxErrorRate)}`,
    };
  }
  if (current && current.requests > 0) {
    const currentRate = rate(current);
    if (
      candidateRate > 0 &&
      candidateRate > limits.maxRatioToCurrent * currentRate
    ) {
      return {
        promote: false,
        reason: `5xx rate ${pct(candidateRate)} above ${limits.maxRatioToCurrent}x the current version (${pct(currentRate)})`,
      };
    }
  }
  return {
    promote: true,
    reason: `5xx rate ${pct(candidateRate)} over ${candidate.requests} requests`,
  };
}

function pct(value) {
  return `${(value * 100).toFixed(2)} %`;
}
