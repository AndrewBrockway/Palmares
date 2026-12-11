/**
 * Ground height for routes whose file has no elevation, read from the open
 * Terrarium elevation tiles (AWS Open Data). Browser only: it decodes the
 * tiles on a canvas.
 */
const ZOOM = 12;
const SIZE = 256;
export const TERRAIN_TILES = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";

const tileX = (lng: number) => ((lng + 180) / 360) * 2 ** ZOOM;
const tileY = (lat: number) => {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** ZOOM;
};

function loadTile(x: number, y: number): Promise<Uint8ClampedArray | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = SIZE;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return resolve(null);
      ctx.drawImage(img, 0, 0);
      try {
        resolve(ctx.getImageData(0, 0, SIZE, SIZE).data);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = TERRAIN_TILES.replace("{z}", String(ZOOM)).replace("{x}", String(x)).replace("{y}", String(y));
  });
}

/** Heights in metres for each point, or null when the tiles could not be read. */
export async function groundHeights(points: { lat: number; lng: number }[]): Promise<number[] | null> {
  const wanted = new Map<string, [number, number]>();
  for (const p of points) {
    const x = Math.floor(tileX(p.lng));
    const y = Math.floor(tileY(p.lat));
    wanted.set(`${x}/${y}`, [x, y]);
  }
  if (wanted.size > 400) return null; // further than anyone rides in a day
  const tiles = new Map<string, Uint8ClampedArray | null>();
  const queue = [...wanted.entries()];
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let next = queue.pop(); next; next = queue.pop()) tiles.set(next[0], await loadTile(next[1][0], next[1][1]));
    }),
  );
  let missing = 0;
  let last = 0;
  const heights = points.map((p) => {
    const fx = tileX(p.lng);
    const fy = tileY(p.lat);
    const data = tiles.get(`${Math.floor(fx)}/${Math.floor(fy)}`);
    if (!data) { missing++; return last; }
    const px = Math.min(SIZE - 1, Math.floor((fx % 1) * SIZE));
    const py = Math.min(SIZE - 1, Math.floor((fy % 1) * SIZE));
    const i = (py * SIZE + px) * 4;
    last = data[i] * 256 + data[i + 1] + data[i + 2] / 256 - 32768;
    return last;
  });
  return missing > points.length * 0.2 ? null : heights;
}
