import Link from "next/link";
import { fetchFromStrava } from "@/app/actions";
import type { StravaStatus } from "@/lib/strava/client";
import { SubmitButton } from "@/components/submit-button";
import { LocalTime } from "@/components/local-time";

type Back = "/" | "/settings";
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** What happened after a fetch, read from the page's query string. */
export function stravaFlash(q: Record<string, string | undefined>): { text: React.ReactNode; bad?: boolean } | null {
  if (q.error === "no_strava") return { text: "Connect Strava first.", bad: true };
  if (q.error === "import_failed") return { text: "Strava did not answer. Rides fetched so far are kept. Try again in a few minutes.", bad: true };
  const fetched = q.fetched != null ? Number(q.fetched) : null;
  const found = Number(q.found ?? 0);
  const events = found ? ` ${plural(found, "ride")} look like events: see your palmarès.` : "";
  if (q.limit && q.until) {
    const got = fetched ? `Fetched ${plural(fetched, "ride")} before ` : "";
    const rest = q.paused ? " Press Carry on importing then to fetch the rest." : "";
    return {
      bad: !fetched,
      text: (
        <>
          {got}
          Palmarès reached its Strava allowance, which is shared by every rider. It frees up at <LocalTime iso={q.until} withDay={q.limit === "day"} />.
          {rest}
          {events}
        </>
      ),
    };
  }
  if (fetched != null) return { text: (fetched === 0 ? "No new rides on Strava." : `Fetched ${plural(fetched, "ride")} from Strava.`) + events };
  return null;
}

function Limited({ status, back }: { status: StravaStatus; back: Back }) {
  if (status.budget.ok) return null;
  return (
    <p className="mt-3 border-l-4 border-steady bg-accent-soft px-3 py-2 text-sm">
      Strava limits how often Palmarès can ask for rides, across all riders, and that allowance is used up
      {status.budget.window === "day" ? " for today" : " for the next few minutes"}. Fetching opens again at{" "}
      <LocalTime iso={status.budget.until.toISOString()} withDay={status.budget.window === "day"} />. Until then you can{" "}
      {back === "/settings" ? <a href="#upload" className="font-bold underline">upload your rides from a file</a> : <Link href="/settings#upload" className="font-bold underline">upload your rides from a file</Link>}.
    </p>
  );
}

function Fetch({ what, back, children, variant = "primary", disabled, pending, note }: { what: string; back: Back; children: React.ReactNode; variant?: "primary" | "secondary"; disabled: boolean; pending: string; note?: string }) {
  return (
    <form action={fetchFromStrava}>
      <input type="hidden" name="what" value={what} />
      <input type="hidden" name="back" value={back} />
      <SubmitButton variant={variant} disabled={disabled} pending={pending} note={note}>{children}</SubmitButton>
    </form>
  );
}

/** The button for fetching new rides, greyed out when Strava's allowance is used up. */
export function StravaFetchNew({ status, back }: { status: StravaStatus; back: Back }) {
  const blocked = !status.budget.ok;
  const since = status.lastSyncAt;
  return (
    <div>
      <p className="text-sm text-black/60">
        {!since && "Brings in your last six months of rides. Older rides can be imported afterwards."}
        {since && status.waiting > 0 && <>Strava has told us about {plural(status.waiting, "new or changed ride")} since your last fetch.</>}
        {since && status.waiting === 0 && status.upToDate && <>Strava has not reported any new rides since your last fetch, <LocalTime iso={since.toISOString()} withDay />.</>}
        {since && status.waiting === 0 && !status.upToDate && <>Fetches the rides added since your last fetch, <LocalTime iso={since.toISOString()} withDay />.</>}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {status.upToDate ? (
          <>
            <button disabled className="rounded-md border-2 border-ink px-3 py-1.5 text-sm font-bold opacity-60">Up to date</button>
            <Fetch what="new" back={back} variant="secondary" disabled={blocked} pending="Checking">Check anyway</Fetch>
          </>
        ) : (
          <Fetch what="new" back={back} disabled={blocked} pending="Fetching" note="Asking Strava for your rides.">
            {!since ? "Fetch my rides" : status.waiting > 0 ? `Fetch ${plural(status.waiting, "ride")}` : "Fetch new rides"}
          </Fetch>
        )}
      </div>
      <Limited status={status} back={back} />
    </div>
  );
}

/** Older rides, five years or everything, carried on where it stopped if the allowance ran out. */
export function StravaImportHistory({ status }: { status: StravaStatus }) {
  const blocked = !status.budget.ok;
  if (status.importPaused) {
    return (
      <div>
        <p className="text-sm text-black/60">Your last import stopped when Palmarès reached its Strava allowance. Rides fetched so far are kept.</p>
        <div className="mt-3">
          <Fetch what="resume" back="/settings" disabled={blocked} pending="Importing from Strava" note="This can take a minute or two. Keep this page open.">Carry on importing</Fetch>
        </div>
      </div>
    );
  }
  return (
    <div>
      <p className="text-sm text-black/60">
        Fetches older rides, with their routes for the atlas, and looks for events among them. Safe to run again: rides are updated, never duplicated. Each 100 rides is one
        request from the allowance Strava gives Palmarès, so start with five years.
      </p>
      <form action={fetchFromStrava} className="mt-3 flex flex-wrap items-center gap-2">
        <input type="hidden" name="back" value="/settings" />
        <select name="what" defaultValue="history" disabled={blocked} className="rounded-md border border-black/20 bg-white px-3 py-1.5 text-sm disabled:opacity-60" aria-label="How far back">
          <option value="history">Last 5 years</option>
          <option value="all">Everything on Strava</option>
        </select>
        <SubmitButton disabled={blocked} pending="Importing from Strava" note="This can take a minute or two for a long history. Keep this page open.">Import</SubmitButton>
      </form>
    </div>
  );
}

/** Strava's own mark, kept smaller than the Palmarès name as their guidelines ask. */
export function PoweredByStrava({ tone = "black", className = "" }: { tone?: "black" | "white"; className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/strava/powered-by-strava-${tone}.svg`} alt="Powered by Strava" width={146} height={15} className={`h-[15px] w-auto ${className}`} />;
}
