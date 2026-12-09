"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { GridLayer, Map as LeafletMap } from "leaflet";
import "leaflet/dist/leaflet.css";

const CELL_ZOOM = 14;
/** Below the square zoom, squares are merged into blocks of at least this many pixels. */
const BLOCKS_PER_TILE_LOG2 = 5;

type Mode = "heat" | "discovery";
interface Block { x: number; y: number; n: number; year: number }

const HEAT = ["#fcd34d", "#fb923c", "#ef4444", "#b91c1c", "#7f1d1d"];
const HEAT_STEPS = [1, 2, 5, 15, 40];
const YEAR_COLOURS = ["#1e3a8a", "#2563eb", "#0891b2", "#059669", "#65a30d", "#ca8a04", "#ea580c", "#dc2626"];

const heatColour = (n: number) => {
  let i = 0;
  while (i < HEAT_STEPS.length - 1 && n >= HEAT_STEPS[i + 1]) i++;
  return HEAT[i];
};

/** Squares grouped by the map tile they fall in, built once per zoom level. */
function makeIndex(cells: number[]) {
  const cache = new Map<number, Map<string, Block[]>>();
  return (z: number) => {
    let byTile = cache.get(z);
    if (byTile) return byTile;
    const level = Math.min(CELL_ZOOM, z + BLOCKS_PER_TILE_LOG2);
    const down = CELL_ZOOM - level;
    const perTile = level - z;
    const merged = new Map<string, Block>();
    for (let i = 0; i < cells.length; i += 4) {
      const x = cells[i] >> down;
      const y = cells[i + 1] >> down;
      const k = `${x},${y}`;
      const b = merged.get(k);
      if (b) {
        b.n = Math.max(b.n, cells[i + 2]);
        b.year = Math.min(b.year, cells[i + 3]);
      } else merged.set(k, { x, y, n: cells[i + 2], year: cells[i + 3] });
    }
    byTile = new Map();
    for (const b of merged.values()) {
      const k = `${b.x >> perTile},${b.y >> perTile}`;
      const list = byTile.get(k);
      if (list) list.push(b);
      else byTile.set(k, [b]);
    }
    cache.set(z, byTile);
    return byTile;
  };
}

export function AtlasMap({
  cells,
  years,
  centre,
  bounds,
}: {
  cells: number[];
  years: number[];
  centre: { lat: number; lng: number };
  bounds: { south: number; west: number; north: number; east: number };
}) {
  const el = useRef<HTMLDivElement>(null);
  const layer = useRef<GridLayer | null>(null);
  const map = useRef<LeafletMap | null>(null);
  const lastYear = years[years.length - 1];
  const [mode, setMode] = useState<Mode>("heat");
  const [upTo, setUpTo] = useState(lastYear);
  const [playing, setPlaying] = useState(false);
  const view = useRef({ mode, upTo });

  const yearColour = useMemo(() => {
    const m = new Map<number, string>();
    years.forEach((y, i) => {
      const at = years.length === 1 ? YEAR_COLOURS.length - 1 : Math.round((i / (years.length - 1)) * (YEAR_COLOURS.length - 1));
      m.set(y, YEAR_COLOURS[at]);
    });
    return m;
  }, [years]);

  const index = useMemo(() => makeIndex(cells), [cells]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (cancelled || !el.current) return;
      const m = L.map(el.current, { minZoom: 3, maxZoom: 15, zoomSnap: 1, worldCopyJump: true });
      map.current = m;
      // Open on the home patch, not the whole world: one trip abroad should not shrink everything.
      const span = Math.max(bounds.north - bounds.south, bounds.east - bounds.west);
      if (span < 3) m.fitBounds([[bounds.south, bounds.west], [bounds.north, bounds.east]], { padding: [24, 24] });
      else m.setView([centre.lat, centre.lng], 9);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        className: "atlas-basemap",
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(m);

      const Squares = L.GridLayer.extend({
        createTile(coords: { x: number; y: number; z: number }) {
          const canvas = document.createElement("canvas");
          canvas.width = canvas.height = 256;
          const ctx = canvas.getContext("2d")!;
          const { mode, upTo } = view.current;
          const z = Math.min(coords.z, CELL_ZOOM);
          const shift = coords.z - z; // above the square zoom, one square spans several tiles
          const blocks = index(z).get(`${coords.x >> shift},${coords.y >> shift}`);
          if (!blocks) return canvas;
          const level = Math.min(CELL_ZOOM, z + BLOCKS_PER_TILE_LOG2);
          const perTile = 2 ** (level - z);
          const size = (256 / perTile) * 2 ** shift;
          const gap = size >= 12 ? 1 : 0;
          ctx.globalAlpha = 0.62;
          for (const b of blocks) {
            if (b.year > upTo) continue;
            ctx.fillStyle = mode === "heat" ? heatColour(b.n) : (yearColour.get(b.year) ?? "#000");
            const px = (b.x % perTile) * size - (coords.x % 2 ** shift) * 256;
            const py = (b.y % perTile) * size - (coords.y % 2 ** shift) * 256;
            ctx.fillRect(px + gap, py + gap, size - gap * 2, size - gap * 2);
          }
          return canvas;
        },
      });
      const g = new (Squares as unknown as new (o: object) => GridLayer)({ updateWhenZooming: false });
      g.addTo(m);
      layer.current = g;

      const lookup = new Map<string, [number, number]>();
      for (let i = 0; i < cells.length; i += 4) lookup.set(`${cells[i]},${cells[i + 1]}`, [cells[i + 2], cells[i + 3]]);
      m.on("click", (e) => {
        const n = 2 ** CELL_ZOOM;
        const x = Math.floor(((e.latlng.lng + 180) / 360) * n);
        const r = (e.latlng.lat * Math.PI) / 180;
        const y = Math.floor(((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * n);
        const hit = lookup.get(`${x},${y}`);
        L.popup()
          .setLatLng(e.latlng)
          .setContent(hit ? `Ridden ${hit[0]} time${hit[0] === 1 ? "" : "s"}, first in ${hit[1]}` : "You have not ridden this square yet")
          .openOn(m);
      });
    })();
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
      layer.current = null;
    };
  }, [cells, index, centre, bounds, yearColour]);

  useEffect(() => {
    view.current = { mode, upTo };
    layer.current?.redraw();
  }, [mode, upTo]);

  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => {
      setUpTo((y) => {
        const next = years[years.indexOf(y) + 1];
        if (next == null) {
          setPlaying(false);
          return y;
        }
        return next;
      });
    }, 1300);
    return () => clearInterval(id);
  }, [playing, years]);

  const play = () => {
    setMode("discovery");
    setUpTo(years[0]);
    setPlaying(true);
  };
  const tab = (m: Mode, label: string) => (
    <button
      onClick={() => setMode(m)}
      aria-pressed={mode === m}
      className={`rounded-md px-3 py-1.5 text-sm ${mode === m ? "bg-ink text-white" : "border border-black/15 hover:bg-black/5"}`}
    >
      {label}
    </button>
  );

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {tab("heat", "How often")}
        {tab("discovery", "When discovered")}
        {years.length > 1 && (
          <>
            <button onClick={playing ? () => setPlaying(false) : play} className="rounded-md border border-black/15 px-3 py-1.5 text-sm hover:bg-black/5">
              {playing ? "Pause" : "Replay my map growing"}
            </button>
            <label className="ml-auto flex items-center gap-2 text-sm text-black/60">
              Up to <span className="font-mono text-ink">{upTo}</span>
              <input
                type="range"
                min={0}
                max={years.length - 1}
                value={years.indexOf(upTo)}
                onChange={(e) => {
                  setPlaying(false);
                  setUpTo(years[Number(e.target.value)]);
                }}
              />
            </label>
          </>
        )}
      </div>
      <div ref={el} className="h-[68vh] min-h-[420px] w-full overflow-hidden rounded-xl border border-black/10 bg-[#e8e6e0]" />
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-black/60">
        {mode === "heat"
          ? HEAT.map((c, i) => (
              <span key={c} className="flex items-center gap-1">
                <i className="inline-block h-3 w-3 rounded-sm" style={{ background: c }} />
                {i === HEAT.length - 1 ? `${HEAT_STEPS[i]}+ rides` : HEAT_STEPS[i + 1] - HEAT_STEPS[i] === 1 ? `${HEAT_STEPS[i]}` : `${HEAT_STEPS[i]} to ${HEAT_STEPS[i + 1] - 1}`}
              </span>
            ))
          : years.map((y) => (
              <span key={y} className={`flex items-center gap-1 ${y > upTo ? "opacity-30" : ""}`}>
                <i className="inline-block h-3 w-3 rounded-sm" style={{ background: yearColour.get(y) }} />
                {y}
              </span>
            ))}
        <span className="ml-auto">Tap a square for its history</span>
      </div>
    </div>
  );
}
