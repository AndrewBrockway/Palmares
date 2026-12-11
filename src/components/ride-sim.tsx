"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Map as GlMap, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { buildCourse, buildTimeline, gradeBand, hasElevation, momentAt, parseGpx, resample, type Course, type Moment, type RawPoint } from "@/lib/sim/course";
import { groundHeights, TERRAIN_TILES } from "@/lib/sim/terrain";

const BAND = { down: "#7f8c96", easy: "#3e8e5a", steady: "#e9b200", hard: "#e2711d", steep: "#c62828" } as const;
const RATES = [1, 10, 30, 60] as const;
const MAPTILER = process.env.NEXT_PUBLIC_MAPTILER_KEY;
const SATELLITE = MAPTILER
  ? { tiles: [`https://api.maptiler.com/tiles/satellite-v2/{z}/{x}/{y}.jpg?key=${MAPTILER}`], maxzoom: 19, attribution: "© MapTiler © OpenStreetMap contributors" }
  : { tiles: ["https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg"], maxzoom: 14, attribution: "Sentinel-2 cloudless by EOX (contains modified Copernicus Sentinel data 2020)" };

const button = "rounded border-2 border-ink px-3 py-1.5 text-sm font-bold";
const clock = (s: number) => {
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;
};

export interface RideSimProps {
  /** A route to open straight away, such as one of the rider's own rides. */
  initial?: { name: string; points: [number, number][] } | null;
  defaultWatts: number;
  riderKg: number;
}

export function RideSim({ initial, defaultWatts, riderKg }: RideSimProps) {
  const [course, setCourse] = useState<Course | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [watts, setWatts] = useState(defaultWatts);
  const [rate, setRate] = useState<(typeof RATES)[number]>(30);
  const [playing, setPlaying] = useState(false);
  const [layer, setLayer] = useState<"satellite" | "map">("satellite");
  const [moment, setMoment] = useState<Moment | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [ready, setReady] = useState(false);

  const box = useRef<HTMLDivElement>(null);
  const map = useRef<GlMap | null>(null);
  const marker = useRef<Marker | null>(null);
  const seconds = useRef(0);
  const heading = useRef<number | null>(null);

  const timeline = useMemo(() => (course ? buildTimeline(course, watts, riderKg) : null), [course, watts, riderKg]);

  /** Turn raw points from any source into a course, borrowing ground height when the file has none. */
  const open = useCallback(async (points: RawPoint[], title: string) => {
    setNote(null);
    setPlaying(false);
    const even = resample(points);
    if (even.length < 4) {
      setBusy(null);
      return setNote("That file has no route in it. It needs a recorded track or a planned route.");
    }
    let heights: number[] | null = hasElevation(points) ? even.map((p) => p.ele ?? 0) : null;
    let message: string | null = null;
    if (!heights) {
      setBusy("Reading the height of the ground along the route");
      heights = await groundHeights(even);
      if (heights) message = "This route carries no elevation, so heights come from terrain data.";
      else {
        heights = even.map(() => 0);
        message = "Could not read elevation for this route, so it is shown flat.";
      }
    }
    const built = buildCourse(even.map((p, i) => ({ lat: p.lat, lng: p.lng, ele: heights[i] })));
    setBusy(null);
    if (!built) return setNote("That route is too short to ride.");
    seconds.current = 0;
    heading.current = null;
    setName(title);
    setNote(message);
    setCourse(built);
  }, []);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 60_000_000) return setNote("That file is over 60 MB. Export a single ride or route.");
    setBusy("Reading the file");
    const title = file.name.replace(/\.(gpx|fit)$/i, "");
    try {
      if (/\.fit$/i.test(file.name)) {
        const { parseFit } = await import("@/lib/sim/fit");
        await open(await parseFit(await file.arrayBuffer()), title);
      } else {
        const gpx = parseGpx(await file.text());
        await open(gpx.points, gpx.name ?? title);
      }
    } catch {
      setBusy(null);
      setNote("That file could not be read. It should be a .gpx or .fit file from a ride or a route planner.");
    }
  };

  useEffect(() => {
    if (!initial) return;
    const soon = setTimeout(() => void open(initial.points.map(([lat, lng]) => ({ lat, lng, ele: null })), initial.name), 0);
    return () => clearTimeout(soon);
  }, [initial, open]);

  // Build the map once there is a course to show, and rebuild it when the course changes.
  useEffect(() => {
    if (!course || !box.current) return;
    let gone = false;
    let made: GlMap | undefined;
    (async () => {
      const gl = await import("maplibre-gl");
      // The bundler cannot find the map worker on its own, so it is served from /public (see scripts/copy-map-worker.mjs).
      gl.setWorkerUrl("/maplibre-gl-worker.mjs");
      if (gone || !box.current) return;
      try {
        made = new gl.Map({
          container: box.current,
          center: [course.lng[0], course.lat[0]],
          zoom: 14.5,
          pitch: 68,
          maxPitch: 80,
          attributionControl: { compact: true },
          style: {
            version: 8,
            sources: {
              satellite: { type: "raster", tileSize: 256, ...SATELLITE },
              map: { type: "raster", tileSize: 256, tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"], maxzoom: 19, attribution: "© OpenStreetMap contributors" },
              ground: { type: "raster-dem", tileSize: 256, tiles: [TERRAIN_TILES], encoding: "terrarium", maxzoom: 14, attribution: "Terrain: Mapzen, AWS Open Data" },
              shade: { type: "raster-dem", tileSize: 256, tiles: [TERRAIN_TILES], encoding: "terrarium", maxzoom: 14 },
            },
            layers: [
              { id: "satellite", type: "raster", source: "satellite" },
              { id: "map", type: "raster", source: "map", layout: { visibility: "none" } },
              { id: "shade", type: "hillshade", source: "shade", paint: { "hillshade-exaggeration": 0.35 } },
            ],
            sky: { "sky-color": "#8fb8d8", "horizon-color": "#dfe9f0", "fog-color": "#dfe9f0", "fog-ground-blend": 0.6, "horizon-fog-blend": 0.6, "sky-horizon-blend": 0.8 },
          },
        });
      } catch {
        setMapError("This browser could not start the 3D view. It needs WebGL, which most recent browsers have switched on.");
        return;
      }
      const m: GlMap = made;
      m.on("load", () => {
        if (gone) return;
        m.setTerrain({ source: "ground", exaggeration: 1.3 });
        const line = course.lat.map((lat, i) => [course.lng[i], lat]);
        m.addSource("route", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: line } } });
        m.addLayer({ id: "route-edge", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#20262b", "line-width": 9, "line-opacity": 0.85 } });
        m.addLayer({ id: "route", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#f5c400", "line-width": 5 } });
        const dot = document.createElement("div");
        dot.style.cssText = "width:22px;height:22px;border-radius:50%;background:#20262b;border:4px solid #f5c400;box-shadow:0 0 0 2px #fff";
        marker.current = new gl.Marker({ element: dot }).setLngLat([course.lng[0], course.lat[0]]).addTo(m);
        map.current = m;
        setReady(true);
      });
    })();
    return () => {
      gone = true;
      setReady(false);
      marker.current = null;
      map.current = null;
      made?.remove();
    };
  }, [course]);

  useEffect(() => {
    const m = map.current;
    if (!m || !m.getLayer("satellite")) return;
    m.setLayoutProperty("satellite", "visibility", layer === "satellite" ? "visible" : "none");
    m.setLayoutProperty("map", "visibility", layer === "map" ? "visible" : "none");
  }, [layer, ready]);

  /** Move the rider and the camera to a point in the ride. */
  const show = useCallback((at: number) => {
    if (!course || !timeline) return;
    const now = momentAt(course, timeline, at);
    const m = map.current;
    if (m) {
      // Turn the camera towards the road gradually so bends do not snap the view.
      const from = heading.current ?? now.bearing;
      const turn = ((now.bearing - from + 540) % 360) - 180;
      heading.current = (from + turn * 0.08 + 360) % 360;
      marker.current?.setLngLat([now.lng, now.lat]);
      // The free satellite layer is 10 m imagery, so it is viewed from further back than the street map.
      m.jumpTo({ center: [now.lng, now.lat], bearing: heading.current, pitch: layer === "satellite" && !MAPTILER ? 62 : 68, zoom: layer === "satellite" && !MAPTILER ? 13.4 : 15 });
    }
    return now;
  }, [course, timeline, layer]);

  // The ride itself: advance the clock each frame and refresh the read-outs a few times a second.
  useEffect(() => {
    if (!course || !timeline) return;
    let frame = 0;
    let before = performance.now();
    let shown = 0;
    const tick = (t: number) => {
      const dt = Math.min(0.25, (t - before) / 1000);
      before = t;
      if (playing) seconds.current = Math.min(timeline.totalS, seconds.current + dt * rate);
      const now = show(seconds.current);
      if (now && t - shown > 200) {
        shown = t;
        setMoment(now);
        setElapsed(seconds.current);
        if (playing && seconds.current >= timeline.totalS) setPlaying(false);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [course, timeline, playing, rate, show]);

  // The elevation strip: one bar per slice of the route, coloured the way a roadbook colours gradient.
  const strip = useMemo(() => {
    if (!course) return null;
    const n = Math.min(300, course.ele.length);
    const per = course.ele.length / n;
    const lo = Math.min(...course.ele);
    const hi = Math.max(...course.ele, lo + 40);
    return Array.from({ length: n }, (_, k) => {
      const a = Math.floor(k * per);
      const b = Math.max(a + 1, Math.floor((k + 1) * per));
      const ele = Math.max(...course.ele.slice(a, b));
      const grade = ((course.ele[Math.min(b, course.ele.length - 1)] - course.ele[a]) / ((b - a) * course.stepM)) * 100;
      return { h: 8 + ((ele - lo) / (hi - lo)) * 92, fill: BAND[gradeBand(grade)] };
    });
  }, [course]);

  const scrub = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!course || !timeline || (e.type === "pointermove" && e.buttons !== 1)) return;
    const r = e.currentTarget.getBoundingClientRect();
    const f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    const i = Math.min(course.lat.length - 1, Math.round(f * (course.lat.length - 1)));
    seconds.current = timeline.at[i];
    heading.current = null;
  };

  const progress = course && moment ? moment.distanceM / course.distanceM : 0;
  const done = timeline != null && elapsed >= timeline.totalS;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3 rounded-md bg-white p-4">
        <label className={`${button} cursor-pointer bg-ink text-white hover:bg-sign hover:text-ink`}>
          Choose a GPX or FIT file
          <input type="file" accept=".gpx,.fit,application/gpx+xml" className="sr-only" onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        <p className="min-w-0 flex-1 text-sm text-muted">
          {busy ?? (name ? <>Loaded: <span className="font-bold text-ink">{name}</span></> : "The file is read in your browser and is not uploaded or kept.")}
        </p>
      </div>
      {note && <p role="status" className="border-l-4 border-steady bg-white px-3 py-2 text-sm">{note}</p>}

      {course && timeline && (
        <>
          <div className="relative overflow-hidden rounded-md bg-ink">
            <div ref={box} className="h-[58vh] min-h-[340px] w-full" />
            {mapError && <p className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-white">{mapError}</p>}
            {moment && (
              <dl className="sign-plate pointer-events-none absolute left-3 top-3 grid grid-cols-2 gap-x-5 gap-y-2 rounded-md px-4 py-3 sm:grid-cols-4">
                {[
                  [`${(moment.speedMs * 3.6).toFixed(0)} km/h`, "Speed"],
                  [`${moment.gradePct > 0 ? "+" : ""}${moment.gradePct.toFixed(1)}%`, "Gradient"],
                  [`${(moment.distanceM / 1000).toFixed(1)} km`, `of ${(course.distanceM / 1000).toFixed(1)} km`],
                  [`${Math.round(moment.ele)} m`, "Height"],
                ].map(([value, label]) => (
                  <div key={label}>
                    <dd className="text-2xl font-black leading-none tracking-tight">{value}</dd>
                    <dt className="mt-1 text-xs text-white/70">{label}</dt>
                  </div>
                ))}
              </dl>
            )}
          </div>

          <div className="rounded-md bg-white p-4">
            <svg viewBox="0 0 300 100" preserveAspectRatio="none" className="h-24 w-full cursor-pointer touch-none" role="img" aria-label="Elevation along the route. Drag to move along it." onPointerDown={scrub} onPointerMove={scrub}>
              {strip?.map((s, i) => <rect key={i} x={i * (300 / strip.length)} y={100 - s.h} width={300 / strip.length + 0.05} height={s.h} fill={s.fill} />)}
              <rect x="0" y="0" width={progress * 300} height="100" fill="#fff" opacity="0.45" />
              <line x1={progress * 300} x2={progress * 300} y1="0" y2="100" stroke="#20262b" strokeWidth="2" vectorEffect="non-scaling-stroke" />
            </svg>
            <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
              <span>{(course.distanceM / 1000).toFixed(1)} km, {Math.round(course.climbM).toLocaleString("en-GB")} m of climbing. Drag along the profile to jump.</span>
              {(["down", "easy", "steady", "hard", "steep"] as const).map((k) => (
                <span key={k}><i className="mr-1 inline-block h-2.5 w-2.5 rounded-sm align-[-1px]" style={{ background: BAND[k] }} />{{ down: "downhill", easy: "under 3%", steady: "3 to 6%", hard: "6 to 9%", steep: "over 9%" }[k]}</span>
              ))}
            </p>

            <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-3 border-t-2 border-paper pt-4">
              <button
                type="button"
                className={`${button} min-w-24 bg-ink text-white hover:bg-sign hover:text-ink`}
                onClick={() => {
                  if (done) seconds.current = 0;
                  setPlaying(!playing);
                }}
              >
                {playing ? "Pause" : done ? "Ride again" : elapsed > 0 ? "Carry on" : "Start riding"}
              </button>
              <div className="flex items-center gap-1" role="group" aria-label="Playback speed">
                {RATES.map((r) => (
                  <button key={r} type="button" aria-pressed={rate === r} className={`${button} ${rate === r ? "bg-sign" : "bg-white hover:bg-sign"}`} onClick={() => setRate(r)}>
                    {r === 1 ? "Real time" : `${r}x`}
                  </button>
                ))}
              </div>
              <label className="flex items-center gap-3 text-sm font-bold">
                Power
                <input type="range" min={80} max={400} step={5} value={watts} onChange={(e) => setWatts(Number(e.target.value))} className="w-40 accent-[#20262b]" />
                <span className="w-14">{watts} W</span>
              </label>
              <div className="flex items-center gap-1" role="group" aria-label="Ground">
                {(["satellite", "map"] as const).map((k) => (
                  <button key={k} type="button" aria-pressed={layer === k} className={`${button} ${layer === k ? "bg-sign" : "bg-white hover:bg-sign"}`} onClick={() => setLayer(k)}>
                    {k === "satellite" ? "Satellite" : "Map"}
                  </button>
                ))}
              </div>
            </div>
            <p className="mt-3 text-sm">
              At {watts} W this takes about <span className="font-bold">{clock(timeline.totalS)}</span> of riding
              {moment && !done && elapsed > 0 && <>, with <span className="font-bold">{clock(timeline.totalS - elapsed)}</span> to go</>}.
            </p>
          </div>
        </>
      )}
    </div>
  );
}
