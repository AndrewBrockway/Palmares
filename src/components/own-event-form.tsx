"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import type { Place } from "@/lib/home/places";
import { saveOwnEvent } from "@/app/actions";

const input = "mt-1 w-full rounded-md border border-black/20 bg-white px-3 py-2 text-sm";

export interface OwnEventValues {
  name: string;
  kind: string;
  date: string;
  start: Place | null;
  finish: Place | null;
  distanceKm: string;
  elevationM: string;
  surface: string;
  cutoffHours: string;
  url: string;
}

/** Type-ahead for a town or UK postcode. Shows the chosen place until the rider changes it. */
function PlaceField({ id, label, hint, value, onChange }: { id: string; label: string; hint?: string; value: Place | null; onChange: (p: Place | null) => void }) {
  const [query, setQuery] = useState("");
  const [places, setPlaces] = useState<Place[] | null>(null);
  const latest = useRef(0);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    const n = ++latest.current;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/places?q=${encodeURIComponent(q)}`);
        const data = (await res.json()) as { places: Place[] };
        if (n === latest.current) setPlaces(data.places);
      } catch {
        if (n === latest.current) setPlaces([]);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);

  if (value) {
    return (
      <div className="text-sm">
        <span>{label}</span>
        <div className="mt-1 flex items-center justify-between gap-3 rounded-md border border-black/20 bg-white px-3 py-2">
          <span><span className="font-medium">{value.label}</span>{value.detail &&<span className="text-black/60">, {value.detail}</span>}</span>
          <button type="button" className="text-accent underline" onClick={() => { onChange(null); setQuery(""); setPlaces(null); }}>Change</button>
        </div>
      </div>
    );
  }
  const showList = query.trim().length >= 2 && places != null;
  return (
    <div>
      <label className="block text-sm" htmlFor={id}>{label}</label>
      <input
        id={id}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Town or UK postcode"
        autoComplete="off"
        role="combobox"
        aria-expanded={showList}
        aria-controls={`${id}-list`}
        className={input}
      />
      {hint && <p className="mt-1 text-xs text-black/55">{hint}</p>}
      {showList && (
        <ul id={`${id}-list`} role="listbox" className="mt-1 overflow-hidden rounded-md border border-black/15 bg-white">
          {places.length === 0 && <li className="px-3 py-2 text-sm text-black/60">No places found. Try the nearest town.</li>}
          {places.map((p) => (
            <li key={`${p.label}${p.lat}${p.lng}`} role="option" aria-selected={false}>
              <button type="button" onClick={() => onChange(p)} className="block w-full px-3 py-2 text-left text-sm hover:bg-accent-soft">
                <span className="font-medium">{p.label}</span>
               <span className="text-black/60">, {p.detail}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function OwnEventForm({ kinds, surfaces, initial, slug }: {
  kinds: [string, string][];
  surfaces: [string, string][];
  initial: OwnEventValues;
  /** Set when changing an event the rider already added. */
  slug?: string;
}) {
  const [v, setV] = useState(initial);
  const [pointToPoint, setPointToPoint] = useState(initial.finish != null);
  const [signedUp, setSignedUp] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  const set = <K extends keyof OwnEventValues>(k: K, value: OwnEventValues[K]) => setV((old) => ({ ...old, [k]: value }));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!v.start) return setError("Choose where it starts from the list.");
    if (pointToPoint && !v.finish) return setError("Choose where it finishes, or untick the finish box.");
    setError(null);
    startSaving(async () => {
      const r = await saveOwnEvent({ ...v, finish: pointToPoint ? v.finish : null, signedUp }, slug);
      if (r?.error) setError(r.error);
    });
  };

  return (
    <form onSubmit={submit} className="space-y-5">
      <label className="block text-sm">
        Name
        <input required minLength={3} maxLength={80} value={v.name} onChange={(e) => set("name", e.target.value)} placeholder="Carten 100" className={input} />
      </label>
      <div className="grid gap-5 sm:grid-cols-2">
        <label className="block text-sm">
          What kind of ride
          <select value={v.kind} onChange={(e) => set("kind", e.target.value)} className={input}>
            {kinds.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        <label className="block text-sm">
          Date
          <input type="date" value={v.date} onChange={(e) => set("date", e.target.value)} className={input} />
          <span className="mt-1 block text-xs text-black/55">Leave blank if it is not announced. A past date is fine for a ride you have done.</span>
        </label>
      </div>
      <PlaceField id="start" label="Where it starts" value={v.start} onChange={(p) => set("start", p)} />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={pointToPoint} onChange={(e) => setPointToPoint(e.target.checked)} />
        It finishes somewhere else
      </label>
      {pointToPoint && (
        <PlaceField id="finish" label="Where it finishes" hint="Used for travel advice, so you know to plan the trip home." value={v.finish} onChange={(p) => set("finish", p)} />
      )}
      <div className="grid gap-5 sm:grid-cols-3">
        <label className="block text-sm">
          Distance, km
          <input required type="number" inputMode="decimal" min={1} max={2500} step="any" value={v.distanceKm} onChange={(e) => set("distanceKm", e.target.value)} className={input} />
        </label>
        <label className="block text-sm">
          Climbing, m
          <input type="number" inputMode="decimal" min={0} max={40000} step="any" value={v.elevationM} onChange={(e) => set("elevationM", e.target.value)} placeholder="If you know it" className={input} />
        </label>
        <label className="block text-sm">
          Time limit, hours
          <input type="number" inputMode="decimal" min={0.5} max={200} step="any" value={v.cutoffHours} onChange={(e) => set("cutoffHours", e.target.value)} placeholder="If there is one" className={input} />
        </label>
      </div>
      <label className="block text-sm">
        Surface
        <select value={v.surface} onChange={(e) => set("surface", e.target.value)} className={input}>
          {surfaces.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </label>
      <label className="block text-sm">
        Website
        <input type="url" maxLength={300} value={v.url} onChange={(e) => set("url", e.target.value)} placeholder="https://" className={input} />
      </label>
      {!slug && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={signedUp} onChange={(e) => setSignedUp(e.target.checked)} />
          I have signed up
        </label>
      )}
      {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
      <div className="flex items-center gap-4">
        <button type="submit" disabled={saving} className="rounded border-2 border-ink bg-ink px-4 py-2 text-sm font-bold text-white hover:bg-sign hover:text-ink disabled:opacity-60">
          {saving ? "Saving" : slug ? "Save changes" : "Add event"}
        </button>
        <Link href={slug ? `/events/${slug}` : "/events"} className="text-sm text-black/60 underline">Cancel</Link>
      </div>
    </form>
  );
}
