/** Reads OpenStreetMap vector tiles (OpenMapTiles schema, via OpenFreeMap) for Cesium overlays and building footprints. */
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { TILES } from '../services';
import type { LngLat } from './geo';

export type Geo =
  | { type: 'Point'; coordinates: LngLat } | { type: 'MultiPoint'; coordinates: LngLat[] }
  | { type: 'LineString'; coordinates: LngLat[] } | { type: 'MultiLineString'; coordinates: LngLat[][] }
  | { type: 'Polygon'; coordinates: LngLat[][] } | { type: 'MultiPolygon'; coordinates: LngLat[][][] };
export type TileFeature = { id: string; props: Record<string, string | number | boolean>; geometry: Geo };

export const MAX_Z = 14;
let template: Promise<string> | undefined;
const tiles = new Map<string, Promise<VectorTile | null>>();

export function tileOf([lon, lat]: LngLat, z: number) {
  const n = 2 ** z;
  return { z, x: Math.floor(((lon + 180) / 360) * n), y: Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n) };
}

function load(z: number, x: number, y: number) {
  const key = `${z}/${x}/${y}`;
  if (!tiles.has(key)) {
    template ??= fetch(TILES.vector).then((r) => r.json()).then((j) => j.tiles[0] as string);
    tiles.set(key, template
      .then((t) => fetch(t.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y))))
      .then(async (r) => (r.ok ? new VectorTile(new PbfReader(new Uint8Array(await r.arrayBuffer()))) : null))
      .catch(() => { tiles.delete(key); return null; }));
  }
  return tiles.get(key)!;
}

/** Features of one source layer in one tile, as lon/lat GeoJSON-style geometry. */
export async function tileFeatures(z: number, x: number, y: number, layer: string): Promise<TileFeature[]> {
  const vt = await load(z, x, y);
  const l = vt?.layers[layer];
  if (!l) return [];
  const out: TileFeature[] = [];
  for (let i = 0; i < l.length; i++) {
    const f = l.feature(i).toGeoJSON(x, y, z) as unknown as { properties: TileFeature['props']; geometry: Geo };
    out.push({ id: `${z}/${x}/${y}/${layer}/${i}`, props: f.properties, geometry: f.geometry });
  }
  return out;
}

/** Same layer across the 3×3 block of tiles around a point. */
export async function featuresAround(at: LngLat, z: number, layer: string, radius = 1) {
  const c = tileOf(at, z), jobs: Promise<TileFeature[]>[] = [];
  for (let dx = -radius; dx <= radius; dx++) for (let dy = -radius; dy <= radius; dy++) jobs.push(tileFeatures(z, c.x + dx, c.y + dy, layer));
  return (await Promise.all(jobs)).flat();
}

export type Footprint = { id: string; ring: LngLat[]; height: number; base: number; mapped: boolean };

/** OSM building footprints (outer rings) with mapped heights where tagged. */
export async function buildingsAround(at: LngLat, radius = 1): Promise<Footprint[]> {
  const fs = await featuresAround(at, MAX_Z, 'building', radius);
  const seen = new Set<string>();
  const out: Footprint[] = [];
  for (const f of fs) {
    const rings = f.geometry.type === 'Polygon' ? [f.geometry.coordinates[0]] : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates.map((p) => p[0]) : [];
    rings.forEach((ring, k) => {
      if (ring.length < 4) return;
      const key = `${ring[0][0].toFixed(6)},${ring[0][1].toFixed(6)},${ring.length}`; // buildings straddling tile edges appear twice
      if (seen.has(key)) return;
      seen.add(key);
      const h = Number(f.props.render_height ?? 0);
      out.push({ id: `${f.id}/${k}`, ring, height: h || 6, base: Number(f.props.render_min_height ?? 0), mapped: h > 0 });
    });
  }
  return out;
}
