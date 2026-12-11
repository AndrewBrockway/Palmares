"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { fitRide, gpxRide, type FitData } from "@/lib/import/ride-file";
import { uploadRideFile } from "@/app/actions";

/** One ride from a GPX or FIT file, read in the browser. Only a summary is sent. */
export function RideFileUpload() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    setStatus(null);
    if (file.size > 60_000_000) return setError("That file is over 60 MB. Choose a single ride.");
    setBusy(true);
    try {
      const title = file.name.replace(/\.(gpx|fit)$/i, "").replace(/[_-]+/g, " ").trim() || "Uploaded ride";
      let ride;
      if (/\.fit$/i.test(file.name)) {
        const { default: FitParser } = await import("fit-file-parser");
        const fit = (await new FitParser({ force: true, lengthUnit: "m", speedUnit: "m/s" }).parseAsync(await file.arrayBuffer())) as FitData;
        ride = fitRide(fit, title);
      } else if (/\.gpx$/i.test(file.name)) {
        ride = gpxRide(await file.text(), title);
      } else {
        throw new Error("Choose a .gpx or .fit file.");
      }
      if ("error" in ride) throw new Error(ride.error);
      const r = await uploadRideFile(ride);
      if ("error" in r) throw new Error(r.error);
      const km = (ride.distanceM / 1000).toFixed(1);
      setStatus(
        `${r.added ? "Added" : "Updated"} ${ride.name}, ${km} km on ${new Date(ride.startAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}.` +
          (r.found ? " It looks like an event: see your palmarès." : ""),
      );
      router.refresh();
    } catch (e) {
      setError(e instanceof Error && e.message.length < 200 ? e.message : "That file could not be read.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <label className={`inline-flex cursor-pointer items-center gap-2 rounded border-2 border-ink bg-white px-3 py-1.5 text-sm font-bold hover:bg-sign ${busy ? "pointer-events-none opacity-60" : ""}`}>
        {busy && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />}
        {busy ? "Reading" : "Choose a GPX or FIT file"}
        <input
          type="file"
          accept=".gpx,.fit,application/gpx+xml"
          className="sr-only"
          disabled={busy}
          onChange={(e) => {
            void onFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </label>
      {status && <p role="status" className="mt-2 text-sm text-black/70">{status}</p>}
      {error && <p role="alert" className="mt-2 text-sm text-red-800">{error}</p>}
    </div>
  );
}
