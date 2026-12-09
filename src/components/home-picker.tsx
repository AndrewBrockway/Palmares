"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import type { Place } from "@/lib/home/places";
import { detectHomeFromRides, setHome } from "@/app/actions";

const button = "inline-flex items-center gap-2 rounded-md border border-black/15 px-3 py-1.5 text-sm font-medium hover:bg-black/5 disabled:opacity-60";

export function HomePicker({ label, canDetect }: { label: string | null; canDetect: boolean }) {
  const [query, setQuery] = useState("");
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  const latest = useRef(0);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    const id = ++latest.current;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/places?q=${encodeURIComponent(q)}`);
        const data = (await res.json()) as { places: Place[] };
        if (id === latest.current) setPlaces(data.places);
      } catch {
        if (id === latest.current) setPlaces([]);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);

  const save = (work: () => Promise<{ label: string } | { error: string }>) =>
    startSaving(async () => {
      const r = await work();
      setMessage("error" in r ? r.error : `Home set to ${r.label}.`);
      if (!("error" in r)) {
        setQuery("");
        setPlaces(null);
      }
    });

  const locate = () => {
    if (!navigator.geolocation) return setMessage("This browser cannot share its location.");
    setMessage("Asking your browser for your location");
    navigator.geolocation.getCurrentPosition(
      (pos) => save(() => setHome({ lat: pos.coords.latitude, lng: pos.coords.longitude })),
      () => setMessage("Location was not shared. Search for your town instead."),
      { maximumAge: 600_000, timeout: 15_000 },
    );
  };
  const showList = query.trim().length >= 2 && places != null;

  return (
    <div>
      <p className="text-sm">
        Home: <span className="font-medium">{label ?? "not set"}</span>
      </p>
      <p className="mt-1 text-sm text-black/60">Used for distances to events and travel advice. We keep it to the nearest kilometre or so, never an address.</p>
      <label className="mt-3 block text-sm">
        Change it
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Town or UK postcode"
          autoComplete="off"
          role="combobox"
          aria-expanded={showList}
          aria-controls="home-places"
          className="mt-1 w-full rounded-md border border-black/20 bg-white px-3 py-2 text-sm"
        />
      </label>
      {showList && (
        <ul id="home-places" role="listbox" className="mt-1 overflow-hidden rounded-md border border-black/15 bg-white">
          {places.length === 0 && <li className="px-3 py-2 text-sm text-black/60">No places found. Try the nearest town.</li>}
          {places.map((p) => (
            <li key={`${p.label}${p.lat}${p.lng}`} role="option" aria-selected={false}>
              <button type="button" disabled={saving} onClick={() => save(() => setHome(p))} className="block w-full px-3 py-2 text-left text-sm hover:bg-accent-soft">
                <span className="font-medium">{p.label}</span>
                <span className="text-black/60"> · {p.detail}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={button} disabled={saving} onClick={locate}>Use my current location</button>
        {canDetect && (
          <button type="button" className={button} disabled={saving} onClick={() => save(detectHomeFromRides)}>Work it out from my rides</button>
        )}
      </div>
      {(saving || message) && <p role="status" className="mt-2 text-sm text-black/70">{saving ? "Saving" : message}</p>}
    </div>
  );
}
