import Link from "next/link";
import { redirect } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { currentUser } from "@/lib/session";
import { riderContext } from "@/lib/data";
import { decodePolyline } from "@/lib/atlas/polyline";
import { RideSim } from "@/components/ride-sim";
import { formatDay } from "@/components/ui";

export const metadata = { title: "Ride a route" };

export default async function RidePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await currentUser();
  if (!user) redirect("/");
  const q = await searchParams;
  const ctx = await riderContext(user);

  // Only the rider's own rides, and only those with a recorded line on the map.
  const rides = await db
    .select({ id: schema.activities.id, name: schema.activities.name, startAt: schema.activities.startAt, distanceM: schema.activities.distanceM, elevationGainM: schema.activities.elevationGainM, polyline: schema.activityTracks.polyline })
    .from(schema.activities)
    .innerJoin(schema.activityTracks, eq(schema.activityTracks.activityId, schema.activities.id))
    .where(and(eq(schema.activities.userId, user.id), eq(schema.activities.isVirtual, false)))
    .orderBy(desc(schema.activities.startAt))
    .limit(60);
  const chosen = q.activity ? rides.find((r) => r.id === q.activity) : undefined;
  const initial = chosen ? { name: chosen.name ?? "Your ride", points: decodePolyline(chosen.polyline) } : null;

  const ftp = ctx.metrics.ftpWatts;
  const defaultWatts = ftp ? Math.round((ftp * 0.7) / 5) * 5 : 160;
  const riderKg = user.weightKg ?? 75;

  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-3xl font-black tracking-tight">Ride a route</h1>
        <p className="mt-2 max-w-2xl text-muted">
          Open a GPX or FIT file, or pick one of your own rides, and travel it over real terrain at the pace your power would give you. This is an early trial: it plays the
          route back, it does not yet talk to a turbo trainer.
        </p>
      </header>

      <RideSim initial={initial} defaultWatts={defaultWatts} riderKg={riderKg} />

      {rides.length > 0 && (
        <section>
          <h2 className="text-xl font-black tracking-tight">Or one of your rides</h2>
          <ul className="mt-3 divide-y-2 divide-paper rounded-md bg-white">
            {rides.slice(0, 20).map((r) => (
              <li key={r.id}>
                <Link href={`/ride?activity=${r.id}`} className={`flex flex-wrap items-baseline justify-between gap-x-4 px-4 py-2.5 hover:bg-accent-soft ${chosen?.id === r.id ? "bg-accent-soft" : ""}`}>
                  <span className="font-bold">{r.name ?? "Ride"}</span>
                  <span className="text-sm text-muted">
                    {formatDay(r.startAt)}, {Math.round(r.distanceM / 1000)} km, {Math.round(r.elevationGainM).toLocaleString("en-GB")} m
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
