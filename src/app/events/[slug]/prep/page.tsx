import Link from "next/link";
import { cacheLife } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { currentUser } from "@/lib/session";
import { assessRouteFor, entryStatus, getEvent, riderContext } from "@/lib/data";
import { FORECAST_DAYS, fetchOutlook, type Outlook } from "@/lib/prep/weather";
import { kitList, type KitItem } from "@/lib/prep/kit";
import { travelPlan } from "@/lib/prep/travel";
import { haversineKm } from "@/lib/readiness/engine";
import { formatHours } from "@/lib/readiness/engine";
import { Card, Stat, formatDate, routeSummary } from "@/components/ui";

/** Weather is the same for every rider, so it is cached per place and day for an hour. */
async function cachedOutlook(lat: number, lng: number, date: string, today: string): Promise<Outlook> {
  "use cache";
  cacheLife("hours");
  const outlook = await fetchOutlook(lat, lng, date, new Date(`${today}T12:00:00Z`));
  // Throwing keeps a failed lookup out of the cache, so the next visit tries again.
  if (!outlook) throw new Error("No weather outlook");
  return outlook;
}

const outlookFor = (lat: number, lng: number, date: string, today: string) =>
  cachedOutlook(lat, lng, date, today).catch(() => null);

function Items({ title, items }: { title: string; items: KitItem[] }) {
  if (!items.length) return null;
  return (
    <Card>
      <h3 className="font-semibold">{title}</h3>
      <ul className="mt-3 space-y-3">
        {items.map((i) => (
          <li key={i.item} className="flex gap-3 text-sm">
            <span className="mt-1 h-3.5 w-3.5 shrink-0 rounded border border-black/30" aria-hidden />
            <span>
              <span className="font-medium">{i.item}</span>
              <span className="block text-black/60">{i.why}</span>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export default async function PrepPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ route?: string }>;
}) {
  const user = await currentUser();
  if (!user) redirect("/");
  const { slug } = await params;
  const { route: routeId } = await searchParams;
  const event = await getEvent(slug, user.id);
  if (!event) notFound();
  const entries = await entryStatus(user.id);
  // The route asked for, else the one the rider is entered on, else the longest.
  const route = event.routes.find((r) => r.id === routeId) ?? event.routes.find((r) => entries.has(r.id)) ?? event.routes.at(-1);
  if (!route) notFound();

  const ctx = await riderContext(user);
  const prediction = assessRouteFor(ctx, event, route).now.prediction;
  const today = ctx.now.toISOString().slice(0, 10);
  const outlook = event.eventDate ? await outlookFor(event.lat, event.lng, event.eventDate, today) : null;
  const home = user.homeLat != null && user.homeLng != null ? { lat: user.homeLat, lng: user.homeLng } : null;
  const travel = home ? travelPlan(home, event) : null;
  const kit = kitList({
    outlook,
    distanceKm: route.distanceKm,
    elevationM: route.elevationM,
    maxGradientPct: event.maxGradientPct,
    surfaceFactor: route.surfaceFactor,
    elapsedHours: prediction?.elapsedHours ?? null,
    country: event.country,
    abroad: travel?.crossing ?? event.country !== "GB",
    month: event.eventDate ? Number(event.eventDate.slice(5, 7)) - 1 : 5,
  });
  const town = event.startTown ?? event.name;
  // A point-to-point ride leaves the rider a long way from where they started.
  const finishKm = event.finishLat != null && event.finishLng != null ? Math.round(haversineKm(event.lat, event.lng, event.finishLat, event.finishLng)) : null;
  const daysOut = event.eventDate ? (new Date(`${event.eventDate}T00:00:00Z`).getTime() - ctx.now.getTime()) / 86_400_000 : null;
  const forecastDue = daysOut != null && daysOut <= FORECAST_DAYS;

  return (
    <div className="space-y-8">
      <div>
        <Link href={`/events/${event.slug}`} className="text-sm text-black/50 hover:underline">{event.name}</Link>
        <h1 className="mt-1 text-4xl tracking-tight md:text-5xl">Kit and travel</h1>
        <p className="mt-1 text-black/65">
          {route.name}, {routeSummary(route)}, {formatDate(event)}
          {prediction && `, about ${formatHours(prediction.elapsedHours)} on the road`}
        </p>
        {entries.get(route.id) && <p className="mt-2 inline-block rounded-sm bg-ink px-2 py-0.5 text-xs font-bold text-white">Signed up</p>}
      </div>

      <section>
        <h2 className="text-2xl tracking-tight">Weather in {town}</h2>
        {outlook ? (
          <>
            <p className="mt-1 text-sm text-black/60">
              {outlook.kind === "forecast"
                ? "The forecast for event day. It will keep changing: look again the night before."
                : forecastDue
                  ? `The forecast is not available right now, so this is what the same week has been like over the last five years (${outlook.sampleDays} days). Try again later.`
                  : `Too far ahead for a forecast, so this is what the same week has been like over the last five years (${outlook.sampleDays} days). A forecast appears here 15 days before the event.`}
            </p>
            <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
              <Stat label="Morning" value={`${Math.round(outlook.lowC)}°C`} hint={outlook.kind === "typical" ? `As cold as ${Math.round(outlook.coldestC)}°C in recent years` : "At the start"} />
              <Stat label="Afternoon" value={`${Math.round(outlook.highC)}°C`} hint={outlook.kind === "typical" ? "Average high" : "Forecast high"} />
              <Stat label={outlook.kind === "typical" ? "Wet days" : "Chance of rain"} value={`${Math.round(outlook.rainChance * 100)}%`} hint={`${outlook.rainMm} mm ${outlook.kind === "typical" ? "on an average day" : "forecast"}`} />
              <Stat label="Wind" value={`${outlook.windKmh} km/h`} hint={outlook.gustKmh ? `Gusts to ${outlook.gustKmh} km/h` : "Strongest of the day, on average"} />
            </div>
          </>
        ) : (
          <Card className="mt-3 text-sm text-black/60">
            {event.eventDate ? "The weather service is not answering right now. The kit list below is based on the route alone." : "No date announced yet, so there is no weather outlook."}
          </Card>
        )}
      </section>

      <section>
        <h2 className="text-2xl tracking-tight">What to take</h2>
        <p className="mt-1 text-sm text-black/60">Built from the weather, the route and your predicted time.</p>
        <div className="mt-3 grid gap-4 md:grid-cols-2">
          <Items title="Wear" items={kit.wear} />
          <Items title="In your pockets" items={kit.carry} />
          <Items title="On the bike" items={kit.bike} />
          <Items title="Food and drink" items={kit.fuel} />
          <Items title="Paperwork" items={kit.paperwork} />
        </div>
      </section>

      <section>
        <h2 className="text-2xl tracking-tight">Getting to {town}</h2>
        {finishKm != null && finishKm >= 5 && (
          <Card className="mt-3 border-accent/30 bg-accent-soft text-sm">
            This one is point to point. It finishes in {event.finishTown ?? "a different place"}, about {finishKm} km from the start in a straight line, so sort out the trip back before the day: a lift, the organiser&apos;s return transport if there is any, or a train that takes bikes. The advice below is for getting to the start.
          </Card>
        )}
        {travel ? (
          <Card className="mt-3">
            <p className="text-sm text-black/60">
              From {user.homeLabel ?? "home"}: about {Math.round(travel.roadKm).toLocaleString("en-GB")} km by road. Times are estimates from distance, not live traffic.
            </p>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-sm">
              {travel.advice.map((a) => <li key={a}>{a}</li>)}
            </ul>
            <p className="mt-4 flex flex-wrap gap-3 text-sm">
              <a href={travel.mapsDriveUrl} target="_blank" rel="noopener noreferrer" className="rounded border-2 border-ink bg-white px-3 py-1.5 font-bold hover:bg-sign">Driving directions</a>
              <a href={travel.mapsTransitUrl} target="_blank" rel="noopener noreferrer" className="rounded border-2 border-ink bg-white px-3 py-1.5 font-bold hover:bg-sign">Train and bus</a>
            </p>
            <p className="mt-2 text-xs text-black/50">These open Google Maps and pass it your home location.</p>
          </Card>
        ) : (
          <Card className="mt-3 text-sm text-black/60">
            Add a home location in <Link href="/settings" className="underline">settings</Link> for travel advice.
          </Card>
        )}
        {event.url && (
          <p className="mt-3 text-sm text-black/60">
            Start times, parking and sign-on details are on the <a href={event.url} target="_blank" rel="noopener noreferrer" className="text-accent underline">organiser&apos;s site</a>.
          </p>
        )}
      </section>
    </div>
  );
}
