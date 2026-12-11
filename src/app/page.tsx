import Link from "next/link";
import { currentUser } from "@/lib/session";
import { entryRouteIds, entryStatus, eventDate, isUpcoming, listEvents, riderContext, scoreEvent, suggest } from "@/lib/data";
import { stravaConfigured, stravaStatus, type StravaStatus } from "@/lib/strava/client";
import { StravaFetchNew, stravaFlash } from "@/components/strava-fetch";
import { BandLabel, Card, EventCard, ScoreRing, Stat, formatDate, routeSummary } from "@/components/ui";
import { buildPlan } from "@/lib/plan/generator";
import { PlanProfile } from "@/components/plan-profile";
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

export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await currentUser();
  const q = await searchParams;
  const { error } = q;
  if (!user) return <Landing error={error ? ERRORS[error] : undefined} />;

  const [ctx, strava] = await Promise.all([riderContext(user), user.stravaAthleteId ? stravaStatus(user.id) : null]);
  const message = stravaFlash(q);
  if (strava?.connected && ctx.activities.length === 0) return <FirstFetch status={strava} message={message} />;
  const [events, entered, entryState] = await Promise.all([listEvents(user.id), entryRouteIds(user.id), entryStatus(user.id)]);
  const scored = events.filter((e) => isUpcoming(e, ctx.now)).map((e) => scoreEvent(ctx, e));
  const mine = scored.flatMap((s) => s.routes.filter((r) => entered.has(r.route.id)).map((r) => ({ ...r, event: s.event })));
  const suggestions = suggest(scored.filter((s) => !s.routes.some((r) => entered.has(r.route.id))), ctx.now);
  const m = ctx.metrics;
  // The next dated event the rider is aiming at leads the page, with its plan drawn as a climb.
  const next = mine.filter((x) => x.event.eventDate).sort((a, b) => a.event.eventDate!.localeCompare(b.event.eventDate!))[0];
  const nextDay = next && eventDate(next.event);
  const plan = next && nextDay
    ? buildPlan(m, { distanceKm: next.route.distanceKm, elevationM: next.route.elevationM, cutoffHours: next.route.cutoffHours, surfaceFactor: next.route.surfaceFactor }, nextDay, ctx.now)
    : null;
  const others = mine.filter((x) => x !== next);
  const riderType = classifyRider(ctx.activities, m.ftpWatts, ctx.now);

  return (
    <div className="space-y-14">
      {(message || (strava && strava.waiting > 0)) && (
        <div className="space-y-3">
          {message && <p role="status" className={`border-l-4 bg-white px-3 py-2 text-sm ${message.bad ? "border-steep" : "border-easy"}`}>{message.text}</p>}
          {strava && strava.waiting > 0 && (
            <Card>
              <StravaFetchNew status={strava} back="/" />
            </Card>
          )}
        </div>
      )}
      {next && nextDay && plan && (
        <section>
          <h1 className="max-w-[18ch] text-4xl leading-none md:text-6xl">
            {next.assessment.weeksToEvent != null && next.assessment.weeksToEvent > 0 ? `${next.assessment.weeksToEvent} weeks to ${next.event.name}` : next.event.name}
          </h1>
          <p className="mt-3 max-w-[62ch] text-lg text-muted">
            You are at {next.assessment.now.score} out of 100 for {next.route.name} today.
            {next.assessment.projectedScore != null && ` Follow the plan and you roll up to the start${next.event.startTown ? ` in ${next.event.startTown}` : ""} at about ${next.assessment.projectedScore}.`}
          </p>
          <div className="mt-6">
            <PlanProfile
              weeks={plan.weeks}
              usualHours={m.weeklyHours}
              score={next.assessment.now.score}
              projected={next.assessment.projectedScore}
              dayLabel={nextDay.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}
            />
          </div>
          <p className="mt-4 flex flex-wrap gap-2 text-[15px] font-bold">
            <Link href={`/events/${next.event.slug}/plan?route=${next.route.id}`} className="rounded border-2 border-ink bg-ink px-4 py-2 text-white hover:bg-sign hover:text-ink">Open the training plan</Link>
            <Link href={`/events/${next.event.slug}/prep?route=${next.route.id}`} className="rounded border-2 border-ink bg-white px-4 py-2 hover:bg-sign">Kit and travel</Link>
            <Link href={`/events/${next.event.slug}`} className="rounded border-2 border-ink bg-white px-4 py-2 hover:bg-sign">Event details</Link>
          </p>
        </section>
      )}

      <section>
        {next ? <h2 className="text-2xl tracking-tight">Your condition</h2> : <h1 className="text-4xl tracking-tight">Your condition</h1>}
        <p className="mt-1 text-sm text-black/60">
          From {m.rideCount} rides{user.isDemo ? " (demo data)" : strava?.connected ? " synced from Strava" : ""}, indoor rides included.
          {riderType.primary.key !== "newcomer" && (
            <>
              {" "}Rider type: <Link href="/rider" className="font-medium text-ink underline">{typeTitle(riderType)}</Link>.
            </>
          )}
        </p>
        <div className="sign-plate mt-4 grid grid-cols-2 rounded-md md:grid-cols-5 [&>div]:rounded-none [&>div]:bg-transparent">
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

      {(others.length > 0 || !next) && (
        <section>
          <h2 className="text-2xl tracking-tight">{next ? "Also on your calendar" : "Your events"}</h2>
          {mine.length === 0 ? (
            <Card className="mt-3 text-sm text-black/60">
              Nothing targeted yet. Pick an event below or <Link href="/events" className="underline">browse the calendar</Link>.
            </Card>
          ) : (
            <div className="mt-3 divide-y-2 divide-paper rounded-md bg-white">
              {others.map(({ event, route, assessment }) => (
                <div key={route.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 px-5 py-4">
                  <ScoreRing score={assessment.now.score} band={assessment.now.band} size={64} />
                  <div className="min-w-0 flex-1">
                    <Link href={`/events/${event.slug}`} className="text-lg font-extrabold hover:underline">{event.name}</Link>
                    {entryState.get(route.id) && <span className="ml-2 rounded-sm bg-ink px-2 py-0.5 text-xs font-bold text-white">Signed up</span>}
                    <p className="text-sm text-muted">
                      {route.name}, {routeSummary(route)}. {formatDate(event)}{assessment.weeksToEvent != null && `, ${assessment.weeksToEvent} weeks to go`}. <BandLabel band={assessment.now.band} />
                    </p>
                  </div>
                  <p className="flex gap-2 text-sm font-bold">
                    {event.eventDate && <Link href={`/events/${event.slug}/plan?route=${route.id}`} className="rounded border-2 border-ink px-3 py-1.5 hover:bg-sign">Plan</Link>}
                    <Link href={`/events/${event.slug}/prep?route=${route.id}`} className="rounded border-2 border-ink px-3 py-1.5 hover:bg-sign">Kit and travel</Link>
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      <section>
        <h2 className="text-2xl tracking-tight">Within reach</h2>
        <p className="mt-1 text-sm text-black/60">Events with a route that is a real challenge you can reach, nearest first.</p>
        <div className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-5">
          {suggestions.map((s) => <EventCard key={s.event.id} event={s.event} scored={s} />)}
        </div>
      </section>
    </div>
  );
}

/** A rider who has just connected Strava: nothing is fetched until they ask. */
function FirstFetch({ status, message }: { status: StravaStatus; message: ReturnType<typeof stravaFlash> }) {
  return (
    <div className="mx-auto max-w-xl space-y-5 py-8">
      <h1 className="text-4xl leading-none tracking-tight">Bring in your rides</h1>
      <p className="text-lg text-muted">
        You are connected to Strava. Palmarès fetches rides only when you ask, so the first step is yours. It takes a few seconds.
      </p>
      {message && <p role="status" className={`border-l-4 bg-white px-3 py-2 text-sm ${message.bad ? "border-steep" : "border-easy"}`}>{message.text}</p>}
      <Card>
        <StravaFetchNew status={status} back="/" />
      </Card>
      <p className="text-sm text-muted">
        Prefer not to? <Link href="/settings#upload" className="font-bold text-ink underline">Upload your Strava export</Link> instead, or set your FTP and weight in{" "}
        <Link href="/settings" className="underline">settings</Link>.
      </p>
    </div>
  );
}

function Landing({ error }: { error?: string }) {
  return (
    <div className="mx-auto max-w-2xl py-12 text-center">
      <h1 className="text-5xl leading-none tracking-tight md:text-6xl">Know you are ready before you pin the number on.</h1>
      <p className="mt-4 text-lg text-black/65">
        Palmarès finds sportives worth riding, measures your training against what each one demands, and builds the plan to close the gap.
      </p>
      {error && <p className="mt-6 border-l-4 border-steady bg-white px-4 py-2 text-sm">{error}</p>}
      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        {stravaConfigured() && (
          // Strava's own button, unaltered, as its brand guidelines require.
          <a href="/api/strava/connect" className="rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/strava/connect-with-strava.svg" alt="Connect with Strava" width={237} height={48} className="h-12 w-auto" />
          </a>
        )}
        <form action={startDemo}>
          <SubmitButton variant="primary" className="h-12 rounded-md px-5" pending="Building a demo rider">Try with a demo rider</SubmitButton>
        </form>
        <Link href="/events" className="inline-flex h-12 items-center rounded-md border-2 border-ink bg-white px-5 font-bold hover:bg-sign">Browse events</Link>
      </div>
      <p className="mt-6 text-xs text-black/50">
        Zwift and Garmin rides count when they sync to Strava. We only read your rides, only when you ask, and you can delete everything at any time.
      </p>
    </div>
  );
}
