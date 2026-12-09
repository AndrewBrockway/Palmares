import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { currentUser } from "@/lib/session";
import { assessRouteFor, eventDate, getEvent, riderContext } from "@/lib/data";
import { PlanProfile } from "@/components/plan-profile";
import { buildPlan, type Phase, type SessionKind } from "@/lib/plan/generator";
import { Card, routeSummary } from "@/components/ui";

const PHASE: Record<Phase, string> = { base: "Base", build: "Build", peak: "Peak", taper: "Taper", event: "Event week" };
const KIND: Record<SessionKind, string> = {
  long: "bg-steady text-ink",
  intervals: "bg-hard text-white",
  climbing: "bg-steep text-white",
  endurance: "bg-easy text-white",
  recovery: "bg-paper text-ink",
  event: "bg-ink text-white",
};
const fmt = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

export default async function PlanPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ route?: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/");
  const { slug } = await params;
  const { route: routeId } = await searchParams;
  const event = await getEvent(slug, user.id);
  const route = event?.routes.find((r) => r.id === routeId);
  const date = event && eventDate(event);
  if (!event || !route || !date) notFound();

  const ctx = await riderContext(user);
  const plan = buildPlan(
    ctx.metrics,
    {
      distanceKm: route.distanceKm,
      elevationM: route.elevationM,
      cutoffHours: route.cutoffHours,
      surfaceFactor: route.surfaceFactor,
    },
    date,
    ctx.now,
  );

  const assessment = assessRouteFor(ctx, event, route);

  return (
    <div className="space-y-6">
      <div>
        <Link href={`/events/${event.slug}`} className="text-sm text-black/50 hover:underline">{event.name}</Link>
        <h1 className="mt-1 text-4xl tracking-tight">Training plan</h1>
        <p className="text-black/65">{route.name}, {routeSummary(route)}, {plan.weeks.length} weeks</p>
      </div>
      {event.dateConfidence !== "confirmed" && (
        <p className="border-l-4 border-steady bg-white px-3 py-2 text-sm">The event date is an estimate, so the plan will shift when the organiser confirms it.</p>
      )}
      {plan.startsOn && (
        <p className="rounded-md bg-white px-3 py-2 text-sm">The structured plan starts on {fmt(plan.startsOn)}. Until then, keep riding as you are.</p>
      )}
      {plan.warnings.map((w) => <p key={w} className="border-l-4 border-steady bg-white px-3 py-2 text-sm">{w}</p>)}
      <PlanProfile weeks={plan.weeks} usualHours={ctx.metrics.weeklyHours} score={assessment.now.score} projected={assessment.projectedScore} dayLabel={fmt(date)} />
      <div className="space-y-3">
        {plan.weeks.map((w) => (
          <Card key={w.index}>
            <div className="flex flex-wrap items-baseline gap-x-3">
              <h2 className="font-semibold">Week {w.index + 1}</h2>
              <span className="text-sm text-black/60">from {fmt(w.startDate)}, {PHASE[w.phase]}{w.isRecovery ? " (recovery)" : ""}</span>
              <span className="ml-auto text-sm">{w.targetHours} h</span>
            </div>
            <ul className="mt-3 space-y-2">
              {w.sessions.map((s) => (
                <li key={s.day + s.title} className="flex gap-3 text-sm">
                  <span className="w-9 shrink-0 text-black/50">{s.day}</span>
                  <div>
                    <span className={`mr-2 rounded px-1.5 py-0.5 text-xs font-medium ${KIND[s.kind]}`}>{s.title}</span>
                    <span className=" text-xs text-black/50">{s.hours} h</span>
                    <p className="mt-1 text-black/65">{s.detail}</p>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
    </div>
  );
}
