/**
 * Mathematical model: exponential decay of releasable microplastic mass in fabric.
 * M(t) = M0 * exp(-k t)  →  cumulative release Q(t) = M0 * (1 - exp(-k t))
 * Instantaneous rate: dQ/dt = k * M0 * exp(-k t) = k * M(t)
 *
 * k (min⁻¹) is modulated by fabric type and agitation. Per-trial noise scales k.
 * Filter: each infinitesimal release splits into captured vs escaped by efficiency η.
 */

export type Fabric = "polyester" | "blend" | "cotton";
export type Agitation = "low" | "medium" | "high";

export interface SimParams {
  washMinutes: number;
  fabric: Fabric;
  agitation: Agitation;
  /** 0–100 */
  filterEfficiencyPct: number;
  /** Base releasable particle pool (model units; proportional to real MP count) */
  initialReleasable: number;
  /** Random seed for reproducible trials (optional) */
  seed?: number;
}

export interface TimePoint {
  tMin: number;
  /** Cumulative mass released from fabric (all particles that entered water) */
  cumulativeReleased: number;
  /** Subset retained by filter */
  cumulativeCaptured: number;
  /** Subset passing filter (downstream / environment) */
  cumulativeEscaped: number;
  /** d(released)/dt at this step (particles per minute) */
  releaseRatePerMin: number;
}

export interface SimResult {
  series: TimePoint[];
  totalReleased: number;
  totalCaptured: number;
  totalEscaped: number;
  /** Effective decay constant k used (min⁻¹), after fabric × agitation × noise */
  kEffectivePerMin: number;
  trialNoiseMultiplier: number;
}

const FABRIC_K_BASE: Record<Fabric, number> = {
  // Relative shedding propensity (min⁻¹ scale); cotton = mostly cellulose, low synthetic MP
  polyester: 0.14,
  blend: 0.072,
  cotton: 0.009,
};

const AGITATION_MULT: Record<Agitation, number> = {
  low: 0.65,
  medium: 1,
  high: 1.55,
};

/** Deterministic PRNG (Mulberry32) for trial noise and repeatable runs */
function mulberry32(a: number): () => number {
  return () => {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function trialNoiseMultiplier(rng: () => number): number {
  // Log-normal-ish spread: exp(σ * z) with z ~ approx normal from uniform
  const u1 = Math.max(1e-12, rng());
  const u2 = Math.max(1e-12, rng());
  const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  const sigma = 0.12;
  return Math.exp(sigma * z);
}

export function simulateWash(p: SimParams): SimResult {
  const seed =
    p.seed ??
    Math.floor(Math.random() * 0xffffffff);
  const rng = mulberry32(seed);
  const noise = trialNoiseMultiplier(rng);

  const k0 = FABRIC_K_BASE[p.fabric] * AGITATION_MULT[p.agitation] * noise;
  const eta = Math.min(100, Math.max(0, p.filterEfficiencyPct)) / 100;

  const M0 = p.initialReleasable;
  const T = Math.max(0.01, p.washMinutes);

  // Integration step: 1 second = 1/60 min for smooth curves
  const dtMin = 1 / 60;
  const series: TimePoint[] = [];

  let t = 0;
  let M = M0;
  let released = 0;
  let captured = 0;
  let escaped = 0;

  while (t < T - 1e-9) {
    const step = Math.min(dtMin, T - t);
    // Exact increment for exponential decay over step
    const dRelease = M * (1 - Math.exp(-k0 * step));
    M -= dRelease;
    released += dRelease;
    captured += eta * dRelease;
    escaped += (1 - eta) * dRelease;

    const rate = dRelease / step;

    t += step;
    series.push({
      tMin: t,
      cumulativeReleased: released,
      cumulativeCaptured: captured,
      cumulativeEscaped: escaped,
      releaseRatePerMin: rate,
    });
  }

  return {
    series,
    totalReleased: released,
    totalCaptured: captured,
    totalEscaped: escaped,
    kEffectivePerMin: k0,
    trialNoiseMultiplier: noise,
  };
}

export function averageResults(results: SimResult[]): {
  avgReleased: number;
  avgCaptured: number;
  avgEscaped: number;
  avgSeries: TimePoint[];
} {
  if (results.length === 0) {
    return { avgReleased: 0, avgCaptured: 0, avgEscaped: 0, avgSeries: [] };
  }
  const n = results.length;
  const maxLen = Math.max(...results.map((r) => r.series.length));
  const avgSeries: TimePoint[] = [];

  for (let i = 0; i < maxLen; i++) {
    let tMin = 0;
    let cr = 0,
      cc = 0,
      ce = 0,
      rr = 0;
    let c = 0;
    for (const r of results) {
      const pt = r.series[i];
      if (!pt) continue;
      c++;
      tMin += pt.tMin;
      cr += pt.cumulativeReleased;
      cc += pt.cumulativeCaptured;
      ce += pt.cumulativeEscaped;
      rr += pt.releaseRatePerMin;
    }
    if (c === 0) continue;
    avgSeries.push({
      tMin: tMin / c,
      cumulativeReleased: cr / c,
      cumulativeCaptured: cc / c,
      cumulativeEscaped: ce / c,
      releaseRatePerMin: rr / c,
    });
  }

  return {
    avgReleased: results.reduce((s, r) => s + r.totalReleased, 0) / n,
    avgCaptured: results.reduce((s, r) => s + r.totalCaptured, 0) / n,
    avgEscaped: results.reduce((s, r) => s + r.totalEscaped, 0) / n,
    avgSeries,
  };
}

export function exportCsv(
  headers: string[],
  rows: (string | number)[][]
): string {
  const esc = (v: string | number) => {
    const s = String(v);
    if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  return [headers.join(","), ...rows.map((r) => r.map(esc).join(","))].join(
    "\n"
  );
}
