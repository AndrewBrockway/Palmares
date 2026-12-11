import { redirect } from "next/navigation";
import { currentUser } from "@/lib/session";
import { and, count, eq, max, min } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { Card } from "@/components/ui";
import { RideUpload } from "@/components/ride-upload";
import { RideFileUpload } from "@/components/ride-file-upload";
import { HomePicker } from "@/components/home-picker";
import { deleteAccount, saveSettings } from "@/app/actions";
import { stravaStatus } from "@/lib/strava/client";
import { PoweredByStrava, StravaFetchNew, StravaImportHistory, stravaFlash } from "@/components/strava-fetch";

// The history import runs as a server action on this page and can take a while.
export const maxDuration = 300;

function flash(q: Record<string, string | undefined>): { text: React.ReactNode; bad?: boolean } | null {
  if (q.saved) return { text: "Saved." };
  if (q.error === "1") return { text: "Some values were out of range. Nothing was changed.", bad: true };
  return stravaFlash(q);
}

const input = "mt-1 w-full rounded-md border border-black/20 bg-white px-3 py-2 text-sm";

export default async function Settings({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await currentUser();
  if (!user) redirect("/");
  const message = flash(await searchParams);
  const [[held], strava, [uploaded]] = await Promise.all([
    db
      .select({ rides: count(), first: min(schema.activities.startAt), last: max(schema.activities.startAt) })
      .from(schema.activities)
      .where(eq(schema.activities.userId, user.id)),
    stravaStatus(user.id),
    db
      .select({ rides: count() })
      .from(schema.activities)
      .where(and(eq(schema.activities.userId, user.id), eq(schema.activities.source, "upload"))),
  ]);
  return (
    <div className="mx-auto max-w-xl space-y-6">
      <h1 className="text-4xl tracking-tight">Settings</h1>
      {message && (
        <p role="status" className={`border-l-4 bg-white px-3 py-2 text-sm ${message.bad ? "border-steep" : "border-easy"}`}>{message.text}</p>
      )}
      <Card>
        <h2 className="mb-3 font-semibold">About you</h2>
        <form action={saveSettings} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <label className="text-sm">FTP (watts)
              <input name="ftpWatts" type="number" min={50} max={600} defaultValue={user.ftpWatts ?? ""} placeholder="Estimated if blank" className={input} />
            </label>
            <label className="text-sm">Weight (kg)
              <input name="weightKg" type="number" min={30} max={200} step="0.1" defaultValue={user.weightKg ?? ""} className={input} />
            </label>
          </div>
          <button className="rounded border-2 border-ink bg-ink px-4 py-2 text-sm font-bold text-white hover:bg-sign hover:text-ink">Save</button>
        </form>
      </Card>
      <Card>
        <h2 className="mb-3 font-semibold">Where you ride from</h2>
        <HomePicker label={user.homeLabel} canDetect={held.rides > 0} />
      </Card>
      <Card>
        <h2 className="font-semibold">Your data</h2>
        <p className="mt-1 text-sm text-black/60">
          {held.rides === 0
            ? "No rides held yet."
            : `${held.rides.toLocaleString("en-GB")} ${held.rides === 1 ? "ride" : "rides"} held, from ${held.first!.getUTCFullYear()} to ${held.last!.getUTCFullYear()}${uploaded.rides ? `, ${uploaded.rides.toLocaleString("en-GB")} of them from an uploaded file` : ""}.`}
        </p>

        {user.stravaAthleteId && strava.connected && (
          <>
            <div className="mt-5 border-t border-black/10 pt-4">
              <h3 className="mb-1 text-sm font-semibold">Fetch from Strava</h3>
              <StravaFetchNew status={strava} back="/settings" />
            </div>
            <div className="mt-5 border-t border-black/10 pt-4">
              <h3 className="mb-1 text-sm font-semibold">Import Strava history</h3>
              <StravaImportHistory status={strava} />
            </div>
            <PoweredByStrava className="mt-5" />
          </>
        )}

        <div id="upload" className="mt-5 scroll-mt-6 border-t border-black/10 pt-4">
          <h3 className="text-sm font-semibold">Upload a ride file</h3>
          <p className="mt-1 text-sm text-black/60">
            One ride at a time, straight from your bike computer, Zwift or Garmin Connect. The file is read in your browser; only its summary and a simplified route are kept.
          </p>
          <div className="mt-3">
            <RideFileUpload />
          </div>
        </div>

        <div className="mt-5 border-t border-black/10 pt-4">
          <h3 className="text-sm font-semibold">Upload a Strava export</h3>
          <p className="mt-1 text-sm text-black/60">
            For rides you cannot fetch through a connection. On Strava, go to Settings, My Account, Download or Delete Your Account and request your archive.
            Unzip it and choose <span className=" text-xs">activities.csv</span>. The file is read in your browser; only ride summaries are sent, so these rides have no route on the atlas.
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
