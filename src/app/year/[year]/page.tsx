import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { currentUser } from "@/lib/session";
import { riderContext } from "@/lib/data";
import { loadAtlas } from "@/lib/atlas/data";
import { listRecord } from "@/lib/record/service";
import { buildYear, yearsWithRides, type BigDay, type Totals } from "@/lib/year/review";
import { TraitBars, typeTitle } from "@/components/rider-type";
import { Card, GradeBadge, formatDay, formatDuration } from "@/components/ui";

const n = (v: number) => Math.round(v).toLocaleString("en-GB");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DAY_MS = 86_400_000;

function Delta({ now, before, dark }: { now: number; before: number | undefined; dark?: boolean }) {
  if (!before) return null;
  const change = Math.round(((now - before) / before) * 100);
  const tone = change >= 0 ? (dark ? "text-emerald-300" : "text-emerald-700") : dark ? "text-amber-300" : "text-amber-700";
  return <span className={`text-xs font-medium ${tone}`}>{change >= 0 ? "▲" : "▼"} {Math.abs(change)}%</span>;
}

function Big({ label, value, unit, now, before }: { label: string; value: string; unit?: string; now: number; before?: number }) {
  return (
    <div>
      <p className="text-xs uppercase tracking-widest text-white/50">{label}</p>
      <p className="mt-1 text-4xl font-semibold tabular-nums tracking-tight md:text-5xl">
        {value}
        {unit && <span className="ml-1 text-lg font-normal text-white/60">{unit}</span>}
      </p>
      <Delta now={now} before={before} dark />
    </div>
  );
}

/** A year of days as a grid of weeks, shaded by distance. */
function Calendar({ year, days }: { year: number; days: Record<string, number> }) {
  const start = Date.UTC(year, 0, 1);
  const offset = (new Date(start).getUTCDay() + 6) % 7; // Monday first
  const total = (Date.UTC(year + 1, 0, 1) - start) / DAY_MS;
  const max = Math.max(1, ...Object.values(days));
  const cell = 13;
  const cells = [];
  for (let d = 0; d < total; d++) {
    const date = new Date(start + d * DAY_MS);
    const km = days[date.toISOString().slice(0, 10)] ?? 0;
    const col = Math.floor((d + offset) / 7);
    const row = (d + offset) % 7;
    // Square root keeps short rides visible next to the big days.
    const strength = km > 0 ? 0.25 + 0.75 * Math.sqrt(km / max) : 0;
    cells.push(
      <rect key={d} x={col * cell} y={row * cell} width={cell - 2} height={cell - 2} rx={2} fill={km > 0 ? `rgba(52, 211, 153, ${strength.toFixed(2)})` : "rgba(255,255,255,0.07)"}>
        <title>{`${formatDay(date)}: ${km > 0 ? `${Math.round(km)} km` : "no ride"}`}</title>
      </rect>,
    );
  }
  return (
    <svg viewBox={`0 0 ${54 * cell} ${7 * cell}`} className="w-full" role="img" aria-label={`Riding days in ${year}`}>
      {cells}
    </svg>
  );
}

function Bars({ values, labels, unit, highlight }: { values: number[]; labels: string[]; unit: string; highlight?: number | null }) {
  const max = Math.max(1, ...values);
  return (
    <div className="flex h-40 items-end gap-1.5">
      {values.map((v, i) => (
        <div key={i} className="flex h-full flex-1 flex-col items-center justify-end gap-1" title={`${labels[i]}: ${n(v)} ${unit}`}>
          <span className="font-mono text-[10px] text-black/50">{v >= 1 ? n(v) : ""}</span>
          <div className={`w-full rounded-t ${i === highlight ? "bg-accent" : "bg-accent/35"}`} style={{ height: `${(v / max) * 78}%`, minHeight: v > 0 ? 2 : 0 }} />
          <span className="text-[10px] text-black/50">{labels[i]}</span>
        </div>
      ))}
    </div>
  );
}

function FitnessLine({ points, peak }: { points: { date: Date; ctl: number }[]; peak: { date: Date; ctl: number } | null }) {
  if (points.length < 2) return <p className="text-sm text-black/60">Not enough riding to draw a curve.</p>;
  const w = 600;
  const h = 150;
  const max = Math.max(10, ...points.map((p) => p.ctl)) * 1.1;
  const x = (i: number) => (i / (points.length - 1)) * w;
  const y = (v: number) => h - (v / max) * h;
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.ctl).toFixed(1)}`).join(" ");
  const peakAt = peak ? points.findIndex((p) => p.date.getTime() === peak.date.getTime()) : -1;
  return (
    <svg viewBox={`0 -12 ${w} ${h + 14}`} className="w-full" role="img" aria-label="Fitness through the year">
      <path d={`${line} L${w},${h} L0,${h} Z`} fill="#0f5c4a" opacity={0.12} />
      <path d={line} fill="none" stroke="#0f5c4a" strokeWidth={2} />
      {peakAt >= 0 && (
        <>
          <circle cx={x(peakAt)} cy={y(peak!.ctl)} r={4} fill="#0f5c4a" />
          <text x={Math.min(w - 40, Math.max(40, x(peakAt)))} y={y(peak!.ctl) - 8} textAnchor="middle" fontSize={11} fill="#1c1b18">
            Peak {Math.round(peak!.ctl)}
          </text>
        </>
      )}
    </svg>
  );
}

function BigDayCard({ title, day, metric }: { title: string; day: BigDay | null; metric: (d: BigDay) => string }) {
  return (
    <Card>
      <p className="text-xs uppercase tracking-wide text-black/50">{title}</p>
      {day ? (
        <>
          <p className="mt-1 font-mono text-2xl font-semibold">{metric(day)}</p>
          <p className="mt-1 truncate text-sm">{day.name}</p>
          <p className="text-xs text-black/50">
            {formatDay(day.date)} · {Math.round(day.km)} km · {n(day.climbM)} m{day.isVirtual ? " · indoors" : ""}
          </p>
        </>
      ) : (
        <p className="mt-1 text-sm text-black/60">No rides yet</p>
      )}
    </Card>
  );
}

export default async function YearPage({ params }: { params: Promise<{ year: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/");
  const year = Number((await params).year);
  if (!Number.isInteger(year) || year < 1990 || year > 2100) notFound();

  const [ctx, atlas, record] = await Promise.all([riderContext(user), loadAtlas(user.id), listRecord(user.id, ["confirmed"])]);
  const years = yearsWithRides(ctx.activities);
  const r = buildYear(ctx.activities, year, ctx.metrics.ftpWatts, ctx.now);
  const t: Totals = r.totals;
  const p = r.previous;
  const events = record.filter((e) => e.activity.startAt.getUTCFullYear() === year);
  const newSquares = atlas.discoveredByYear[year] ?? 0;
  const outdoorHours = t.hours - r.indoor.hours;

  return (
    <div className="space-y-6">
      <nav className="flex flex-wrap items-center gap-2 text-sm" aria-label="Years">
        {years.map((y) => (
          <Link key={y} href={`/year/${y}`} className={`rounded-full px-3 py-1 ${y === year ? "bg-ink text-white" : "border border-black/15 hover:bg-black/5"}`}>
            {y}
          </Link>
        ))}
      </nav>

      <section className="rounded-2xl bg-ink p-6 text-white md:p-10">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-sm uppercase tracking-[0.3em] text-white/60">{user.displayName} · Palmarès</h1>
          <p className="text-sm text-white/60">{r.inProgress ? "Year so far" : "Year in review"}</p>
        </div>
        <p className="mt-2 text-7xl font-semibold tabular-nums tracking-tighter text-emerald-400 md:text-8xl">{year}</p>
        <p className="mt-2 text-xl font-medium">{typeTitle(r.riderType)}</p>

        <div className="mt-8 grid grid-cols-2 gap-x-6 gap-y-8 md:grid-cols-4">
          <Big label="Distance" value={n(t.km)} unit="km" now={t.km} before={p?.km} />
          <Big label="Climbing" value={n(t.climbM)} unit="m" now={t.climbM} before={p?.climbM} />
          <Big label="Time" value={n(t.hours)} unit="h" now={t.hours} before={p?.hours} />
          <Big label="Active days" value={String(t.activeDays)} now={t.activeDays} before={p?.activeDays} />
        </div>
        {p && <p className="mt-3 text-xs text-white/40">Arrows compare with {r.inProgress ? `the same point in ${year - 1}` : year - 1}.</p>}

        <div className="mt-8">
          <Calendar year={year} days={r.days} />
          <div className="mt-1 flex justify-between text-[10px] uppercase tracking-widest text-white/40">
            {MONTHS.map((m) => <span key={m}>{m}</span>)}
          </div>
        </div>

        {r.headlines.length > 0 && (
          <ul className="mt-8 grid gap-x-8 gap-y-2 text-sm text-white/85 md:grid-cols-2">
            {r.headlines.map((h) => (
              <li key={h} className="border-l-2 border-emerald-400/70 pl-3">{h}</li>
            ))}
          </ul>
        )}
      </section>

      {t.rides === 0 ? (
        <Card className="text-sm text-black/60">No rides recorded in {year}.</Card>
      ) : (
        <>
          <section className="grid gap-4 md:grid-cols-3">
            <BigDayCard title="Longest ride" day={r.longest} metric={(d) => `${Math.round(d.km)} km`} />
            <BigDayCard title="Most climbing" day={r.hilliest} metric={(d) => `${n(d.climbM)} m`} />
            <BigDayCard title="Longest in the saddle" day={r.longestTime} metric={(d) => formatDuration(d.hours * 3600)} />
          </section>

          <section className="grid gap-4 md:grid-cols-2">
            <Card>
              <h2 className="font-semibold">Month by month</h2>
              <p className="mb-3 text-sm text-black/60">Kilometres ridden</p>
              <Bars values={r.months.map((m) => m.km)} labels={MONTHS.map((m) => m[0])} unit="km" highlight={r.bestMonth} />
            </Card>
            <Card>
              <h2 className="font-semibold">Fitness through the year</h2>
              <p className="mb-3 text-sm text-black/60">Your 42-day training load, week by week</p>
              <FitnessLine points={r.fitness} peak={r.peakFitness} />
              <div className="flex justify-between text-[10px] uppercase tracking-widest text-black/40">
                <span>Jan</span>
                <span>{r.inProgress ? "Now" : "Dec"}</span>
              </div>
            </Card>
          </section>

          <section className="grid gap-4 md:grid-cols-2">
            <Card>
              <h2 className="font-semibold">When you ride</h2>
              <p className="mb-3 text-sm text-black/60">Hours by day of the week</p>
              <Bars values={r.weekdays} labels={DAYS} unit="h" />
            </Card>
            <Card>
              <h2 className="font-semibold">The numbers</h2>
              <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
                {[
                  ["Rides", n(t.rides)],
                  ["Longest streak", `${r.longestStreak} days`],
                  ["Rides over 100 km", String(r.rides100km)],
                  ["Rides over 100 miles", String(r.rides100mi)],
                  ["Everests climbed", r.everests.toFixed(1)],
                  ["New squares explored", n(newSquares)],
                  ["Outdoors", `${n(outdoorHours)} h`],
                  ["Indoors", `${n(r.indoor.hours)} h`],
                ].map(([k, v]) => (
                  <div key={k} className="flex items-baseline justify-between gap-2 border-b border-black/5 pb-1">
                    <dt className="text-black/60">{k}</dt>
                    <dd className="font-mono font-semibold">{v}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-3 text-xs text-black/50">
                Squares come from <Link href="/atlas" className="underline">your atlas</Link>.
              </p>
            </Card>
          </section>

          <section className="grid gap-4 md:grid-cols-2">
            <Card>
              <h2 className="font-semibold">Events ridden</h2>
              {events.length === 0 ? (
                <p className="mt-2 text-sm text-black/60">
                  None in your record for {year}. Add them from <Link href="/record" className="underline">your palmarès</Link>.
                </p>
              ) : (
                <ul className="mt-3 space-y-3">
                  {events.map((e) => (
                    <li key={e.p.id}>
                      <Link href={`/record/${e.p.id}`} className="flex items-center gap-3 hover:underline">
                        <GradeBadge grade={e.p.grade} />
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium">{e.event.name}</span>
                          <span className="block text-xs text-black/50">
                            {formatDay(e.activity.startAt)} · {Math.round(e.activity.distanceM / 1000)} km in {formatDuration(e.activity.movingTimeS)}
                          </span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card>
              <h2 className="font-semibold">Rider type in {year}</h2>
              <p className="mb-4 mt-1 text-sm text-black/60">{r.riderType.primary.blurb}</p>
              <TraitBars type={r.riderType} />
            </Card>
          </section>
        </>
      )}
    </div>
  );
}
