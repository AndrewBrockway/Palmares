import type { RiderType } from "@/lib/profile/rider-type";

export function TraitBars({ type, dark = false }: { type: RiderType; dark?: boolean }) {
  const track = dark ? "bg-white/15" : "bg-black/10";
  const muted = dark ? "text-white/60" : "text-black/60";
  return (
    <ul className="space-y-3">
      {[...type.traits].sort((a, b) => b.score - a.score).map((t) => (
        <li key={t.key}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="font-medium">{t.label}</span>
            <span className={`font-mono ${muted}`}>{t.measured ? t.score : "n/a"}</span>
          </div>
          <div className={`mt-1 h-2 rounded-full ${track}`}>
            <div className={`h-2 rounded-full ${dark ? "bg-emerald-400" : "bg-accent"}`} style={{ width: `${t.score}%` }} />
          </div>
          <p className={`mt-1 text-xs ${muted}`}>{t.evidence}</p>
        </li>
      ))}
    </ul>
  );
}

export const typeTitle = (t: RiderType) =>
  t.secondary ? `${t.primary.label} with a streak of ${t.secondary.label.toLowerCase()}` : t.primary.label;
