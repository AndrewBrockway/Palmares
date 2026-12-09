import Link from "next/link";
import { currentUser } from "@/lib/session";
import { EVENT_KINDS, entryStatus, eventDate, isUpcoming, listEvents, riderContext, scoreEvent, type EventWithRoutes, type ScoredEvent } from "@/lib/data";
import { EventCard, formatDate, routeSummary } from "@/components/ui";

const FILTERS = [
  { key: "all", label: "All" },
  { key: "comfortable", label: "Comfortable" },
  { key: "stretch", label: "Stretch" },
  { key: "epic", label: "Epic" },
] as const;

export default async function EventsPage({ searchParams }: { searchParams: Promise<{ level?: string; sort?: string; where?: string; mine?: string; kind?: string }> }) {
  const { level = "all", sort = "date", where = "all", mine = "0", kind = "all" } = await searchParams;
  const user = await currentUser();
  const now = new Date();
  let events = (await listEvents(user?.id)).filter((e) => isUpcoming(e, now));
  const entries = user ? await entryStatus(user.id) : new Map<string, boolean>();
  const statusOf = (e: EventWithRoutes) =>
    e.routes.some((r) => entries.get(r.id) === true) ? ("signed-up" as const) : e.routes.some((r) => entries.has(r.id)) ? ("target" as const) : undefined;
  // The rider's own events, soonest first, shown above the calendar whatever the filters.
  const yours = events
    .flatMap((e) => e.routes.filter((r) => entries.has(r.id)).map((route) => ({ event: e, route, signedUp: entries.get(route.id) === true })))
    .sort((a, b) => (a.event.eventDate ?? "9999").localeCompare(b.event.eventDate ?? "9999"));
  // Only offer kinds the rider can actually see, and only once there is more than one.
  const kinds = Object.keys(EVENT_KINDS).filter((k) => events.some((e) => e.kind === k));
  if (kind !== "all") events = events.filter((e) => e.kind === kind);
  if (mine === "1") events = events.filter((e) => statusOf(e));
  if (where === "uk") events = events.filter((e) => e.country === "GB");
  if (where === "abroad") events = events.filter((e) => e.country !== "GB");

  let scored: ScoredEvent[] | null = null;
  if (user) {
    const ctx = await riderContext(user, now);
    scored = events.map((e) => scoreEvent(ctx, e));
    if (level !== "all") scored = scored.filter((s) => s.routes.some((r) => r.assessment.challenge === level));
    if (sort === "near") scored.sort((a, b) => (a.distanceFromHomeKm ?? 1e9) - (b.distanceFromHomeKm ?? 1e9));
  }
  // Undated events sort last.
  const key = (d: string | null) => d ?? "9999";
  if (scored && sort !== "near") scored.sort((a, b) => key(a.event.eventDate).localeCompare(key(b.event.eventDate)));
  if (!scored) events.sort((a, b) => key(a.eventDate).localeCompare(key(b.eventDate)));

  const link = (patch: Record<string, string>) => {
    const q = new URLSearchParams({ level, sort, where, mine, kind, ...patch });
    return `/events?${q}`;
  };
  const chip = (active: boolean) =>
    `rounded-full border px-3 py-1 text-sm ${active ? "border-ink bg-sign text-ink" : "border-black/15 bg-white hover:bg-black/5"}`;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-4xl tracking-tight">Events</h1>
        {user && <Link href="/events/new" className="rounded border-2 border-ink bg-ink px-3 py-1.5 text-sm font-bold text-white hover:bg-sign hover:text-ink">Add your own event</Link>}
      </div>
      {user && (
        <section className="mt-4 rounded-md bg-white p-5">
          <h2 className="font-semibold">Your events</h2>
          {yours.length === 0 ? (
            <p className="mt-1 text-sm text-black/60">
              None yet. Open an event and choose &ldquo;I have signed up&rdquo; to keep your season in one place, or &ldquo;Target this route&rdquo; for one you are aiming at. Riding something that is not listed, such as a charity ride or a trail challenge? <Link href="/events/new" className="text-accent underline">Add your own event</Link>.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-black/5">
              {yours.map(({ event, route, signedUp }) => {
                const d = eventDate(event);
                const days = d ? Math.ceil((d.getTime() - now.getTime()) / 86_400_000) : null;
                return (
                  <li key={route.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 text-sm">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${signedUp ? "bg-accent text-white" : "bg-accent-soft text-accent"}`}>
                      {signedUp ? "Signed up" : "Targeting"}
                    </span>
                    <Link href={`/events/${event.slug}`} className="font-medium hover:underline">{event.name}</Link>
                    <span className="text-black/60">{route.name} · {routeSummary(route)}</span>
                    <span className="text-black/60">
                      {formatDate(event)}{days != null && days >= 0 && ` · ${days === 0 ? "today" : `${days} day${days === 1 ? "" : "s"} to go`}`}
                    </span>
                    <span className="ml-auto flex gap-3">
                      {event.eventDate && <Link href={`/events/${event.slug}/plan?route=${route.id}`} className="text-accent underline">Plan</Link>}
                      <Link href={`/events/${event.slug}/prep?route=${route.id}`} className="text-accent underline">Kit and travel</Link>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {[["all", "Everywhere"], ["uk", "UK"], ["abroad", "Abroad"]].map(([k, l]) => (
          <Link key={k} href={link({ where: k })} className={chip(where === k)}>{l}</Link>
        ))}
        {user && (
          <>
            <span className="mx-1 text-black/20">|</span>
            <Link href={link({ mine: mine === "1" ? "0" : "1" })} className={chip(mine === "1")}>Mine</Link>
            <span className="mx-1 text-black/20">|</span>
            {FILTERS.map((f) => <Link key={f.key} href={link({ level: f.key })} className={chip(level === f.key)}>{f.label}</Link>)}
            <span className="mx-1 text-black/20">|</span>
            <Link href={link({ sort: "date" })} className={chip(sort === "date")}>By date</Link>
            <Link href={link({ sort: "near" })} className={chip(sort === "near")}>Nearest</Link>
          </>
        )}
      </div>
      {kinds.length > 1 && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Link href={link({ kind: "all" })} className={chip(kind === "all")}>Every kind</Link>
          {kinds.map((k) => <Link key={k} href={link({ kind: k })} className={chip(kind === k)}>{EVENT_KINDS[k]}</Link>)}
        </div>
      )}
      <div className="mt-6 grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-5">
        {scored
          ? scored.map((s) => <EventCard key={s.event.id} event={s.event} scored={s} mine={statusOf(s.event)} />)
          : events.map((e) => <EventCard key={e.id} event={e} />)}
      </div>
      {(scored ?? events).length === 0 && <p className="mt-6 text-sm text-black/60">No events match those filters.</p>}
    </div>
  );
}
