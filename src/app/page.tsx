import Link from "next/link";
import { currentUser } from "@/lib/session";
import { entryRouteIds, entryStatus, isUpcoming, listEvents, riderContext, scoreEvent, suggest } from "@/lib/data";
import { stravaConfigured } from "@/lib/strava/client";
import { BandLabel, Card, EventCard, ScoreRing, Stat, formatDate, routeSummary } from "@/components/ui";
import { classifyRider } from "@/lib/profile/rider-type";
import { typeTitle } from "@/components/rider-type";
import { SubmitButton } from "@/components/submit-button";
import { startDemo } from "./actions";

const ERRORS: Record<string, string> = {
  strava_not_configured: "Strava is not configured on this server yet. Try the demo rider instead.",
  strava_denied: "Strava sign in was cancelled or could not be verified.",
  strava_scope: "Palmarès needs permission to read your activities to assess readiness.",
  strava_failed: "Something went wrong talking to Strava. Please try again.",
};

export default async function Home({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const user = await currentUser();
  const { error } = await searchParams;
  if (!user) return <Landing error={error ? ERRORS[error] : undefined} />;

  const ctx = await riderContext(user);
  const [events, entered, entryState] = await Promise.all([listEvents(user.id), entryRouteIds(user.id), entryStatus(user.id)]);
  const scored = events.filter((e) => isUpcoming(e, ctx.now)).map((e) => scoreEvent(ctx, e));
  const mine = scored.flatMap((s) => s.routes.filter((r) => entered.has(r.route.id)).map((r) => ({ ...r, event: s.event })));
  const suggestions = suggest(scored.filter((s) => !s.routes.some((r) => entered.has(r.route.id))), ctx.now);
  const m = ctx.metrics;
  const riderType = classifyRider(ctx.activities, m.ftpWatts, ctx.now);

  return (
    <div className="space-y-10">
      <section>
        <h1 className="text-2xl font-semibold tracking-tight">Your condition</h1>
        <p className="mt-1 text-sm text-black/60">
          From {m.rideCount} rides{user.isDemo ? " (demo data)" : " synced from Strava"}, indoor rides included.
          {riderType.primary.key !== "newcomer" && (
            <>
              {" "}Rider type: <Link href="/rider" className="font-medium text-ink underline">{typeTitle(riderType)}</Link>.
            </>
          )}
        </p>
        <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-5">
          <Stat label="Fitness (CTL)" value={String(Math.round(m.ctl))} hint="6 week training load" />
          <Stat label="Form" value={(m.form > 0 ? "+" : "") + Math.round(m.form)} hint={m.form < -15 ? "Carrying fatigue" : m.form > 5 ? "Fresh" : "Balanced"} />
          <Stat label="Longest ride" value={`${Math.round(m.longestRideKm)} km`} hint="Last 8 weeks" />
          <Stat label="Weekly" value={`${m.weeklyHours} h`} hint={`${m.weeklyClimbM.toLocaleString("en-GB")} m climbing`} />
          <Stat label="FTP" value={m.ftpWatts ? `${m.ftpWatts} W` : "n/a"} hint={m.ftpSource === "estimated" ? "Estimated from rides" : m.ftpSource === "setting" ? "From settings" : "Needs a power meter"} />
        </div>
        {user.homeLat == null && (
          <p className="mt-3 text-sm text-black/60">
            <Link href="/settings" className="underline">Set your home location</Link> to rank events by distance.
          </p>
        )}
      </section>

      <section>
        <h2 className="text-lg font-semibold">Your events</h2>
        {mine.length === 0 ? (
          <Card className="mt-3 text-sm text-black/60">
            Nothing targeted yet. Pick an event below or <Link href="/events" className="underline">browse the calendar</Link>.
          </Card>
        ) : (
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            {mine.map(({ event, route, assessment }) => (
              <Card key={route.id}>
                <div className="flex items-center gap-4">
                  <ScoreRing score={assessment.now.score} band={assessment.now.band} />
                  <div className="min-w-0 flex-1">
                    <Link href={`/events/${event.slug}`} className="font-semibold hover:underline">{event.name}</Link>
                    {entryState.get(route.id) && <span className="ml-2 rounded-full bg-accent px-2 py-0.5 text-xs font-medium text-white">Signed up</span>}
                    <p className="text-sm text-black/60">{route.name} · {routeSummary(route)}</p>
                    <p className="text-sm text-black/60">
                      {formatDate(event)}{assessment.weeksToEvent != null && ` · ${assessment.weeksToEvent} weeks to go`}
                    </p>
                    <p className="mt-1 flex items-center gap-3 text-sm">
                      <BandLabel band={assessment.now.band} />
                      {event.eventDate && <Link href={`/events/${event.slug}/plan?route=${route.id}`} className="text-accent underline">Training plan</Link>}
                      <Link href={`/events/${event.slug}/prep?route=${route.id}`} className="text-accent underline">Kit and travel</Link>
                    </p>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="text-lg font-semibold">Suggested for you</h2>
        <p className="mt-1 text-sm text-black/60">Events with a route that is a real challenge you can reach, nearest first.</p>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          {suggestions.map((s) => <EventCard key={s.event.id} event={s.event} scored={s} />)}
        </div>
      </section>
    </div>
  );
}

function Landing({ error }: { error?: string }) {
  return (
    <div className="mx-auto max-w-2xl py-12 text-center">
      <h1 className="text-4xl font-semibold tracking-tight">Know you are ready before you pin the number on.</h1>
      <p className="mt-4 text-lg text-black/65">
        Palmarès finds sportives worth riding, measures your training against what each one demands, and builds the plan to close the gap.
      </p>
      {error && <p className="mt-6 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm">{error}</p>}
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        {stravaConfigured() && (
          <a href="/api/strava/connect" className="rounded-lg bg-[#fc4c02] px-5 py-2.5 font-medium text-white hover:opacity-90">Connect with Strava</a>
        )}
        <form action={startDemo}>
          <SubmitButton variant="primary" className="rounded-lg px-5 py-2.5" pending="Building a demo rider">Try with a demo rider</SubmitButton>
        </form>
        <Link href="/events" className="rounded-lg border border-black/15 px-5 py-2.5 font-medium hover:bg-black/5">Browse events</Link>
      </div>
      <p className="mt-6 text-xs text-black/50">Zwift and Garmin rides count when they sync to Strava. We only read your rides, and you can delete everything at any time.</p>
    </div>
  );
}
