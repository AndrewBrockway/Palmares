import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/session";
import { entryStatus, listEvents, riderContext, isUpcoming, type ActivityRow } from "@/lib/data";
import { listRecord } from "@/lib/record/service";
import { demandEffortKm, effortKm, rideStress } from "@/lib/readiness/engine";
import { hasRecording } from "@/lib/zwift/service";
import { Card, formatDay, formatDuration } from "@/components/ui";

const n = (v: number) => Math.round(v).toLocaleString("en-GB");
const km = (a: ActivityRow) => a.distanceM / 1000;
const maxBy = <T,>(xs: T[], f: (x: T) => number) => xs.reduce<T | undefined>((b, x) => (b === undefined || f(x) > f(b) ? x : b), undefined);
const PAGE = 40;

const SORTS = { recent: "Most recent", longest: "Longest", hilliest: "Most climbing", hardest: "Hardest" } as const;
const select = "rounded-md border border-black/20 bg-white px-2 py-1.5 text-sm";

function RideFacts({ a }: { a: ActivityRow }) {
  return (
    <>
      {formatDay(a.startAt)}, {n(km(a))} km, {n(a.elevationGainM)} m, {formatDuration(a.movingTimeS)}
      {a.isVirtual ? ", indoors" : ""}
    </>
  );
}

export default async function ZwiftPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await currentUser();
  if (!user) redirect("/");
  const q = await searchParams;
  const ctx = await riderContext(user);
  const ftp = ctx.metrics.ftpWatts;
  const all = ctx.activities.filter(hasRecording);
  const uploads = ctx.activities.filter((a) => a.source === "upload").length;
  const years = [...new Set(all.map((a) => a.startAt.getUTCFullYear()))].sort((a, b) => b - a);

  // Suggestions: rides worth riding again, each for a stated reason.
  const yearAgo = ctx.now.getTime() - 365 * 86_400_000;
  const recent = all.filter((a) => a.startAt.getTime() > yearAgo);
  const outdoor = recent.filter((a) => !a.isVirtual);
  const [record, events, entries] = await Promise.all([listRecord(user.id, ["confirmed"]), listEvents(user.id), entryStatus(user.id)]);
  const picks: { ride: ActivityRow; why: string }[] = [];
  const add = (ride: ActivityRow | undefined, why: string) => {
    if (ride && !picks.some((p) => p.ride.id === ride.id)) picks.push({ ride, why });
  };
  const target = events
    .filter((e) => isUpcoming(e, ctx.now))
    .flatMap((e) => e.routes.filter((r) => entries.has(r.id)).map((r) => ({ e, r })))[0];
  if (target) {
    const want = demandEffortKm({ distanceKm: target.r.distanceKm, elevationM: target.r.elevationM, cutoffHours: null, surfaceFactor: target.r.surfaceFactor });
    const closest = maxBy(outdoor, (a) => -Math.abs(effortKm(km(a), a.elevationGainM) - want));
    add(closest, `The closest you have ridden to ${target.e.name}. Use it as a rehearsal.`);
  }
  for (const r of record.slice(0, 2)) {
    add(all.find((a) => a.id === r.activity.id), `Your ${r.event.name}. Ride it again without leaving the house.`);
  }
  add(maxBy(outdoor, (a) => a.elevationGainM), "Your biggest climbing day of the last year.");
  add(maxBy(recent, (a) => rideStress(a, ftp)), "Your hardest ride of the last year by training stress.");
  add(maxBy(outdoor, (a) => a.distanceM), "Your longest ride of the last year.");

  // Filters
  const text = (q.q ?? "").trim().toLowerCase();
  const minKm = Number(q.km) || 0;
  const minClimb = Number(q.climb) || 0;
  const sort = (q.sort ?? "recent") as keyof typeof SORTS;
  const eventIds = new Set(record.map((r) => r.activity.id));
  let rides = all.filter(
    (a) =>
      (!text || a.name.toLowerCase().includes(text)) &&
      (!q.year || a.startAt.getUTCFullYear() === Number(q.year)) &&
      (q.where === "outdoor" ? !a.isVirtual : q.where === "indoor" ? a.isVirtual : q.where === "events" ? eventIds.has(a.id) : true) &&
      km(a) >= minKm &&
      a.elevationGainM >= minClimb &&
      (q.power !== "meter" || a.hasPowerMeter),
  );
  if (sort === "longest") rides = [...rides].sort((a, b) => b.distanceM - a.distanceM);
  if (sort === "hilliest") rides = [...rides].sort((a, b) => b.elevationGainM - a.elevationGainM);
  if (sort === "hardest") rides = [...rides].sort((a, b) => rideStress(b, ftp) - rideStress(a, ftp));
  const filtered = Boolean(text || q.year || q.where || minKm || minClimb || q.power || (q.sort && q.sort !== "recent"));

  return (
    <div className="space-y-8">
      <section>
        <h1 className="text-2xl font-semibold tracking-tight">Ride it again on Zwift</h1>
        <p className="mt-1 max-w-2xl text-sm text-black/60">
          Pick a ride you have done and we turn its efforts into a Zwift workout: the same climbs and surges, as power targets scaled to your FTP.
          Zwift cannot load real roads, so this recreates how the ride felt, not how it looked.
        </p>
        {!ftp && (
          <p className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm">
            Workouts are set against your FTP, and we do not have one for you. Add it in <Link href="/settings" className="underline">settings</Link> first.
          </p>
        )}
      </section>

      {picks.length > 0 && (
        <section>
          <h2 className="text-lg font-semibold">Suggested</h2>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            {picks.slice(0, 4).map(({ ride, why }) => (
              <Link key={ride.id} href={`/zwift/${ride.id}`} className="block rounded-xl border border-black/10 bg-white p-5 transition hover:border-accent/50 hover:shadow-sm">
                <p className="text-sm text-accent">{why}</p>
                <p className="mt-1 font-semibold">{ride.name}</p>
                <p className="text-sm text-black/60"><RideFacts a={ride} /></p>
              </Link>
            ))}
          </div>
        </section>
      )}

      <section>
        <h2 className="text-lg font-semibold">All rides</h2>
        <form className="mt-3 flex flex-wrap items-end gap-2" role="search">
          <label className="text-xs text-black/60">Name
            <input name="q" defaultValue={q.q ?? ""} placeholder="Search ride names" className={`${select} mt-1 block w-48`} />
          </label>
          <label className="text-xs text-black/60">Year
            <select name="year" defaultValue={q.year ?? ""} className={`${select} mt-1 block`}>
              <option value="">Any</option>
              {years.map((y) => <option key={y}>{y}</option>)}
            </select>
          </label>
          <label className="text-xs text-black/60">Type
            <select name="where" defaultValue={q.where ?? ""} className={`${select} mt-1 block`}>
              <option value="">All rides</option>
              <option value="outdoor">Outdoor</option>
              <option value="indoor">Indoor</option>
              <option value="events">Events in my palmarès</option>
            </select>
          </label>
          <label className="text-xs text-black/60">Distance
            <select name="km" defaultValue={q.km ?? ""} className={`${select} mt-1 block`}>
              <option value="">Any</option>
              {[50, 100, 160, 200].map((v) => <option key={v} value={v}>{v} km or more</option>)}
            </select>
          </label>
          <label className="text-xs text-black/60">Climbing
            <select name="climb" defaultValue={q.climb ?? ""} className={`${select} mt-1 block`}>
              <option value="">Any</option>
              {[500, 1000, 2000, 3000].map((v) => <option key={v} value={v}>{n(v)} m or more</option>)}
            </select>
          </label>
          <label className="text-xs text-black/60">Power
            <select name="power" defaultValue={q.power ?? ""} className={`${select} mt-1 block`}>
              <option value="">Any</option>
              <option value="meter">Power meter only</option>
            </select>
          </label>
          <label className="text-xs text-black/60">Sort by
            <select name="sort" defaultValue={sort} className={`${select} mt-1 block`}>
              {Object.entries(SORTS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
          <button className="rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-white">Show rides</button>
          {filtered && <Link href="/zwift" className="px-2 py-1.5 text-sm underline">Clear</Link>}
        </form>

        <p className="mt-4 text-sm text-black/60">
          {rides.length === 0 ? "No rides match." : `${n(rides.length)} ride${rides.length === 1 ? "" : "s"}${rides.length > PAGE ? `, showing the first ${PAGE}. Narrow the filters to see others.` : "."}`}
        </p>
        {rides.length === 0 && (
          <Card className="mt-3 text-sm text-black/60">
            {all.length === 0 ? "No rides with a recording yet. Connect Strava or import your history from settings." : "Loosen a filter, or clear them all."}
          </Card>
        )}
        <ul className="mt-3 divide-y divide-black/5 rounded-xl border border-black/10 bg-white empty:hidden">
          {rides.slice(0, PAGE).map((a) => (
            <li key={a.id}>
              <Link href={`/zwift/${a.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm hover:bg-accent-soft">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{a.name}</span>
                  <span className="text-black/60"><RideFacts a={a} /></span>
                </span>
                <span className="text-xs text-black/50">{a.hasPowerMeter ? "Power meter" : "Power estimated"}</span>
                <span className="font-medium text-accent">Build workout</span>
              </Link>
            </li>
          ))}
        </ul>
        {uploads > 0 && (
          <p className="mt-3 text-xs text-black/50">
            {n(uploads)} rides from an uploaded file are not listed: they have no second-by-second recording to work from.
          </p>
        )}
      </section>
    </div>
  );
}
