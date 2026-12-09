import Link from "next/link";
import { notFound } from "next/navigation";
import { currentUser } from "@/lib/session";
import { EVENT_KINDS, entryStatus, getEvent, riderContext, scoreEvent } from "@/lib/data";
import { listRecord } from "@/lib/record/service";
import { formatHours } from "@/lib/readiness/engine";
import { Bar, BandLabel, Card, ChallengeBadge, GapList, GradeBadge, ScoreRing, challengeHint, formatDate, formatDay, formatDuration, routeSummary } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { removeOwnEvent, setSignedUp, toggleEntry } from "@/app/actions";

export default async function EventPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const user = await currentUser();
  const event = await getEvent(slug, user?.id);
  if (!event) notFound();
  const own = user != null && event.ownerId === user.id;
  const scored = user ? scoreEvent(await riderContext(user), event) : null;
  const entered = user ? await entryStatus(user.id) : new Map<string, boolean>();
  const history = user
    ? (await listRecord(user.id, ["confirmed"])).filter((r) => r.event.id === event.id)
    : [];

  return (
    <div className="space-y-8">
      <div>
        <Link href="/events" className="text-sm text-black/50 hover:underline">Events</Link>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight">{event.name}</h1>
        <p className="mt-1 text-black/65">
          {formatDate(event)} · {[event.startTown, event.region].filter(Boolean).join(", ")}
          {event.finishTown && ` to ${event.finishTown}`}
          {scored?.distanceFromHomeKm != null && ` · ${scored.distanceFromHomeKm} km from ${user!.homeLabel ?? "home"}`}
        </p>
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          {event.kind !== "sportive" && <span className="rounded-full bg-black/10 px-2 py-1">{EVENT_KINDS[event.kind] ?? "Event"}</span>}
          {own && <span className="rounded-full bg-accent-soft px-2 py-1 text-accent">Added by you, only you can see it</span>}
          {event.status !== "active" && <span className="rounded-full bg-amber-100 px-2 py-1 text-amber-900">Not confirmed for 2027</span>}
          {event.closedRoads === true && <span className="rounded-full bg-black/10 px-2 py-1">Closed roads</span>}
          {event.maxGradientPct && <span className="rounded-full bg-black/10 px-2 py-1">Ramps to {event.maxGradientPct}%</span>}
          {event.organiser && <span className="rounded-full bg-black/10 px-2 py-1">{event.organiser}</span>}
        </div>
      </div>

      {event.notableClimbs.length > 0 && (
        <p className="text-sm"><span className="text-black/50">Key features: </span>{event.notableClimbs.join(", ")}</p>
      )}

      {event.relatedProRace && (
        <Card className="border-accent/30 bg-accent-soft">
          <div className="text-xs uppercase tracking-wide text-accent">Ride where the pros race</div>
          <p className="mt-1 text-sm">{event.relatedProRace}</p>
        </Card>
      )}

      {history.length > 0 && (
        <Card>
          <h2 className="font-semibold">Your rides here</h2>
          <ul className="mt-3 space-y-2">
            {history.map((h) => (
              <li key={h.p.id}>
                <Link href={`/record/${h.p.id}`} className="flex items-center gap-3 text-sm hover:underline">
                  <GradeBadge grade={h.p.grade} />
                  <span>
                    {formatDay(h.activity.startAt)} · {h.p.routeName} · {formatDuration(h.activity.movingTimeS)} moving · ready {h.p.snapshot.score} going in
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Routes</h2>
        {event.routes.length === 0 && <Card className="text-sm text-black/60">Route details have not been confirmed yet.</Card>}
        {event.routes.map((route) => {
          const a = scored?.routes.find((r) => r.route.id === route.id)?.assessment;
          const isEntered = entered.has(route.id);
          const signedUp = entered.get(route.id) === true;
          return (
            <Card key={route.id}>
              <div className="flex flex-wrap items-start gap-4">
                {a && <ScoreRing score={a.now.score} band={a.now.band} />}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold">{route.name}</h3>
                    {a && <ChallengeBadge challenge={a.challenge} />}
                    {signedUp && <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-medium text-white">Signed up</span>}
                    {isEntered && !signedUp && <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent">Targeting</span>}
                  </div>
                  <p className="text-sm text-black/60">
                    {routeSummary(route)}{route.cutoffHours && ` · time limit ${formatHours(route.cutoffHours)}`}
                    {route.surfaceFactor > 1 && ` · rough surface, allow about ${Math.round((route.surfaceFactor - 1) * 100)}% extra time`}
                  </p>
                  {a && (
                    <p className="mt-1 text-sm">
                      <BandLabel band={a.now.band} /> <span className="text-black/60">· {challengeHint(a.challenge)}</span>
                    </p>
                  )}
                </div>
                {user && (
                  <div className="flex flex-wrap items-center gap-2">
                    {isEntered && event.eventDate && (
                      <Link href={`/events/${event.slug}/plan?route=${route.id}`} className="rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-white">Training plan</Link>
                    )}
                    {isEntered && (
                      <Link href={`/events/${event.slug}/prep?route=${route.id}`} className="rounded-md border border-accent px-3 py-1.5 text-sm font-medium text-accent hover:bg-accent-soft">Kit and travel</Link>
                    )}
                    <form action={setSignedUp} className="flex items-center">
                      <input type="hidden" name="routeId" value={route.id} />
                      <input type="hidden" name="slug" value={event.slug} />
                      <input type="hidden" name="signedUp" value={signedUp ? "0" : "1"} />
                      <SubmitButton pending="Saving">{signedUp ? "Undo sign-up" : "I have signed up"}</SubmitButton>
                    </form>
                    {(!isEntered || !signedUp) && (
                      <form action={toggleEntry} className="flex items-center">
                        <input type="hidden" name="routeId" value={route.id} />
                        <input type="hidden" name="slug" value={event.slug} />
                        <SubmitButton pending="Saving">{isEntered ? "Remove target" : "Target this route"}</SubmitButton>
                      </form>
                    )}
                  </div>
                )}
              </div>
              {a && (
                <div className="mt-5 grid gap-6 md:grid-cols-2">
                  <div className="space-y-3">
                    <Bar label="Endurance" value={a.now.components.endurance} />
                    <Bar label="Climbing" value={a.now.components.climbing} />
                    <Bar label="Fitness" value={a.now.components.fitness} />
                    <dl className="grid grid-cols-2 gap-2 pt-2 text-sm">
                      <div>
                        <dt className="text-black/50">Predicted time</dt>
                        <dd className="font-mono">
                          {a.now.prediction ? formatHours(a.now.prediction.elapsedHours) : "n/a"}
                        </dd>
                        {a.now.prediction && <dd className="text-xs text-black/50">{formatHours(a.now.prediction.movingHours)} moving, {a.now.prediction.confidence} confidence</dd>}
                      </div>
                      <div>
                        <dt className="text-black/50">By event day</dt>
                        <dd className="font-mono">{a.projectedScore != null ? `${a.projectedScore} / 100` : "n/a"}</dd>
                        {a.weeksToEvent != null && <dd className="text-xs text-black/50">with {a.weeksToEvent} weeks of steady training</dd>}
                      </div>
                    </dl>
                  </div>
                  <GapList gaps={a.now.gaps} />
                </div>
              )}
            </Card>
          );
        })}
        {!user && <p className="text-sm text-black/60"><Link href="/" className="underline">Connect Strava or try the demo</Link> to see your readiness for each route.</p>}
      </section>

      <section className="text-sm text-black/60">
        {event.notes && <p><span className="font-medium text-black/70">Data notes: </span>{event.notes}</p>}
        {event.url && <p className="mt-2"><a href={event.url} target="_blank" rel="noopener noreferrer" className="text-accent underline">Organiser site</a></p>}
      </section>

      {own && (
        <section className="flex flex-wrap items-center gap-3 border-t border-black/10 pt-6">
          <Link href={`/events/${event.slug}/edit`} className="rounded-md border border-black/15 px-3 py-1.5 text-sm font-medium hover:bg-black/5">Change details</Link>
          <form action={removeOwnEvent}>
            <input type="hidden" name="slug" value={event.slug} />
            <SubmitButton pending="Removing">Remove this event</SubmitButton>
          </form>
          <span className="text-sm text-black/55">Removing it also removes its plan and any palmarès entry for it.</span>
        </section>
      )}
    </div>
  );
}
