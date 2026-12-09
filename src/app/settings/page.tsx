import { redirect } from "next/navigation";
import { currentUser } from "@/lib/session";
import { Card } from "@/components/ui";
import { deleteAccount, saveSettings } from "@/app/actions";

const TOWNS: [string, number, number][] = [
  ["London", 51.51, -0.13], ["Birmingham", 52.48, -1.9], ["Manchester", 53.48, -2.24], ["Leeds", 53.8, -1.55],
  ["Sheffield", 53.38, -1.47], ["Liverpool", 53.41, -2.98], ["Newcastle", 54.98, -1.61], ["Bristol", 51.45, -2.59],
  ["Cardiff", 51.48, -3.18], ["Edinburgh", 55.95, -3.19], ["Glasgow", 55.86, -4.25], ["Belfast", 54.6, -5.93],
  ["Nottingham", 52.95, -1.15], ["Southampton", 50.9, -1.4], ["Norwich", 52.63, 1.3], ["Exeter", 50.72, -3.53],
  ["Cambridge", 52.2, 0.12], ["Oxford", 51.75, -1.26], ["Inverness", 57.48, -4.22], ["Carlisle", 54.89, -2.93],
];
const input = "mt-1 w-full rounded-md border border-black/20 bg-white px-3 py-2 text-sm";

export default async function Settings({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/");
  const { saved, error } = await searchParams;
  const preset = TOWNS.find(([n]) => n === user.homeLabel);
  return (
    <div className="mx-auto max-w-xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      {saved && <p className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm">Saved.</p>}
      {error && <p className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm">Some values were out of range. Nothing was changed.</p>}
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
        <h2 className="font-semibold">Delete my data</h2>
        <p className="mt-1 text-sm text-black/60">Removes your rides, targets and settings, and revokes Strava access. This cannot be undone.</p>
        <form action={deleteAccount} className="mt-3">
          <button className="rounded-md border border-red-300 px-4 py-2 text-sm font-medium text-red-800 hover:bg-red-50">Delete everything</button>
        </form>
      </Card>
    </div>
  );
}
