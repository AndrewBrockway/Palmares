import type { PlanWeek } from "@/lib/plan/generator";

const W = 1000;
const BASE = 220;
const TOP = 44;
const COLOURS = { easy: "#3e8e5a", steady: "#e9b200", hard: "#e2711d", steep: "#c62828" } as const;
const PHASE: Record<PlanWeek["phase"], string> = { base: "Base", build: "Build", peak: "Peak", taper: "Taper", event: "Event" };

/** How hard a week is, judged against what the rider does now. */
function effort(week: PlanWeek, usualHours: number): keyof typeof COLOURS {
  const ratio = week.targetHours / Math.max(usualHours, 1);
  if (week.isRecovery || week.phase === "taper" || week.phase === "event" || ratio < 0.9) return "easy";
  return ratio < 1.2 ? "steady" : ratio < 1.5 ? "hard" : "steep";
}

/**
 * The training plan drawn the way a roadbook draws a climb: one column a week,
 * as tall as that week's hours and coloured by how hard it is for this rider.
 */
export function PlanProfile({ weeks, usualHours, score, projected, dayLabel }: {
  weeks: PlanWeek[];
  /** The rider's current weekly hours. */
  usualHours: number;
  score: number;
  projected: number | null;
  /** Event day, short, for the summit flag. */
  dayLabel: string;
}) {
  if (weeks.length === 0) return null;
  const peak = Math.max(...weeks.map((w) => w.targetHours), usualHours, 1);
  const col = W / weeks.length;
  const y = (h: number) => BASE - (h / peak) * (BASE - TOP);
  // Consecutive weeks of the same phase share one label under the profile.
  const blocks = weeks.reduce<{ phase: PlanWeek["phase"]; from: number; n: number }[]>((all, w, i) => {
    const last = all.at(-1);
    if (last && last.phase === w.phase) return [...all.slice(0, -1), { ...last, n: last.n + 1 }];
    return [...all, { phase: w.phase, from: i, n: 1 }];
  }, []);
  const flag = projected != null ? `${dayLabel}, ${projected}` : dayLabel;
  const flagW = flag.length * 9.5 + 20;

  return (
    <figure className="rounded-md bg-white p-4 pb-2">
      <div className="overflow-x-auto">
        <svg viewBox={`-12 0 ${W + 24} 280`} className="block h-auto w-full min-w-[640px] overflow-visible" role="img"
          aria-label={`Training plan over ${weeks.length} weeks, peaking at ${peak} hours a week. Readiness ${score} today${projected != null ? `, about ${projected} on event day` : ""}.`}>
          {weeks.map((w, i) => (
            <rect key={w.index} x={i * col} y={y(w.targetHours)} width={Math.max(col - 2, 1)} height={BASE - y(w.targetHours)} fill={COLOURS[effort(w, usualHours)]}>
              <title>{`Week ${w.index + 1}: ${w.targetHours} hours`}</title>
            </rect>
          ))}
          {weeks.length <= 24 && weeks.map((w, i) => (
            <text key={w.index} x={i * col + col / 2 - 1} y={BASE - 8} textAnchor="middle" fontSize="13" fontWeight="800" fill="#fff">{w.targetHours}</text>
          ))}
          {blocks.map((b) => (
            <g key={b.from}>
              <line x1={b.from * col} x2={(b.from + b.n) * col - 2} y1={BASE + 8} y2={BASE + 8} stroke="#20262b" strokeWidth="3" />
              {b.n * col > 40 && (
                <>
                  <text x={(b.from + b.n / 2) * col} y={BASE + 28} textAnchor="middle" fontSize="15" fontWeight="700" fill="#20262b">{PHASE[b.phase]}</text>
                  <text x={(b.from + b.n / 2) * col} y={BASE + 46} textAnchor="middle" fontSize="13" fill="#5b6770">{b.n} week{b.n === 1 ? "" : "s"}</text>
                </>
              )}
            </g>
          ))}
          <circle cx="0" cy={y(weeks[0].targetHours)} r="9" fill="#20262b" stroke="#f5c400" strokeWidth="4" />
          <text x="14" y={y(weeks[0].targetHours) - 14} fontSize="15" fontWeight="800" fill="#20262b">You are here, {score}</text>
          <line x1={W} x2={W} y1={y(weeks.at(-1)!.targetHours)} y2="4" stroke="#20262b" strokeWidth="3" />
          <rect x={W - flagW} y="2" width={flagW} height="28" fill="#f5c400" />
          <text x={W - 10} y="22" textAnchor="end" fontSize="15" fontWeight="800" fill="#20262b">{flag}</text>
        </svg>
      </div>
      <figcaption className="flex flex-wrap gap-x-5 gap-y-1 px-1 pb-2 pt-1 text-sm text-muted">
        <span>Hours a week, coloured by how hard the week is for you:</span>
        {(Object.keys(COLOURS) as (keyof typeof COLOURS)[]).map((k) => (
          <span key={k}><i className="mr-1.5 inline-block h-3 w-3 rounded-sm align-[-1px]" style={{ background: COLOURS[k] }} />{k === "steep" ? "very hard" : k}</span>
        ))}
      </figcaption>
    </figure>
  );
}
