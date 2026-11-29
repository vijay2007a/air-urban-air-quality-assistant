export type LngLat = [number, number];
type Ring = LngLat[];
export type PolyGeom = { type: 'Polygon'; coordinates: Ring[] } | { type: 'MultiPolygon'; coordinates: Ring[][] };
export type Feature<P = Record<string, unknown>> = { type: 'Feature'; properties: P; geometry: PolyGeom };
export type FC<P = Record<string, unknown>> = { type: 'FeatureCollection'; features: Feature<P>[] };

const polys = (g: PolyGeom): Ring[][] => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates);

function inRing([x, y]: LngLat, ring: Ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function pointInGeom(p: LngLat, g: PolyGeom) {
  return polys(g).some(([outer, ...holes]) => inRing(p, outer) && !holes.some((h) => inRing(p, h)));
}

export function featureAt<P>(fc: FC<P> | null | undefined, p: LngLat) {
  return fc?.features.find((f) => pointInGeom(p, f.geometry));
}

export function bbox(g: PolyGeom): [number, number, number, number] {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const poly of polys(g)) for (const [x, y] of poly[0]) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); }
  return [a, b, c, d];
}

/** Great-circle distance in km. */
export function haversine([lon1, lat1]: LngLat, [lon2, lat2]: LngLat) {
  const R = 6371, r = Math.PI / 180;
  const dLat = (lat2 - lat1) * r, dLon = (lon2 - lon1) * r;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** Initial bearing from a to b, degrees clockwise from north. */
export function bearing([lon1, lat1]: LngLat, [lon2, lat2]: LngLat) {
  const r = Math.PI / 180;
  const y = Math.sin((lon2 - lon1) * r) * Math.cos(lat2 * r);
  const x = Math.cos(lat1 * r) * Math.sin(lat2 * r) - Math.sin(lat1 * r) * Math.cos(lat2 * r) * Math.cos((lon2 - lon1) * r);
  return (Math.atan2(y, x) / r + 360) % 360;
}

export const compass = (deg: number) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8];

/** Circle polygon (for alert zones), radius in km. */
export function circle([lon, lat]: LngLat, km: number, steps = 48): Ring {
  const pts: Ring = [];
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * 2 * Math.PI;
    pts.push([lon + (km / (111.32 * Math.cos((lat * Math.PI) / 180))) * Math.cos(t), lat + (km / 110.57) * Math.sin(t)]);
  }
  return pts;
}

/** Planar centroid of a ring's vertices (good enough for building footprints). */
export const centroid = (ring: Ring): LngLat => {
  const pts = ring.slice(0, -1);
  return [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
};

/** Footprint area in m² (equirectangular approximation, fine at building scale). */
export function ringAreaM2(ring: Ring) {
  const lat0 = (ring[0][1] * Math.PI) / 180, kx = 111320 * Math.cos(lat0), ky = 110574;
  let s = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) s += ring[j][0] * kx * ring[i][1] * ky - ring[i][0] * kx * ring[j][1] * ky;
  return Math.abs(s / 2);
}

/** Stable pseudo-random in [0,1) from a string — keeps sample values deterministic. */
export function hash01(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 100000) / 100000;
}
