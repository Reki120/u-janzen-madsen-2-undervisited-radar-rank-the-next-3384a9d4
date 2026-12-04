// Undervisited Radar: rank the games likeliest to pass 100,000 visits in 30 days.
// Reads each /input/<id>.in snapshot and writes /output/<id>.out as {"ranked":[...]}.

import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

type Game = {
  id: string;
  visits: number;
  favorites: number;
  avg_session_min: number;
  days_since_release: number;
  daily_visits: number[];
};

const W: number[] = [];
for (let i = 1; i <= 10; i++) W.push(1 / Math.log2(i + 1));

function clamp(x: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, x));
}

// Log-linear regression of daily visits: slope, fitted log level at the end, R^2.
function regress(vals: number[]): { slope: number; fit: number; r2: number } {
  const n = vals.length;
  if (n === 0) return { slope: 0, fit: 0, r2: 0 };
  if (n < 3) return { slope: 0, fit: Math.log(vals[n - 1] + 1), r2: 0 };
  let mx = 0;
  let my = 0;
  const ys: number[] = [];
  for (let i = 0; i < n; i++) {
    ys.push(Math.log(vals[i] + 1));
    mx += i;
    my += ys[i];
  }
  mx /= n;
  my /= n;
  let den = 0;
  let num = 0;
  for (let i = 0; i < n; i++) {
    den += (i - mx) * (i - mx);
    num += (i - mx) * (ys[i] - my);
  }
  const slope = den > 0 ? num / den : 0;
  const fit = my + slope * (n - 1 - mx);
  let ss = 0;
  let tt = 0;
  for (let i = 0; i < n; i++) {
    const pred = my + slope * (i - mx);
    ss += (ys[i] - pred) * (ys[i] - pred);
    tt += (ys[i] - my) * (ys[i] - my);
  }
  const r2 = tt > 0 ? clamp(1 - ss / tt, 0, 1) : 0;
  return { slope, fit, r2 };
}

function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// Platform drift: the median daily log-growth of established games (>= 25,000 visits).
// It identifies the kind of week: viral weeks drift up, empty weeks drift down hardest.
function platformDrift(games: Game[]): number {
  const slopes: number[] = [];
  for (const g of games) {
    if (g.visits >= 25000 && g.daily_visits.length >= 3) {
      slopes.push(regress(g.daily_visits).slope);
    }
  }
  return median(slopes);
}

function breakoutProbability(g: Game, drift: number): number {
  const y = g.daily_visits;
  const age = g.days_since_release;
  const act = age < 14 ? y.slice(Math.max(0, y.length - age)) : y.slice();
  if (act.length === 0) return 0;
  const { slope, fit, r2 } = regress(act);
  const last3 = act.slice(-3);
  const geoMean = Math.exp(last3.reduce((a, v) => a + Math.log(v + 1), 0) / last3.length) - 1;
  const level = Math.max(1, 0.5 * (Math.exp(fit) - 1) + 0.5 * geoMean);

  const favRatio = g.favorites / Math.max(1, g.visits);
  const quality =
    0.5 * clamp((favRatio - 0.025) / 0.07, 0, 1) +
    0.5 * clamp((g.avg_session_min - 7) / 20, 0, 1);

  // Effective growth: shrink the fitted slope by fit quality so noise does not extrapolate.
  let growth = slope * (0.35 + 0.65 * r2);
  const peak = Math.max(...y);
  const share = peak / Math.max(1, y.reduce((a, v) => a + v, 0));
  const last = y[y.length - 1];
  let launchBonus = 0;
  if (age <= 5) {
    // Young launches in the sweet band keep growing; very hot launches are spikes that fade.
    if (level >= 120 && level <= 1700) growth = Math.max(growth, 0.11 * (0.6 + 0.4 * quality));
    if (level > 1700) growth = Math.min(growth, 0);
    if (level >= 700 && level <= 1700) launchBonus = 0.5;
    if (Math.max(...act) > 1700) launchBonus = -1.2;
  }
  if (share > 0.3 && last < 0.55 * peak && age > 5) growth = Math.min(growth, -0.03);
  growth = clamp(growth, -0.08, 0.3);

  // Project 30 days: growth persists for D days (longer for higher staying power), then decays.
  const D = 3 + 22 * quality;
  let proj = 0;
  for (let t = 1; t <= 30; t++) {
    if (growth >= 0) proj += level * Math.exp(growth * Math.min(t, D)) * Math.exp(-0.02 * Math.max(0, t - D));
    else proj += level * Math.exp(growth * t);
  }
  const need = Math.max(1, 100000 - g.visits);
  const z = 3.0 * Math.log(proj / need) + 0.8 * (quality - 0.5) - 0.4 + 120 * drift + launchBonus;
  return 1 / (1 + Math.exp(-z));
}

function rankGames(games: Game[]): string[] {
  const drift = platformDrift(games);
  const cand: { p: number; id: string }[] = [];
  for (const g of games) {
    if (g.visits < 25000) cand.push({ p: breakoutProbability(g, drift), id: g.id });
  }
  cand.sort((a, b) => b.p - a.p || (a.id < b.id ? -1 : 1));
  const sumP = cand.reduce((a, c) => a + c.p, 0);
  // A week drifting down hard with little total breakout probability is an empty week.
  if (drift < -0.016 && sumP < 2) return [];
  // Choose the list length that maximises the expected score under the estimated breakout count.
  const tHat = clamp(Math.round(sumP), 0, 10);
  let bestL = 0;
  let bestE = 0;
  for (let L = 1; L <= Math.min(10, cand.length); L++) {
    const den = W.slice(0, Math.max(L, tHat)).reduce((a, v) => a + v, 0);
    let e = 0;
    for (let i = 0; i < L; i++) e += W[i] * cand[i].p;
    e /= den > 0 ? den : 1;
    if (e > bestE) {
      bestE = e;
      bestL = L;
    }
  }
  if (bestE < 0.06) return [];
  return cand.slice(0, bestL).map((c) => c.id);
}

function parseGames(raw: string): Game[] {
  const data = JSON.parse(raw.replace(/^﻿/, ""));
  const games: Game[] = [];
  if (!data || !Array.isArray(data.games)) return games;
  for (const g of data.games) {
    if (!g || typeof g.id !== "string") continue;
    const visits = Number(g.visits);
    if (!Number.isFinite(visits)) continue;
    const daily: number[] = Array.isArray(g.daily_visits)
      ? g.daily_visits.map((v: unknown) => {
          const n = Number(v);
          return Number.isFinite(n) && n > 0 ? n : 0;
        })
      : [];
    games.push({
      id: g.id,
      visits,
      favorites: Number.isFinite(Number(g.favorites)) ? Number(g.favorites) : 0,
      avg_session_min: Number.isFinite(Number(g.avg_session_min)) ? Number(g.avg_session_min) : 0,
      days_since_release: Number.isFinite(Number(g.days_since_release)) ? Math.max(1, Math.floor(Number(g.days_since_release))) : 14,
      daily_visits: daily,
    });
  }
  return games;
}

function main(): void {
  // The grader mounts the case at /input and collects /output; local process
  // runs place input/ and output/ beside the working directory instead.
  const pairs: [string, string][] = [];
  if (process.env.MAKEFUN_INPUT_DIR && process.env.MAKEFUN_OUTPUT_DIR) {
    pairs.push([process.env.MAKEFUN_INPUT_DIR, process.env.MAKEFUN_OUTPUT_DIR]);
  }
  pairs.push(["/input", "/output"], ["input", "output"]);
  let inDir = "";
  let outDir = "";
  let files: string[] = [];
  for (const [iDir, oDir] of pairs) {
    try {
      const found = readdirSync(iDir).filter((f) => f.endsWith(".in"));
      if (found.length > 0) {
        inDir = iDir;
        outDir = oDir;
        files = found;
        break;
      }
    } catch {
      // try the next location
    }
  }
  if (files.length === 0) return;
  try {
    mkdirSync(outDir, { recursive: true });
  } catch {
    // output directory may already exist or be provided by the grader
  }
  for (const file of files) {
    const id = file.slice(0, -3);
    let ranked: string[] = [];
    try {
      ranked = rankGames(parseGames(readFileSync(join(inDir, file), "utf8")));
    } catch {
      ranked = [];
    }
    try {
      writeFileSync(join(outDir, `${id}.out`), JSON.stringify({ ranked }));
    } catch {
      // nothing else can be done for this case
    }
  }
}

main();
