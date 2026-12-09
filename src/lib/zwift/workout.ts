/**
 * Turns the power of a real ride into a structured workout Zwift can import (.zwo).
 * The ride is cut into blocks of steady power, each expressed as a fraction of FTP,
 * so the workout scales if the rider's FTP changes.
 */
export interface Block {
  durationS: number;
  /** Fraction of FTP, in steps of 0.05. */
  power: number;
}

export type Mode = "full" | "hardest" | "scaled";

export interface WorkoutOptions {
  mode: Mode;
  /** Length of the main set for the hardest and scaled modes. */
  minutes: number;
}

export interface Workout {
  blocks: Block[];
  warmupS: number;
  cooldownS: number;
  totalS: number;
  /** Intensity as a fraction of FTP, weighted towards the hard parts. */
  intensity: number;
  stress: number;
  /** Where in the ride the main set came from, in seconds of moving time. */
  sourceFromS: number;
  sourceToS: number;
}

export const WORKOUT = {
  smoothS: 30,
  maxBlocks: 120,
  minBlockS: 60,
  /** Neighbouring blocks within this much of each other are merged into one. */
  mergeSpan: 0.1,
  step: 0.05,
  minPower: 0.3,
  maxPower: 1.6,
  rampS: 300,
  minRideS: 20 * 60,
} as const;

/** Strava's stream format with key_by_type=true. Arrays line up by index. */
export interface Streams {
  time?: { data: number[] };
  watts?: { data: (number | null)[] };
  moving?: { data: boolean[] };
  velocity_smooth?: { data: number[] };
  grade_smooth?: { data: number[] };
}

/** Rough power from speed and gradient, for rides without a power meter. */
export function physicsWatts(speedMs: number, gradePct: number, totalKg: number): number {
  const rolling = 0.005;
  const gravity = totalKg * 9.81 * (gradePct / 100 + rolling) * speedMs;
  const air = 0.5 * 1.2 * 0.32 * speedMs ** 3;
  return Math.max(0, Math.min(900, (gravity + air) / 0.97));
}

/**
 * One power value per second of moving time. Uses the power meter when there is
 * one, otherwise an estimate from speed and gradient.
 */
export function secondsOfPower(s: Streams, totalKg: number): { watts: number[]; measured: boolean } | null {
  const time = s.time?.data;
  if (!time || time.length < 2) return null;
  const measured = (s.watts?.data.filter((w) => w != null && w > 0).length ?? 0) > time.length * 0.5;
  const v = s.velocity_smooth?.data;
  const g = s.grade_smooth?.data;
  if (!measured && (!v || !g)) return null;
  const watts: number[] = [];
  for (let i = 0; i < time.length - 1; i++) {
    if (s.moving && s.moving.data[i] === false) continue;
    const dt = time[i + 1] - time[i];
    if (dt <= 0 || dt > 30) continue; // a gap this long is a pause the device did not flag
    const w = measured ? (s.watts!.data[i] ?? 0) : physicsWatts(v![i], g![i], totalKg);
    for (let k = 0; k < dt; k++) watts.push(w);
  }
  return watts.length ? { watts, measured } : null;
}

function smooth(xs: number[], window: number): number[] {
  const out = new Array<number>(xs.length);
  const half = Math.floor(window / 2);
  let sum = 0;
  let count = 0;
  let lo = 0;
  let hi = -1;
  for (let i = 0; i < xs.length; i++) {
    while (hi < Math.min(xs.length - 1, i + half)) { sum += xs[++hi]; count++; }
    while (lo < i - half) { sum -= xs[lo++]; count--; }
    out[i] = sum / count;
  }
  return out;
}

/** Start of the stretch of the given length with the highest average power. */
function hardestStart(xs: number[], length: number): number {
  let sum = 0;
  for (let i = 0; i < length; i++) sum += xs[i];
  let best = sum;
  let at = 0;
  for (let i = length; i < xs.length; i++) {
    sum += xs[i] - xs[i - length];
    if (sum > best) { best = sum; at = i - length + 1; }
  }
  return at;
}

const quantise = (v: number) =>
  Math.round(Math.max(WORKOUT.minPower, Math.min(WORKOUT.maxPower, v)) / WORKOUT.step) * WORKOUT.step;
const r2 = (v: number) => Math.round(v * 100) / 100;

export function workoutStats(blocks: Block[]): { totalS: number; intensity: number; stress: number } {
  const totalS = blocks.reduce((a, b) => a + b.durationS, 0);
  if (!totalS) return { totalS: 0, intensity: 0, stress: 0 };
  const fourth = blocks.reduce((a, b) => a + b.power ** 4 * b.durationS, 0) / totalS;
  const intensity = fourth ** 0.25;
  return { totalS, intensity: r2(intensity), stress: Math.round((totalS / 3600) * intensity * intensity * 100) };
}

export function buildWorkout(watts: number[], ftp: number, opts: WorkoutOptions): Workout | null {
  if (watts.length < WORKOUT.minRideS || ftp <= 0) return null;
  const smoothed = smooth(watts, WORKOUT.smoothS);
  const wanted = Math.round(opts.minutes * 60);
  let from = 0;
  let to = smoothed.length;
  let scale = 1;
  if (opts.mode === "hardest" && wanted < smoothed.length) {
    from = hardestStart(smoothed, wanted);
    to = from + wanted;
  } else if (opts.mode === "scaled" && wanted < smoothed.length) {
    scale = wanted / smoothed.length;
  }
  const span = to - from;
  // Windows long enough that the workout stays readable and no block is a blip.
  const window = Math.max(
    Math.ceil(WORKOUT.minBlockS / scale / 10) * 10,
    Math.ceil(span / WORKOUT.maxBlocks / 30) * 30,
  );
  // Each run tracks the range of power it has absorbed, so a slow ramp is not flattened into one block.
  const runs: { durationS: number; work: number; lo: number; hi: number }[] = [];
  for (let i = from; i < to; i += window) {
    const end = Math.min(to, i + window);
    let sum = 0;
    for (let k = i; k < end; k++) sum += smoothed[k];
    const power = quantise(sum / (end - i) / ftp);
    const durationS = Math.max(5, Math.round(((end - i) * scale) / 5) * 5);
    const last = runs[runs.length - 1];
    if (last && Math.max(last.hi, power) - Math.min(last.lo, power) <= WORKOUT.mergeSpan + 1e-9) {
      last.durationS += durationS;
      last.work += power * durationS;
      last.lo = Math.min(last.lo, power);
      last.hi = Math.max(last.hi, power);
    } else runs.push({ durationS, work: power * durationS, lo: power, hi: power });
  }
  const blocks: Block[] = runs.map((r) => ({ durationS: r.durationS, power: r2(quantise(r.work / r.durationS)) }));
  // A slice or a squeezed ride starts cold, so it gets a ramp in and out. A full ride has its own.
  const ramps = opts.mode !== "full" && wanted < smoothed.length;
  const main = workoutStats(blocks);
  const rampS = ramps ? WORKOUT.rampS : 0;
  return {
    blocks,
    warmupS: rampS,
    cooldownS: rampS,
    totalS: main.totalS + rampS * 2,
    intensity: main.intensity,
    stress: main.stress + (ramps ? 8 : 0),
    sourceFromS: from,
    sourceToS: to,
  };
}

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function toZwo(name: string, description: string, w: Workout): string {
  const lines = [
    "<workout_file>",
    "  <author>Palmares</author>",
    `  <name>${xml(name)}</name>`,
    `  <description>${xml(description)}</description>`,
    "  <sportType>bike</sportType>",
    "  <tags/>",
    "  <workout>",
  ];
  const first = w.blocks[0]?.power ?? 0.6;
  if (w.warmupS) lines.push(`    <Warmup Duration="${w.warmupS}" PowerLow="0.45" PowerHigh="${r2(Math.min(0.75, Math.max(0.5, first)))}"/>`);
  for (const b of w.blocks) lines.push(`    <SteadyState Duration="${b.durationS}" Power="${b.power.toFixed(2)}"/>`);
  if (w.cooldownS) lines.push(`    <Cooldown Duration="${w.cooldownS}" PowerLow="0.60" PowerHigh="0.40"/>`);
  lines.push("  </workout>", "</workout_file>", "");
  return lines.join("\n");
}

/** A stand-in power trace for demo rides, which have no recording behind them. */
export function demoWatts(movingTimeS: number, avgWatts: number, seed: number): number[] {
  const out = new Array<number>(movingTimeS);
  const a = 400 + (seed % 300);
  const b = 1300 + (seed % 700);
  for (let i = 0; i < movingTimeS; i++) {
    const hills = Math.sin(i / a + seed) * 0.28 + Math.sin(i / b + seed * 2) * 0.22;
    const surge = Math.sin(i / 37 + seed) * 0.08;
    out[i] = Math.max(0, avgWatts * (1 + hills + surge));
  }
  return out;
}
