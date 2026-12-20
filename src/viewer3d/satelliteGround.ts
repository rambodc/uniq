// Stitches a crisp 5x5 grid of Esri World Imagery satellite tiles centered on a well's GPS coordinates
// into a true-north Three.js ground plane scaled in exact metres for that latitude.
import { CanvasTexture, Mesh, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace } from "three";
import { FLOOR_STACK } from "./floorStack";

const TILE_URL = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile";
const EARTH_CIRCUMFERENCE = 40075016.686;

function lonLatToTile(lon: number, lat: number, z: number) {
  const n = 2 ** z;
  const x = ((lon + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return { x, y };
}

function loadTile(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    const timer = setTimeout(() => resolve(null), 10000);
    img.onload = () => { clearTimeout(timer); resolve(img); };
    img.onerror = () => { clearTimeout(timer); resolve(null); };
    img.src = url;
  });
}

function drawFallback(ctx: CanvasRenderingContext2D, size: number) {
  ctx.fillStyle = "#4d5942";
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = "#8a857b";
  const pad = size * 0.16;
  ctx.fillRect((size - pad) / 2, (size - pad) / 2, pad, pad);
}

export interface SatellitePadMesh {
  mesh: Mesh;
  spanMetres: number;
  dispose(): void;
}

/** Builds a true-north satellite ground plane (-Z = North, +X = East) centered on (lat, lon) beneath the lease mat. */
export async function createSatellitePad(lat: number, lon: number, zoom = 17): Promise<SatellitePadMesh> {
  const grid = 5;
  const tilePx = 256;
  const size = grid * tilePx;
  const { x, y } = lonLatToTile(lon, lat, zoom);
  const cx = Math.floor(x), cy = Math.floor(y);
  const fracX = x - cx, fracY = y - cy;
  const half = Math.floor(grid / 2);

  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  drawFallback(ctx, size);

  const jobs: Promise<{ dx: number; dy: number; img: HTMLImageElement | null }>[] = [];
  for (let dy = -half; dy <= half; dy++) {
    for (let dx = -half; dx <= half; dx++) {
      const tx = cx + dx, ty = cy + dy;
      const url = TILE_URL + "/" + zoom + "/" + ty + "/" + tx;
      jobs.push(loadTile(url).then((img) => ({ dx, dy, img })));
    }
  }
  const results = await Promise.all(jobs);
  let loaded = 0;
  for (const { dx, dy, img } of results) {
    if (!img) continue;
    loaded++;
    const px = Math.round((dx + half + 0.5 - fracX) * tilePx);
    const py = Math.round((dy + half + 0.5 - fracY) * tilePx);
    ctx.drawImage(img, px, py, tilePx, tilePx);
  }

  if (loaded > 0) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.34, size / 2, size / 2, size * 0.5);
    grad.addColorStop(0, "rgba(0,0,0,0)");
    grad.addColorStop(1, "rgba(74,80,72,0.92)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }

  const metresPerTile = (EARTH_CIRCUMFERENCE * Math.cos((lat * Math.PI) / 180)) / (2 ** zoom);
  const spanMetres = Math.max(1200, metresPerTile * grid * 1.4);

  await new Promise<void>((r) => requestAnimationFrame(() => r()));
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;

  // The plane is enlarged to cover the whole prairie out to the horizon; UVs are scaled so the imagery keeps its
  // true metre scale and the darkened outer edge texels clamp-extend to the horizon (no prairie needed underneath).
  const planeSpan = Math.max(spanMetres, FLOOR_STACK.satelliteHalfSpan * 2);
  const geo = new PlaneGeometry(planeSpan, planeSpan);
  {
    const uv = geo.getAttribute("uv"), k = planeSpan / spanMetres;
    for (let i = 0; i < uv.count; i++) { uv.setXY(i, (uv.getX(i) - 0.5) * k + 0.5, (uv.getY(i) - 0.5) * k + 0.5); }
    uv.needsUpdate = true;
  }
  geo.rotateX(-Math.PI / 2);
  const mat = new MeshStandardMaterial({ map: tex, roughness: 0.96, metalness: 0.0 });
  const mesh = new Mesh(geo, mat);
  mesh.name = "Satellite_WellPad";
  // FLOOR_STACK: below the lease pad slab bottom (-0.18) and, while shown, the prairie is hidden entirely.
  mesh.position.y = FLOOR_STACK.satelliteMapY;
  mesh.renderOrder = 0;
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;

  return {
    mesh,
    spanMetres,
    dispose() { geo.dispose(); tex.dispose(); mat.dispose(); },
  };
}
