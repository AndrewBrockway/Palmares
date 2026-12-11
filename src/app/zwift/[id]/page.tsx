import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { currentUser } from "@/lib/session";
import { riderContext } from "@/lib/data";
import { buildWorkout, type Workout } from "@/lib/zwift/workout";
import { powerFor, readOptions, rideFor, WORKOUT_LENGTHS } from "@/lib/zwift/service";
import { Card, Stat, formatDay, formatDuration } from "@/components/ui";

const n = (v: number) => Math.round(v).toLocaleString("en-GB");

// Zwift's own zone colours, so the preview looks like the workout will in the game.
const ZONES: [number, string, string][] = [
  [0.6, "#7f7f7f", "Recovery"],
  [0.76, "#338cff", "Endurance"],
  [0.9, "#59bf59", "Tempo"],
  [1.05, "#ffcc3f", "Threshold"],
  [1.19, "#ff6639", "VO2 max"],
  [9, "#ff330c", "Anaerobic"],
];
const zone = (p: number) => ZONES.find(([max]) => p < max)!;

function Profile({ w }: { w: Workout }) {
  const width = 1000;
  const height = 200;
  const top = 1.5;
  const sx = width / w.totalS;
  const y = (p: number) => height - (Math.min(p, top) / top) * height;
  const first = w.blocks[0]?.power ?? 0.6;
  // Lay the parts out left to right: each starts where the one before ended.
  const parts = [
    ...(w.warmupS ? [{ s: w.warmupS, from: 0.45, to: Math.min(0.75, Math.max(0.5, first)), ramp: true }] : []),
    ...w.blocks.map((b) => ({ s: b.durationS, from: b.power, to: b.power, ramp: false })),
    ...(w.cooldownS ? [{ s: w.cooldownS, from: 0.6, to: 0.4, ramp: true }] : []),
  ];
  const starts = parts.reduce<number[]>((acc, p, i) => [...acc, i ? acc[i - 1] + parts[i - 1].s * sx : 0], []);
  return (
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="h-48 w-full rounded-lg bg-black/[0.04]" role="img" aria-label="Workout power profile">
      {parts.map((p, i) => {
        const x0 = starts[i];
        const x1 = x0 + Math.max(0.5, p.s * sx - (p.ramp ? 0 : 0.5));
        return (
          <polygon key={i} points={`${x0},${height} ${x0},${y(p.from)} ${x1},${y(p.to)} ${x1},${height}`} fill={p.ramp ? "#7f7f7f" : zone(p.from)[1]}>
            <title>{p.ramp ? `${formatDuration(p.s)} ramp` : `${formatDuration(p.s)} at ${Math.round(p.from * 100)}% of FTP`}</title>
          </polygon>
        );
      })}
      <line x1={0} x2={width} y1={y(1)} y2={y(1)} stroke="#1c1b18" strokeDasharray="4 4" strokeWidth={1} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export default async function WorkoutPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ mode?: string; minutes?: string }>;
}) {
  const user = await currentUser();
  if (!user) redirect("/");
  const ride = await rideFor(user.id, (await params).id);
  if (!ride) notFound();
  const opts = readOptions(await searchParams);
  const ctx = await riderContext(user);
  const ftp = ctx.metrics.ftpWatts;
  const power = ftp ? await powerFor(ride, user.weightKg) : null;
  const workout = power?.ok && ftp ? buildWorkout(power.watts, ftp, opts) : null;
  const shorter = ride.movingTimeS > opts.minutes * 60;
  const query = `mode=${opts.mode}&minutes=${opts.minutes}`;
  const choice = (mode: string, label: string, hint: string) => (
    <label className={`flex cursor-pointer gap-3 rounded-lg border p-3 text-sm ${opts.mode === mode ? "border-accent bg-accent-soft" : "border-black/15 bg-white"}`}>
      <input type="radio" name="mode" value={mode} defaultChecked={opts.mode === mode} className="mt-1" />
      <span>
        <span className="font-medium">{label}</span>
        <span className="block text-black/60">{hint}</span>
      </span>
    </label>
  );

  return (
    <div className="space-y-6">
      <div>
        <Link href="/zwift" className="text-sm text-black/50 hover:underline">Ride it again on Zwift</Link>
        <h1 className="mt-1 text-4xl tracking-tight md:text-5xl">{ride.name}</h1>
        <p className="mt-1 text-black/65">
          {formatDay(ride.startAt)}, {n(ride.distanceM / 1000)} km, {n(ride.elevationGainM)} m, {formatDuration(ride.movingTimeS)} moving
          {ride.source === "strava" && (
            <>
              {", "}
              <a href={`https://www.strava.com/activities/${ride.externalId}`} target="_blank" rel="noopener noreferrer" className="font-bold text-[#FC5200] underline">View on Strava</a>
            </>
          )}
        </p>
      </div>

      <form className="space-y-3">
        <div className="grid gap-3 md:grid-cols-3">
          {choice("hardest", "The hardest part", "A real, unedited stretch of the ride: the block where you worked most.")}
          {choice("scaled", "The whole ride, squeezed", "Every effort in order, each shortened to fit the time you have.")}
          {choice("full", "The whole ride", `All ${formatDuration(ride.movingTimeS)} of it, as ridden.`)}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label>
            Session length{" "}
            <select name="minutes" defaultValue={opts.minutes} className="ml-1 rounded-md border border-black/20 bg-white px-2 py-1.5">
              {WORKOUT_LENGTHS.map((m) => <option key={m} value={m}>{m} minutes</option>)}
            </select>
          </label>
          <button className="rounded-md border border-black/15 px-3 py-1.5 font-medium hover:bg-black/5">Update preview</button>
          <span className="text-black/50">Length applies to the first two choices, plus 10 minutes of warm-up and cool-down.</span>
        </div>
      </form>

      {!ftp && (
        <Card className="text-sm">
          Workouts are set against your FTP, and we do not have one for you. Add it in <Link href="/settings" className="underline">settings</Link>, then come back.
        </Card>
      )}
      {power && !power.ok && <Card className="text-sm">{power.reason}</Card>}
      {power?.ok && !workout && <Card className="text-sm">This ride is too short to make a workout from. Pick one of 20 minutes or more.</Card>}

      {workout && power?.ok && (
        <>
          <Profile w={workout} />
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-black/60">
            {ZONES.map(([, colour, label]) => (
              <span key={label} className="flex items-center gap-1"><i className="inline-block h-3 w-3 rounded-sm" style={{ background: colour }} />{label}</span>
            ))}
            <span className="ml-auto">Dashed line: your FTP of {ftp} W</span>
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Length" value={formatDuration(workout.totalS)} hint={`${workout.blocks.length} blocks`} />
            <Stat label="Intensity" value={`${Math.round(workout.intensity * 100)}%`} hint="Of FTP, weighted to the hard parts" />
            <Stat label="Training stress" value={String(workout.stress)} hint="100 is an hour flat out" />
            <Stat
              label="Taken from"
              value={opts.mode === "hardest" && shorter ? `${formatDuration(workout.sourceFromS)} in` : "Whole ride"}
              hint={opts.mode === "hardest" && shorter ? `To ${formatDuration(workout.sourceToS)} of moving time` : opts.mode === "scaled" && shorter ? "Efforts shortened to fit" : "As ridden"}
            />
          </div>
          <p className="text-sm text-black/60">
            {power.source === "meter" && "Built from your power meter recording."}
            {power.source === "estimate" && "This ride had no power meter, so power is estimated from your speed and the gradient. Expect it to be rougher, especially on descents and in wind."}
            {power.source === "demo" && "Demo rides have no recording behind them, so this profile is made up to show how the feature works."}
          </p>

          <Card>
            <a href={`/zwift/${ride.id}/download?${query}`} className="inline-block rounded border-2 border-ink bg-ink px-4 py-2 text-sm font-bold text-white hover:bg-sign hover:text-ink">Download workout file</a>
            <h2 className="mt-5 font-semibold">Getting it into Zwift</h2>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-black/70">
              <li>On a Mac or PC, put the file in <span className=" text-xs">Documents/Zwift/Workouts/</span> and then the folder named with your Zwift ID number.</li>
              <li>Restart Zwift. The workout appears under Workouts, in Custom Workouts.</li>
              <li>On a phone, tablet or Apple TV, add the file on a computer first. Zwift then syncs custom workouts to your other devices.</li>
            </ol>
            <p className="mt-3 text-xs text-black/50">
              Zwift changes where things live from time to time; its own help pages on custom workouts are the authority. The same file also opens in most other training apps that read the .zwo format.
            </p>
          </Card>
        </>
      )}
    </div>
  );
}
