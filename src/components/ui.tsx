import Link from "next/link";
import type { Band, Challenge, Gap } from "@/lib/readiness/engine";
import type { EventRow, ScoredEvent } from "@/lib/data";
import { EVENT_KINDS } from "@/lib/events/kinds";

const BAND: Record<Band, { label: string; ring: string; text: string }> = {
  ready: { label: "Ready", ring: "#0f5c4a", text: "text-emerald-800" },
  "on-track": { label: "On track", ring: "#4d7c0f", text: "text-lime-800" },
  "work-to-do": { label: "Work to do", ring: "#b45309", text: "text-amber-800" },
  "big-stretch": { label: "Big stretch", ring: "#b91c1c", text: "text-red-800" },
};

const CHALLENGE: Record<Challenge, { label: string; cls: string; hint: string }> = {
  comfortable: { label: "Comfortable", cls: "bg-easy text-white", hint: "You could ride this now." },
  stretch: { label: "Stretch", cls: "bg-steady text-ink", hint: "Reachable with steady training before the day." },
  epic: { label: "Epic", cls: "bg-hard text-white", hint: "Possible, but it will be a very hard day." },
  beyond: { label: "Beyond reach", cls: "bg-steep text-white", hint: "Not realistic in the time available." },
};

/** Readiness as a figure, the way a sign gives a distance. The rule under it carries the band colour. */
export function ScoreRing({ score, band, size = 72 }: { score: number; band: Band; size?: number }) {
  return (
    <div className="shrink-0 text-center" style={{ width: size }} aria-label={`Readiness ${score} out of 100, ${BAND[band].label}`}>
      <div className="font-black leading-none tracking-tight" style={{ fontSize: size * 0.58 }}>{score}</div>
      <div className="mx-auto mt-1.5 h-1.5 rounded-sm" style={{ width: size * 0.62, background: BAND[band].ring }} />
      <div className="mt-1 text-xs font-semibold text-muted">ready</div>
    </div>
  );
}

export const BandLabel = ({ band }: { band: Band }) => (
  <span className={`text-sm font-medium ${BAND[band].text}`}>{BAND[band].label}</span>
);

export const ChallengeBadge = ({ challenge }: { challenge: Challenge }) => (
  <span title={CHALLENGE[challenge].hint} className={`rounded-sm px-2 py-0.5 text-xs font-bold ${CHALLENGE[challenge].cls}`}>
    {CHALLENGE[challenge].label}
  </span>
);

export const challengeHint = (c: Challenge) => CHALLENGE[c].hint;

export function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`rounded-md bg-white p-5 ${className}`}>{children}</div>;
}

/** One figure on a dark sign plate. */
export function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-md bg-ink p-4 text-white">
      <div className="text-3xl font-black leading-none tracking-tight">{value}</div>
      <div className="mt-2 text-sm text-white/70">{label}</div>
      {hint && <div className="text-xs text-white/50">{hint}</div>}
    </div>
  );
}

const ramp = (v: number) => (v >= 85 ? "bg-easy" : v >= 65 ? "bg-steady" : v >= 45 ? "bg-hard" : "bg-steep");

/** How much of what the route asks the rider has. The mark at the end is the full demand. */
export function Bar({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <div className="flex justify-between text-sm font-bold">
        <span>{label}</span>
        <span>{value}%</span>
      </div>
      <div className="relative mt-1 h-4 rounded-sm bg-paper">
        <div className={`h-4 rounded-sm ${ramp(value)}`} style={{ width: `${value}%` }} />
        <div className="absolute -bottom-1 -top-1 right-0 w-[3px] bg-ink" aria-hidden />
      </div>
    </div>
  );
}

const SEV = { critical: "border-steep", warn: "border-steady", info: "border-black/20" };

export function GapList({ gaps }: { gaps: Gap[] }) {
  if (!gaps.length) return <p className="text-sm text-emerald-800">No gaps. You are ready for this one.</p>;
  return (
    <ul className="space-y-2">
      {gaps.map((g, i) => (
        <li key={i} className={`border-l-4 bg-paper px-3 py-2 text-sm ${SEV[g.severity]}`}>{g.message}</li>
      ))}
    </ul>
  );
}

export function formatDate(e: EventRow): string {
  if (!e.eventDate) return "Date to be announced";
  const s = new Date(`${e.eventDate}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  return e.dateConfidence === "confirmed" ? s : `${s} (estimated)`;
}

export const routeSummary = (r: { distanceKm: number; elevationM: number | null }) =>
  `${Math.round(r.distanceKm)} km${r.elevationM ? `, ${Math.round(r.elevationM).toLocaleString("en-GB")} m` : ""}`;

/** An event as a kilometre stone: yellow cap with the name, white body with the figures. */
export function EventCard({ event, scored, mine }: { event: ScoredEvent["event"]; scored?: ScoredEvent; mine?: "signed-up" | "target" }) {
  const pick = scored?.pick;
  const where = [event.startTown, event.finishTown && `to ${event.finishTown}`].filter(Boolean).join(" ");
  return (
    <Link href={`/events/${event.slug}`} className="flex flex-col overflow-hidden rounded-b-md rounded-t-[5.5rem] border-b-8 border-black/15 bg-white hover:border-ink">
      <div className="flex min-h-24 items-end justify-center bg-sign px-6 pb-3 pt-8 text-center">
        <h3 className="text-lg font-black leading-tight">{event.name}</h3>
      </div>
      <div className="flex flex-1 flex-col items-center px-5 pb-5 pt-4 text-center">
        {pick && (
          <p className="text-5xl font-black leading-none tracking-tight">
            {pick.assessment.now.score} <span className="text-sm font-semibold tracking-normal text-muted">ready</span>
          </p>
        )}
        <p className="mt-2 text-sm font-semibold">{where || event.region}, {formatDate(event)}</p>
        <p className="mt-0.5 text-sm text-muted">
          {pick ? `${pick.route.name}, ${routeSummary(pick.route)}` : event.routes.length ? event.routes.map(routeSummary).join(" / ") : "Routes to be confirmed"}
        </p>
        {scored?.distanceFromHomeKm != null && <p className="text-sm text-muted">{scored.distanceFromHomeKm} km away</p>}
        <p className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
          {pick && <ChallengeBadge challenge={pick.assessment.challenge} />}
          {mine === "signed-up" && <span className="rounded-sm bg-ink px-2 py-0.5 text-xs font-bold text-white">Signed up</span>}
          {mine === "target" && <span className="rounded-sm bg-accent-soft px-2 py-0.5 text-xs font-bold">Targeting</span>}
          {event.kind !== "sportive" && <span className="rounded-sm bg-paper px-2 py-0.5 text-xs font-semibold">{EVENT_KINDS[event.kind] ?? "Event"}</span>}
          {event.ownerId && <span className="rounded-sm border border-ink px-2 py-0.5 text-xs font-semibold">Yours</span>}
          {event.status !== "active" && <span className="rounded-sm bg-paper px-2 py-0.5 text-xs">Unconfirmed for 2027</span>}
        </p>
      </div>
    </Link>
  );
}

const GRADE_STYLE: Record<string, string> = {
  "A+": "bg-easy text-white ring-4 ring-sign",
  A: "bg-easy text-white",
  B: "bg-steady text-ink",
  C: "bg-hard text-white",
  D: "bg-steep text-white",
  E: "bg-ink text-white",
};

/** How the day went, as a disc in the colour a roadbook would give that gradient. */
export function GradeBadge({ grade, size = "sm" }: { grade: string | null; size?: "sm" | "lg" }) {
  if (!grade) return <span className="text-xs text-black/50">Ungraded</span>;
  const dims = size === "lg" ? "h-16 w-16 text-2xl" : "h-12 w-12 text-lg";
  return (
    <span className={`grid shrink-0 place-items-center rounded-full font-black ${dims} ${GRADE_STYLE[grade] ?? "bg-paper"}`} aria-label={`Grade ${grade}`}>
      {grade}
    </span>
  );
}

export const formatDay = (d: Date) =>
  d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export const formatDuration = (seconds: number) => {
  const m = Math.round(seconds / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
};
