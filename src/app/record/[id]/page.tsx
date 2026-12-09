import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { currentUser } from "@/lib/session";
import { riderContext } from "@/lib/data";
import { listRecord } from "@/lib/record/service";
import { GRADES, predictionForDistance, type Grade } from "@/lib/record/snapshot";
import { formatHours, type Band } from "@/lib/readiness/engine";
import { Bar, BandLabel, Card, GradeBadge, ScoreRing, formatDay, formatDuration } from "@/components/ui";
import { confirmParticipation, dismissParticipation } from "@/app/actions";

function Row({ label, then, now, note }: { label: string; then: string; now: string; note?: string }) {
  return (
    <tr className="border-t border-black/5">
      <td className="py-2 text-black/60">{label}</td>
      <td className="py-2 font-mono">{then}</td>
      <td className="py-2 font-mono">{now}</td>
      {note !== undefined && <td className="py-2 text-xs text-black/50">{note}</td>}
    </tr>
  );
}

export default async function RecordEntryPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/");
  const { id } = await params;
  const e = (await listRecord(user.id)).find((x) => x.p.id === id);
  if (!e) notFound();
  const ctx = await riderContext(user);
  const s = e.p.snapshot;
  const a = e.activity;
  const km = a.distanceM / 1000;
  const predicted = s.predictedMovingH != null ? predictionForDistance(s.predictedMovingH, e.p.routeDistanceKm, km) : null;
  const deltaMin = predicted != null ? Math.round((a.movingTimeS / 3600 - predicted) * 60) : null;
  const np = a.hasPowerMeter ? (a.weightedAvgWatts ?? a.avgWatts) : null;
  const intensity = np && s.ftpWatts ? np / s.ftpWatts : null;
  const ctlChange = ctx.metrics.ctl - s.ctl;

  return (
    <div className="space-y-8">
      <div>
        <Link href="/record" className="text-sm text-black/50 hover:underline">Your palmarès</Link>
        <div className="mt-1 flex flex-wrap items-center gap-4">
          <GradeBadge grade={e.p.grade} size="lg" />
          <div>
            <h1 className="text-3xl font-semibold tracking-tight">{e.event.name}</h1>
            <p className="text-black/65">
              {e.p.routeName} · {formatDay(a.startAt)}
              {e.p.grade && ` · ${GRADES[e.p.grade as Grade]}`}
            </p>
          </div>
        </div>
        {e.p.status === "suggested" && (
          <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm">
            <span>This ride was matched automatically and is not in your record yet.</span>
            <form action={confirmParticipation}>
              <input type="hidden" name="id" value={e.p.id} />
              <button className="rounded-md bg-accent px-3 py-1 font-medium text-white">Add to record</button>
            </form>
            <form action={dismissParticipation}>
              <input type="hidden" name="id" value={e.p.id} />
              <button className="rounded-md border border-black/15 bg-white px-3 py-1">Not this</button>
            </form>
          </div>
        )}
      </div>

      <section className="grid gap-4 md:grid-cols-2">
        <Card>
          <h2 className="font-semibold">The day</h2>
          <table className="mt-3 w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-black/40">
                <th className="pb-1 font-normal" />
                <th className="pb-1 font-normal">Predicted</th>
                <th className="pb-1 font-normal">Actual</th>
              </tr>
            </thead>
            <tbody>
              <Row label="Moving" then={predicted != null ? formatHours(predicted) : "n/a"} now={formatDuration(a.movingTimeS)} />
              <Row
                label="Elapsed"
                then={s.predictedElapsedH != null && s.predictedMovingH ? formatHours((s.predictedElapsedH * (predicted ?? 0)) / s.predictedMovingH) : "n/a"}
                now={formatDuration(a.elapsedTimeS)}
              />
              <Row label="Distance" then={`${Math.round(e.p.routeDistanceKm)} km`} now={`${km.toFixed(1)} km`} />
              <Row label="Climbing" then={e.p.routeElevationM ? `${Math.round(e.p.routeElevationM)} m` : "as ridden"} now={`${Math.round(a.elevationGainM)} m`} />
            </tbody>
          </table>
          {deltaMin != null && (
            <p className="mt-3 text-sm">
              {Math.abs(deltaMin) <= 5
                ? "Right on your predicted time."
                : deltaMin < 0
                  ? `${formatDuration(-deltaMin * 60)} faster than predicted.`
                  : `${formatDuration(deltaMin * 60)} slower than predicted.`}
              {s.predictionConfidence && <span className="text-black/50"> Prediction confidence was {s.predictionConfidence}.</span>}
            </p>
          )}
          {(np || a.avgHeartRate) && (
            <p className="mt-2 text-sm text-black/60">
              {np && `${Math.round(np)} W ${a.weightedAvgWatts ? "normalised" : "average"}`}
              {intensity && ` (${Math.round(intensity * 100)}% of FTP)`}
              {np && a.avgHeartRate && " · "}
              {a.avgHeartRate && `${Math.round(a.avgHeartRate)} bpm average`}
            </p>
          )}
          {e.activity.source === "strava" && (
            <a href={`https://www.strava.com/activities/${e.activity.externalId}`} target="_blank" rel="noopener noreferrer" className="mt-3 inline-block text-sm font-medium text-[#fc4c02] underline">
              View on Strava
            </a>
          )}
        </Card>

        <Card>
          <div className="flex items-center gap-4">
            <ScoreRing score={s.score} band={s.band as Band} />
            <div>
              <h2 className="font-semibold">How ready you were</h2>
              <p className="text-sm"><BandLabel band={s.band as Band} /> <span className="text-black/50">on the eve, {formatDay(new Date(s.takenAt))}</span></p>
            </div>
          </div>
          <div className="mt-4 space-y-3">
            <Bar label="Endurance" value={s.components.endurance} />
            <Bar label="Climbing" value={s.components.climbing} />
            <Bar label="Fitness" value={s.components.fitness} />
          </div>
          {s.gaps.length > 0 && (
            <ul className="mt-4 space-y-1 text-sm text-black/70">
              {s.gaps.map((g) => <li key={g}>· {g}</li>)}
            </ul>
          )}
        </Card>
      </section>

      <Card>
        <h2 className="font-semibold">Then and now</h2>
        <table className="mt-3 w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-black/40">
              <th className="pb-1 font-normal" />
              <th className="pb-1 font-normal">Going in</th>
              <th className="pb-1 font-normal">Today</th>
            </tr>
          </thead>
          <tbody>
            <Row label="Fitness (CTL)" then={String(Math.round(s.ctl))} now={String(Math.round(ctx.metrics.ctl))} />
            <Row label="Form" then={String(Math.round(s.form))} now={String(Math.round(ctx.metrics.form))} />
            <Row label="Long-ride credit" then={`${Math.round(s.enduranceCreditKm)} km`} now={`${Math.round(ctx.metrics.enduranceCreditKm)} km`} />
            <Row label="Riding per week" then={`${s.weeklyHours} h`} now={`${ctx.metrics.weeklyHours} h`} />
            <Row label="Climbing per week" then={`${s.weeklyClimbM.toLocaleString("en-GB")} m`} now={`${ctx.metrics.weeklyClimbM.toLocaleString("en-GB")} m`} />
          </tbody>
        </table>
        <p className="mt-3 text-sm">
          {Math.abs(ctlChange) < 3
            ? "Your fitness is about where it was going into this event."
            : ctlChange > 0
              ? `Your training load is ${Math.round((ctlChange / Math.max(s.ctl, 1)) * 100)}% higher than going into this event.`
              : `Your training load is ${Math.round((-ctlChange / Math.max(s.ctl, 1)) * 100)}% lower than going into this event.`}{" "}
          <Link href={`/events/${e.event.slug}`} className="text-accent underline">See this year&apos;s edition</Link>
        </p>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-black/50">
        <span>
          Snapshot from model {s.modelVersion}, using rides before the eve{s.ftpWatts ? ` and an FTP of ${s.ftpWatts} W` : ""}. It is kept as it was, even when the model changes.
        </span>
        {e.p.status === "confirmed" && (
          <form action={dismissParticipation}>
            <input type="hidden" name="id" value={e.p.id} />
            <button className="rounded-md border border-black/15 px-3 py-1 hover:bg-black/5">Remove from record</button>
          </form>
        )}
      </div>
    </div>
  );
}
