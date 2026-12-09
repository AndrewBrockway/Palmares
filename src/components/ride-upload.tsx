"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { parseStravaCsv } from "@/lib/import/strava-csv";
import { finishUpload, uploadRides } from "@/app/actions";

const BATCH = 400;

/** Reads a Strava export file in the browser and sends the rides up in batches. */
export function RideUpload() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      if (/\.zip$/i.test(file.name)) throw new Error("Unzip the export first, then choose the activities.csv file inside it.");
      setStatus("Reading the file");
      const parsed = parseStravaCsv(await file.text());
      let added = 0;
      let skipped = 0;
      for (let i = 0; i < parsed.rides.length; i += BATCH) {
        setStatus(`Uploading rides ${i + 1} to ${Math.min(i + BATCH, parsed.rides.length)} of ${parsed.rides.length}`);
        const r = await uploadRides(parsed.rides.slice(i, i + BATCH));
        added += r.added;
        skipped += r.skipped;
      }
      setStatus("Looking for events among them");
      const { found } = await finishUpload();
      const parts = [`Added ${added} ride${added === 1 ? "" : "s"}.`];
      if (skipped) parts.push(`${skipped} already held.`);
      if (parsed.otherSports) parts.push(`${parsed.otherSports} non-cycling ${parsed.otherSports === 1 ? "activity" : "activities"} ignored.`);
      if (parsed.unreadable) parts.push(`${parsed.unreadable} ${parsed.unreadable === 1 ? "row" : "rows"} could not be read.`);
      if (found) parts.push(`${found} look like events: see your palmarès.`);
      setStatus(parts.join(" "));
      router.refresh();
    } catch (e) {
      setStatus(null);
      setError(e instanceof Error && e.message.length < 200 ? e.message : "The upload failed. Nothing more was added.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <label className={`inline-flex cursor-pointer items-center gap-2 rounded-md border border-black/15 px-3 py-1.5 text-sm font-medium hover:bg-black/5 ${busy ? "pointer-events-none opacity-60" : ""}`}>
        {busy && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />}
        {busy ? "Uploading" : "Choose activities.csv"}
        <input
          type="file"
          accept=".csv,text/csv"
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
