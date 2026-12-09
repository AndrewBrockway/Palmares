import Link from "next/link";
import { currentUser } from "@/lib/session";
import { isUpcoming, listEvents, riderContext, scoreEvent, type ScoredEvent } from "@/lib/data";
import { EventCard } from "@/components/ui";

const FILTERS = [
  { key: "all", label: "All" },
  { key: "comfortable", label: "Comfortable" },
  { key: "stretch", label: "Stretch" },
  { key: "epic", label: "Epic" },
] as const;

export default async function EventsPage({ searchParams }: { searchParams: Promise<{ level?: string; sort?: string; where?: string }> }) {
  const { level = "all", sort = "date", where = "all" } = await searchParams;
  const user = await currentUser();
  const now = new Date();
  let events = (await listEvents()).filter((e) => isUpcoming(e, now));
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
    const q = new URLSearchParams({ level, sort, where, ...patch });
    return `/events?${q}`;
  };
  const chip = (active: boolean) =>
    `rounded-full border px-3 py-1 text-sm ${active ? "border-accent bg-accent text-white" : "border-black/15 bg-white hover:bg-black/5"}`;

  return (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight">Events</h1>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {[["all", "Everywhere"], ["uk", "UK"], ["abroad", "Abroad"]].map(([k, l]) => (
          <Link key={k} href={link({ where: k })} className={chip(where === k)}>{l}</Link>
        ))}
        {user && (
          <>
            <span className="mx-1 text-black/20">|</span>
            {FILTERS.map((f) => <Link key={f.key} href={link({ level: f.key })} className={chip(level === f.key)}>{f.label}</Link>)}
            <span className="mx-1 text-black/20">|</span>
            <Link href={link({ sort: "date" })} className={chip(sort === "date")}>By date</Link>
            <Link href={link({ sort: "near" })} className={chip(sort === "near")}>Nearest</Link>
          </>
        )}
      </div>
      <div className="mt-5 grid gap-3 md:grid-cols-2">
        {scored
          ? scored.map((s) => <EventCard key={s.event.id} event={s.event} scored={s} />)
          : events.map((e) => <EventCard key={e.id} event={e} />)}
      </div>
      {(scored ?? events).length === 0 && <p className="mt-6 text-sm text-black/60">No events match those filters.</p>}
    </div>
  );
}
