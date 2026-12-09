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
  comfortable: { label: "Comfortable", cls: "bg-emerald-100 text-emerald-900", hint: "You could ride this now." },
  stretch: { label: "Stretch", cls: "bg-lime-100 text-lime-900", hint: "Reachable with steady training before the day." },
  epic: { label: "Epic", cls: "bg-amber-100 text-amber-900", hint: "Possible, but it will be a very hard day." },
  beyond: { label: "Beyond reach", cls: "bg-red-100 text-red-900", hint: "Not realistic in the time available." },
};

export function ScoreRing({ score, band, size = 72 }: { score: number; band: Band; size?: number }) {
  const r = size / 2 - 6;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} aria-label={`Readiness ${score} out of 100, ${BAND[band].label}`}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#00000014" strokeWidth={6} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={BAND[band].ring} strokeWidth={6} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - score / 100)} />
      </svg>
      <span className="absolute inset-0 grid place-items-center font-mono text-lg font-semibold">{score}</span>
    </div>
  );
}

export const BandLabel = ({ band }: { band: Band }) => (
  <span className={`text-sm font-medium ${BAND[band].text}`}>{BAND[band].label}</span>
);

export const ChallengeBadge = ({ challenge }: { challenge: Challenge }) => (
  <span title={CHALLENGE[challenge].hint} className={`rounded-full px-2 py-0.5 text-xs font-medium ${CHALLENGE[challenge].cls}`}>
    {CHALLENGE[challenge].label}
  </span>
);

export const challengeHint = (c: Challenge) => CHALLENGE[c].hint;

export function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`rounded-xl border border-black/10 bg-white p-5 ${className}`}>{children}</div>;
}

export function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-black/10 bg-white p-4">
      <div className="text-xs uppercase tracking-wide text-black/50">{label}</div>
      <div className="mt-1 font-mono text-2xl font-semibold">{value}</div>
      {hint && <div className="mt-1 text-xs text-black/50">{hint}</div>}
    </div>
  );
}

export function Bar({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <div className="flex justify-between text-sm">
        <span>{label}</span>
        <span className="font-mono text-black/60">{value}</span>
      </div>
      <div className="mt-1 h-2 rounded-full bg-black/10">
        <div className="h-2 rounded-full bg-accent" style={{ width: `${value}%` }} />
      </div>
    </div>
  );
}

const SEV = { critical: "border-red-300 bg-red-50", warn: "border-amber-300 bg-amber-50", info: "border-black/10 bg-black/[0.03]" };

export function GapList({ gaps }: { gaps: Gap[] }) {
  if (!gaps.length) return <p className="text-sm text-emerald-800">No gaps. You are ready for this one.</p>;
  return (
    <ul className="space-y-2">
      {gaps.map((g, i) => (
        <li key={i} className={`rounded-lg border px-3 py-2 text-sm ${SEV[g.severity]}`}>{g.message}</li>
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

export function EventCard({ event, scored, mine }: { event: ScoredEvent["event"]; scored?: ScoredEvent; mine?: "signed-up" | "target" }) {
  const pick = scored?.pick;
  return (
    <Link href={`/events/${event.slug}`} className="block rounded-xl border border-black/10 bg-white p-5 transition hover:border-accent/50 hover:shadow-sm">
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold">{event.name}</h3>
            {event.kind !== "sportive" && <span className="rounded-full bg-black/10 px-2 py-0.5 text-xs">{EVENT_KINDS[event.kind] ?? "Event"}</span>}
            {event.ownerId && <span className="rounded-full border border-accent/40 px-2 py-0.5 text-xs text-accent">Yours</span>}
            {event.status !== "active" && <span className="rounded-full bg-black/10 px-2 py-0.5 text-xs">Unconfirmed for 2027</span>}
            {mine === "signed-up" && <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-medium text-white">Signed up</span>}
            {mine === "target" && <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent">Targeting</span>}
          </div>
          <p className="mt-0.5 text-sm text-black/60">
            {formatDate(event)} · {[event.startTown, event.region].filter(Boolean).join(", ")}
            {event.finishTown && ` to ${event.finishTown}`}
            {scored?.distanceFromHomeKm != null && ` · ${scored.distanceFromHomeKm} km away`}
          </p>
          <p className="mt-2 text-sm text-black/70">
            {event.routes.length ? event.routes.map(routeSummary).join(" · ") : "Routes to be confirmed"}
          </p>
          {pick && (
            <p className="mt-2 flex flex-wrap items-center gap-2 text-sm">
              <ChallengeBadge challenge={pick.assessment.challenge} />
              <span className="text-black/60">
                {pick.route.name}
                {pick.assessment.now.prediction && `, about ${pick.assessment.now.prediction.elapsedHours.toFixed(1)} h`}
              </span>
            </p>
          )}
        </div>
        {pick && <ScoreRing score={pick.assessment.now.score} band={pick.assessment.now.band} size={60} />}
      </div>
    </Link>
  );
}

const GRADE_STYLE: Record<string, string> = {
  "A+": "bg-emerald-700 text-white",
  A: "bg-emerald-100 text-emerald-900",
  B: "bg-lime-100 text-lime-900",
  C: "bg-amber-100 text-amber-900",
  D: "bg-orange-100 text-orange-900",
  E: "bg-red-100 text-red-900",
};

export function GradeBadge({ grade, size = "sm" }: { grade: string | null; size?: "sm" | "lg" }) {
  if (!grade) return <span className="text-xs text-black/50">Ungraded</span>;
  const dims = size === "lg" ? "h-14 w-14 text-2xl" : "h-9 w-9 text-sm";
  return (
    <span className={`grid shrink-0 place-items-center rounded-lg font-mono font-semibold ${dims} ${GRADE_STYLE[grade] ?? ""}`} aria-label={`Grade ${grade}`}>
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
