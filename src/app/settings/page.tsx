import { redirect } from "next/navigation";
import { currentUser } from "@/lib/session";
import { and, count, eq, max, min } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { Card } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { RideUpload } from "@/components/ride-upload";
import { deleteAccount, importStravaHistory, refreshStrava, saveSettings } from "@/app/actions";

// The history import runs as a server action on this page and can take a while.
export const maxDuration = 300;

const when = (d: Date) =>
  d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC";
const plural = (n: string, word: string) => `${n} ${word}${n === "1" ? "" : "s"}`;

function flash(q: Record<string, string | undefined>): { text: string; bad?: boolean } | null {
  if (q.saved) return { text: "Saved." };
  if (q.error === "1") return { text: "Some values were out of range. Nothing was changed.", bad: true };
  if (q.error === "no_strava") return { text: "Connect Strava first.", bad: true };
  if (q.error === "import_failed") return { text: "Strava did not answer part way through. Rides fetched so far are kept. Try again in a few minutes.", bad: true };
  const found = q.found && q.found !== "0" ? ` ${plural(q.found, "ride")} look like events: see your palmarès.` : "";
  if (q.synced != null) return { text: (q.synced === "0" ? "Already up to date." : `Refreshed ${plural(q.synced, "ride")}.`) + found };
  if (q.imported != null) return { text: `Imported ${plural(q.imported, "ride")} from Strava.` + found };
  return null;
}

const TOWNS: [string, number, number][] = [
  ["London", 51.51, -0.13], ["Birmingham", 52.48, -1.9], ["Manchester", 53.48, -2.24], ["Leeds", 53.8, -1.55],
  ["Sheffield", 53.38, -1.47], ["Liverpool", 53.41, -2.98], ["Newcastle", 54.98, -1.61], ["Bristol", 51.45, -2.59],
  ["Cardiff", 51.48, -3.18], ["Edinburgh", 55.95, -3.19], ["Glasgow", 55.86, -4.25], ["Belfast", 54.6, -5.93],
  ["Nottingham", 52.95, -1.15], ["Southampton", 50.9, -1.4], ["Norwich", 52.63, 1.3], ["Exeter", 50.72, -3.53],
  ["Cambridge", 52.2, 0.12], ["Oxford", 51.75, -1.26], ["Inverness", 57.48, -4.22], ["Carlisle", 54.89, -2.93],
];
const input = "mt-1 w-full rounded-md border border-black/20 bg-white px-3 py-2 text-sm";

export default async function Settings({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await currentUser();
  if (!user) redirect("/");
  const message = flash(await searchParams);
  const [[held], [token], [uploaded]] = await Promise.all([
    db
      .select({ rides: count(), first: min(schema.activities.startAt), last: max(schema.activities.startAt) })
      .from(schema.activities)
      .where(eq(schema.activities.userId, user.id)),
    db.select({ lastSyncAt: schema.stravaTokens.lastSyncAt }).from(schema.stravaTokens).where(eq(schema.stravaTokens.userId, user.id)),
    db
      .select({ rides: count() })
      .from(schema.activities)
      .where(and(eq(schema.activities.userId, user.id), eq(schema.activities.source, "upload"))),
  ]);
  const preset = TOWNS.find(([n]) => n === user.homeLabel);
  return (
    <div className="mx-auto max-w-xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      {message && (
        <p role="status" className={`rounded-lg border px-3 py-2 text-sm ${message.bad ? "border-red-300 bg-red-50" : "border-emerald-300 bg-emerald-50"}`}>{message.text}</p>
      )}
      <Card>
        <form action={saveSettings} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <label className="text-sm">FTP (watts)
              <input name="ftpWatts" type="number" min={50} max={600} defaultValue={user.ftpWatts ?? ""} placeholder="Estimated if blank" className={input} />
            </label>
            <label className="text-sm">Weight (kg)
              <input name="weightKg" type="number" min={30} max={200} step="0.1" defaultValue={user.weightKg ?? ""} className={input} />
            </label>
          </div>
          <label className="block text-sm">Home
            <select name="homePreset" defaultValue={preset ? `${preset[1]}|${preset[2]}|${preset[0]}` : "custom"} className={input}>
              <option value="custom">Custom coordinates (below)</option>
              {TOWNS.map(([n, lat, lng]) => <option key={n} value={`${lat}|${lng}|${n}`}>{n}</option>)}
            </select>
          </label>
          <div className="grid grid-cols-3 gap-4">
            <label className="text-sm">Latitude
              <input name="homeLat" type="number" step="0.001" defaultValue={preset ? "" : (user.homeLat ?? "")} className={input} />
            </label>
            <label className="text-sm">Longitude
              <input name="homeLng" type="number" step="0.001" defaultValue={preset ? "" : (user.homeLng ?? "")} className={input} />
            </label>
            <label className="text-sm">Label
              <input name="homeLabel" maxLength={80} defaultValue={preset ? "" : (user.homeLabel ?? "")} className={input} />
            </label>
          </div>
          <button className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-white">Save</button>
        </form>
      </Card>
      <Card>
        <h2 className="font-semibold">Your data</h2>
        <p className="mt-1 text-sm text-black/60">
          {held.rides === 0
            ? "No rides held yet."
            : `${held.rides.toLocaleString("en-GB")} rides held, from ${held.first!.getUTCFullYear()} to ${held.last!.getUTCFullYear()}${uploaded.rides ? `, ${uploaded.rides.toLocaleString("en-GB")} of them from an uploaded file` : ""}.`}
        </p>

        {user.stravaAthleteId && (
          <>
            <div className="mt-5 border-t border-black/10 pt-4">
              <h3 className="text-sm font-semibold">Refresh from Strava</h3>
              <p className="mt-1 text-sm text-black/60">
                Fetches only the rides added since the last sync{token?.lastSyncAt ? `, ${when(token.lastSyncAt)}` : ""}.
              </p>
              <form action={refreshStrava} className="mt-3 flex flex-wrap items-center">
                <SubmitButton variant="primary" pending="Refreshing" note="Asking Strava for new rides.">Refresh</SubmitButton>
              </form>
            </div>
            <div className="mt-5 border-t border-black/10 pt-4">
              <h3 className="text-sm font-semibold">Import Strava history</h3>
              <p className="mt-1 text-sm text-black/60">
                Fetches older rides, with their routes for the atlas, and looks for events among them. Safe to run again: rides are updated, never duplicated.
              </p>
              <form action={importStravaHistory} className="mt-3 flex flex-wrap items-center gap-2">
                <select name="range" defaultValue="5" className="rounded-md border border-black/20 bg-white px-3 py-1.5 text-sm" aria-label="How far back">
                  <option value="5">Last 5 years</option>
                  <option value="all">Everything on Strava</option>
                </select>
                <SubmitButton pending="Importing from Strava" note="This can take a minute or two for a long history. Keep this page open.">Import</SubmitButton>
              </form>
            </div>
          </>
        )}

        <div className="mt-5 border-t border-black/10 pt-4">
          <h3 className="text-sm font-semibold">Upload a Strava export</h3>
          <p className="mt-1 text-sm text-black/60">
            For rides you cannot fetch through a connection. On Strava, go to Settings, My Account, Download or Delete Your Account and request your archive.
            Unzip it and choose <span className="font-mono text-xs">activities.csv</span>. The file is read in your browser; only ride summaries are sent, so these rides have no route on the atlas.
          </p>
          <div className="mt-3">
            <RideUpload />
          </div>
        </div>
      </Card>
      <Card>
        <h2 className="font-semibold">Delete my data</h2>
        <p className="mt-1 text-sm text-black/60">Removes your rides, targets and settings, and revokes Strava access. This cannot be undone.</p>
        <form action={deleteAccount} className="mt-3">
          <button className="rounded-md border border-red-300 px-4 py-2 text-sm font-medium text-red-800 hover:bg-red-50">Delete everything</button>
        </form>
      </Card>
    </div>
  );
}
