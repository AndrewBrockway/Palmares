// MapLibre runs its tile work in a web worker loaded by URL. Copy that file into
// /public after install so the ride page can point at it.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";

const from = "node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs";
if (existsSync(from)) {
  mkdirSync("public", { recursive: true });
  copyFileSync(from, "public/maplibre-gl-worker.mjs");
}
