import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/session";
import { listEvents } from "@/lib/data";
import { listRecord, unlinkedLongRides, type RecordEntry } from "@/lib/record/service";
import { GRADES, predictionForDistance, type Grade } from "@/lib/record/snapshot";
import { SubmitButton } from "@/components/submit-button";
import { Card, GradeBadge, ScoreRing, Stat, formatDay, formatDuration } from "@/components/ui";
import { formatHours, type Band } from "@/lib/readiness/engine";
import {
  addRideToRecord,
  confirmParticipation,
  dismissParticipation,
  importStravaHistory,
  rescanRecord,
} from "@/app/actions";

// The history import runs as a server action on this page and can take a while.
export const maxDuration = 300;

const MESSAGES: Record<string, string> = {
  no_strava: "Connect Strava first to import your history.",
  import_failed: "The Strava import failed part way. Try again in a few minutes.",
  pick_both: "Choose both a ride and an event route.",
};

export default async function RecordPage({
  searchParams,
}: {
  searchParams: Promise<{ imported?: string; found?: string; error?: string }>;
}) {
  const user = await currentUser();
  if (!user) redirect("/");
  const q = await searchParams;
  const [entries, rides, events] = await Promise.all([
    listRecord(user.id),
    unlinkedLongRides(user.id),
    listEvents(),
  ]);
  const confirmed = entries.filter((e) => e.p.status === "confirmed");
  const suggested = entries.filter((e) => e.p.status === "suggested");

  const km = confirmed.reduce((a, e) => a + e.activity.distanceM / 1000, 0);
  const climb = confirmed.reduce((a, e) => a + e.activity.elevationGainM, 0);
  const countries = new Set(confirmed.map((e) => e.event.country)).size;
  const byYear = new Map<number, RecordEntry[]>();
  for (const e of confirmed) {
    const y = e.activity.startAt.getUTCFullYear();
    byYear.set(y, [...(byYear.get(y) ?? []), e]);
  }

  const flash =
    q.error
      ? MESSAGES[q.error]
      : q.imported != null
        ? `History imported. ${q.imported === "0" ? "No new event rides found." : `Found ${q.imported} ride${q.imported === "1" ? "" : "s"} that look like events.`}`
        : q.found != null
          ? q.found === "0"
            ? "No new event rides found."
            : `Found ${q.found} new ride${q.found === "1" ? "" : "s"} that look like events.`
          : null;

  return (
    <div className="space-y-10">
      <section>
        <h1 className="text-2xl font-semibold tracking-tight">Your palmarès</h1>
        <p className="mt-1 text-sm text-black/60">
          Every event you have ridden, with how ready you were going in and how the day went against your own prediction.
        </p>
        {flash && <p className="mt-4 rounded-lg border border-black/10 bg-white px-3 py-2 text-sm">{flash}</p>}
        <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Events" value={String(confirmed.length)} />
          <Stat label="Distance" value={`${Math.round(km).toLocaleString("en-GB")} km`} />
          <Stat label="Climbing" value={`${Math.round(climb).toLocaleString("en-GB")} m`} />
          <Stat label="Countries" value={String(countries)} />
        </div>
      </section>

      {suggested.length > 0 && (
        <section>
          <h2 className="text-lg font-semibold">Is this you?</h2>
          <p className="mt-1 text-sm text-black/60">These rides match an event&apos;s location, time of year and distance. Confirm to add them to your record.</p>
          <div className="mt-3 space-y-3">
            {suggested.map((e) => (
              <Card key={e.p.id} className="flex flex-wrap items-center gap-4">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{e.event.name} <span className="font-normal text-black/60">· {e.p.routeName}</span></p>
                  <p className="text-sm text-black/60">
                    {formatDay(e.activity.startAt)} · &ldquo;{e.activity.name}&rdquo; · {Math.round(e.activity.distanceM / 1000)} km in {formatDuration(e.activity.movingTimeS)}
                  </p>
                </div>
                <form action={confirmParticipation}>
                  <input type="hidden" name="id" value={e.p.id} />
                  <SubmitButton variant="primary" pending="Adding">Add to record</SubmitButton>
                </form>
                <form action={dismissParticipation}>
                  <input type="hidden" name="id" value={e.p.id} />
                  <SubmitButton pending="Removing">Not this</SubmitButton>
                </form>
              </Card>
            ))}
          </div>
        </section>
      )}

      <section className="space-y-6">
        {confirmed.length === 0 && (
          <Card className="text-sm text-black/60">
            Nothing in your record yet.{" "}
            {user.stravaAthleteId
              ? "Import your Strava history below and we will look for events you have ridden, or add one by hand."
              : "Connect Strava to find events you have ridden, or add one by hand below."}
          </Card>
        )}
        {[...byYear.entries()].map(([year, list]) => (
          <div key={year}>
            <h2 className="text-lg font-semibold">{year}</h2>
            <div className="mt-3 space-y-3">
              {list.map((e) => <EntryCard key={e.p.id} e={e} />)}
            </div>
          </div>
        ))}
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        <Card>
          <h2 className="font-semibold">Find past events</h2>
          <p className="mt-1 text-sm text-black/60">
            {user.stravaAthleteId
              ? "Pulls up to five years of rides from Strava, then looks for events among them. Takes up to a minute."
              : "Look through your rides for events in the catalogue."}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {user.stravaAthleteId && (
              <form action={importStravaHistory} className="flex flex-wrap items-center">
                <SubmitButton variant="primary" pending="Importing from Strava" note="Fetching up to five years of rides. This can take a minute; keep this page open.">
                  Import Strava history
                </SubmitButton>
              </form>
            )}
            <form action={rescanRecord} className="flex flex-wrap items-center">
              <SubmitButton pending="Scanning">Rescan rides</SubmitButton>
            </form>
          </div>
        </Card>
        <Card>
          <h2 className="font-semibold">Add a ride by hand</h2>
          <p className="mt-1 text-sm text-black/60">For events we did not spot, or a ride matched to the wrong route.</p>
          <form action={addRideToRecord} className="mt-3 space-y-2">
            <select name="activityId" required defaultValue="" className="w-full rounded-md border border-black/20 bg-white px-3 py-2 text-sm">
              <option value="" disabled>Choose a ride (outdoor, over 60 km)</option>
              {rides.map((a) => (
                <option key={a.id} value={a.id}>
                  {formatDay(a.startAt)} · {a.name.slice(0, 40)} · {Math.round(a.distanceM / 1000)} km
                </option>
              ))}
            </select>
            <select name="routeId" required defaultValue="" className="w-full rounded-md border border-black/20 bg-white px-3 py-2 text-sm">
              <option value="" disabled>Choose the event route</option>
              {events.filter((e) => e.routes.length).map((e) => (
                <optgroup key={e.id} label={e.name}>
                  {e.routes.map((r) => <option key={r.id} value={r.id}>{r.name} ({Math.round(r.distanceKm)} km)</option>)}
                </optgroup>
              ))}
            </select>
            <SubmitButton pending="Adding" disabled={rides.length === 0}>Add to record</SubmitButton>
          </form>
        </Card>
      </section>
    </div>
  );
}

function EntryCard({ e }: { e: RecordEntry }) {
  const s = e.p.snapshot;
  const actualH = e.activity.movingTimeS / 3600;
  return (
    <Link href={`/record/${e.p.id}`} className="flex flex-wrap items-center gap-4 rounded-xl border border-black/10 bg-white p-5 transition hover:border-accent/50 hover:shadow-sm">
      <GradeBadge grade={e.p.grade} />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{e.event.name} <span className="font-normal text-black/60">· {e.p.routeName}</span></p>
        <p className="text-sm text-black/60">
          {formatDay(e.activity.startAt)} · {Math.round(e.activity.distanceM / 1000)} km · {Math.round(e.activity.elevationGainM).toLocaleString("en-GB")} m
        </p>
        <p className="mt-1 text-sm">
          {formatDuration(e.activity.movingTimeS)} moving
          {s.predictedMovingH != null && (
            <span className="text-black/60">
              {" "}· predicted {formatHours(predictionForDistance(s.predictedMovingH, e.p.routeDistanceKm, e.activity.distanceM / 1000))}
              {e.p.grade && ` · ${GRADES[e.p.grade as Grade]}`}
            </span>
          )}
          {s.predictedMovingH == null && actualH > 0 && <span className="text-black/60"> · no prediction possible</span>}
        </p>
      </div>
      <div className="text-center">
        <ScoreRing score={s.score} band={s.band as Band} size={52} />
        <p className="mt-1 text-[11px] text-black/50">Ready going in</p>
      </div>
    </Link>
  );
}
