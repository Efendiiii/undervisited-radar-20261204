// Undervisited Radar: rank the next Roblox breakout.
// Offline, deterministic, Node stdlib only. Reads one .in snapshot,
// writes {"ranked": [...]} to $MAKEFUN_OUTPUT_DIR/<id>.out.
// Strategy v5: exponential-growth projection with a fading-spike trap,
// a quality multiplier, and a breakout-free-week guard.

import * as fs from "node:fs";
import * as path from "node:path";

type Game = {
  id: string;
  name: string;
  visits: number;
  favorites: number;
  avg_session_min: number;
  days_since_release: number;
  daily_visits: number[];
};

type Snapshot = {
  snapshot_date: string;
  games: Game[];
};

const VISITS_CAP = 25000;
const HORIZON_DAYS = 30;
const SLOPE_CAP = 0.2;
const YOUNG_RATE = 0.05;
const PROJ_THRESHOLD = 180000;

function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = xs.slice().sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function mean(xs: number[]): number {
  if (xs.length === 0) return 0;
  let t = 0;
  for (const x of xs) t += x;
  return t / xs.length;
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

// Theil-Sen slope of log(value) vs day index, non-zero days only.
// Robust to one-day outliers: the median pairwise slope ignores spikes
// that a least-squares fit would chase.
function theilSenSlope(idx: number[], logVals: number[]): number {
  const slopes: number[] = [];
  for (let i = 0; i < idx.length; i++) {
    for (let j = i + 1; j < idx.length; j++) {
      slopes.push((logVals[j] - logVals[i]) / (idx[j] - idx[i]));
    }
  }
  return slopes.length === 0 ? 0 : median(slopes);
}

function qualityMultiplier(g: Game): number {
  const favs = typeof g.favorites === "number" ? g.favorites : 0;
  const favRate = g.visits > 0 ? favs / g.visits : 0;
  const sess = typeof g.avg_session_min === "number" ? g.avg_session_min : 0;
  return (
    (1 + 0.3 * (Math.min(favRate, 0.12) / 0.12 - 0.5)) *
    (1 + 0.15 * (Math.min(sess, 30) / 30 - 0.5))
  );
}

// Projected total visits 30 days out for one game.
function projectGame(g: Game): number {
  const daily = g.daily_visits || [];
  const n = daily.length;
  const visits = g.visits || 0;

  // Fading-spike check: one big day that decays afterwards.
  let peak = -Infinity;
  let peakIdx = -1;
  for (let i = 0; i < n; i++) {
    if (daily[i] > peak) {
      peak = daily[i];
      peakIdx = i;
    }
  }
  const lastDay = n > 0 ? daily[n - 1] : 0;
  if (peakIdx > 0) {
    const baseline = median(daily.slice(0, peakIdx));
    if (baseline > 0 && peak > 4 * baseline && lastDay < 0.65 * peak) {
      const flat = visits + baseline * HORIZON_DAYS;
      return flat * qualityMultiplier(g);
    }
  }

  const last3 = daily.slice(Math.max(0, n - 3));
  const med3 = median(last3);
  const nzIdx: number[] = [];
  const nzLog: number[] = [];
  for (let i = 0; i < n; i++) {
    if (daily[i] > 0) {
      nzIdx.push(i);
      nzLog.push(Math.log(daily[i]));
    }
  }

  let rate: number;
  let base: number;
  if (nzIdx.length >= 7) {
    const slope = theilSenSlope(nzIdx, nzLog);
    const intercept = median(nzLog.map((y, k) => y - slope * nzIdx[k]));
    const endFit = Math.exp(intercept + slope * (n - 1));
    rate = clamp(slope, 0, SLOPE_CAP);
    base = Math.sqrt(Math.max(0, endFit) * med3);
  } else {
    // Young launch: never extrapolate the launch ramp.
    rate = YOUNG_RATE;
    base = med3;
  }

  let proj: number;
  if (rate <= 0.005) {
    proj = visits + base * HORIZON_DAYS;
  } else {
    proj = visits + (base * (Math.pow(1 + rate, HORIZON_DAYS) - 1)) / rate;
  }
  return proj * qualityMultiplier(g);
}

// Breakout-free week? Platform drift is measured over ALL games in the
// snapshot, not just the eligible ones: the big games anchor the platform
// trend, and in a quiet week the small games alone still look like they
// are growing. Empty when drift < 1.05, or drift < 1.12 with median
// second-half / first-half ratio < 0.92.
function isEmptyWeek(allGames: Game[]): boolean {
  let firstSum = 0;
  let lastSum = 0;
  const ratios: number[] = [];
  for (const g of allGames) {
    const daily = g.daily_visits || [];
    const n = daily.length;
    if (n === 0) continue;
    firstSum += daily[0];
    lastSum += daily[n - 1];
    const half = Math.floor(n / 2);
    const firstMean = mean(daily.slice(0, half));
    const secondMean = mean(daily.slice(half));
    ratios.push(firstMean <= 0 ? (secondMean > 0 ? Infinity : 1) : secondMean / firstMean);
  }
  const drift = firstSum <= 0 ? (lastSum > 0 ? Infinity : 1) : lastSum / firstSum;
  const med = ratios.length === 0 ? 1 : median(ratios);
  return drift < 1.05 || (drift < 1.12 && med < 0.92);
}

function rankSnapshot(snap: Snapshot): string[] {
  const eligible = (snap.games || []).filter((g) => (g.visits || 0) < VISITS_CAP);
  if (eligible.length === 0) return [];

  // Breakout-free week? No point ranking games nobody will break out in.
  if (isEmptyWeek(snap.games || [])) return [];

  const scored = eligible.map((g) => ({ id: g.id, proj: projectGame(g) }));
  const strong = scored.filter((s) => s.proj >= PROJ_THRESHOLD).length;
  const pickCount = Math.min(10, Math.max(2, strong - 1));
  scored.sort((a, b) =>
    b.proj - a.proj !== 0 ? b.proj - a.proj : a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
  return scored.slice(0, pickCount).map((s) => s.id);
}

function main(): void {
  const inputDir = process.env.MAKEFUN_INPUT_DIR || "/input";
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
  fs.mkdirSync(outputDir, { recursive: true });
  const inputs = fs
    .readdirSync(inputDir)
    .filter((f) => f.endsWith(".in"))
    .sort();
  for (const file of inputs) {
    const id = file.replace(/\.in$/, "");
    const snap = JSON.parse(fs.readFileSync(path.join(inputDir, file), "utf8")) as Snapshot;
    const ranked = rankSnapshot(snap);
    const out = JSON.stringify({ ranked });
    fs.writeFileSync(path.join(outputDir, id + ".out"), out + "\n");
    process.stdout.write(out + "\n");
  }
}

main();
