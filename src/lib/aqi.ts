export type Metric = 'aqi' | 'pm25' | 'pm10' | 'no2' | 'so2' | 'o3' | 'co';

/** `scale` maps a raw concentration onto the AQI-like 0–400 colour range used by the map. */
export const METRICS: { id: Metric; label: string; unit: string; scale: number }[] = [
  { id: 'aqi', label: 'AQI', unit: '', scale: 1 },
  { id: 'pm25', label: 'PM2.5', unit: 'µg/m³', scale: 1.7 },
  { id: 'pm10', label: 'PM10', unit: 'µg/m³', scale: 1 },
  { id: 'no2', label: 'NO₂', unit: 'µg/m³', scale: 2.2 },
  { id: 'so2', label: 'SO₂', unit: 'µg/m³', scale: 3.5 },
  { id: 'o3', label: 'O₃', unit: 'µg/m³', scale: 1.6 },
  { id: 'co', label: 'CO', unit: 'mg/m³', scale: 60 },
];
export const metricInfo = (m: Metric) => METRICS.find((x) => x.id === m)!;

// Category names follow the US EPA scale so 164 reads "Unhealthy" as in the reference design.
// shortcut: India's CPCB NAQI uses different bands (164 = "Moderate"); swap this table to switch.
export const AQI_BANDS = [
  { max: 50, label: 'Good', color: '#34d27b' },
  { max: 100, label: 'Moderate', color: '#d9e046' },
  { max: 150, label: 'Unhealthy for Sensitive Groups', short: 'Sensitive', color: '#f5a524' },
  { max: 200, label: 'Unhealthy', color: '#ef4444' },
  { max: 300, label: 'Very Unhealthy', color: '#b42ad1' },
  { max: Infinity, label: 'Hazardous', color: '#8b1028' },
] as const;

export function aqiBand(v: number) {
  return AQI_BANDS.find((b) => v <= b.max)!;
}

/** Colour ramp for map surfaces (green → yellow → orange → red → deep red). */
export const RAMP: [number, string][] = [
  [0, '#0f8f45'], [45, '#36c457'], [85, '#a9dc3a'], [115, '#f1e03a'],
  [155, '#f7a52a'], [200, '#f05a2a'], [255, '#d3202c'], [330, '#8e0c22'],
];

function hex(c: string) { return [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)); }

export function rampRGB(v: number): [number, number, number] {
  if (v <= RAMP[0][0]) return hex(RAMP[0][1]) as [number, number, number];
  for (let i = 1; i < RAMP.length; i++) {
    const [b, cb] = RAMP[i];
    if (v <= b) {
      const [a, ca] = RAMP[i - 1];
      const t = (v - a) / (b - a), A = hex(ca), B = hex(cb);
      return [0, 1, 2].map((k) => Math.round(A[k] + (B[k] - A[k]) * t)) as [number, number, number];
    }
  }
  return hex(RAMP[RAMP.length - 1][1]) as [number, number, number];
}
export const rampColor = (v: number) => `rgb(${rampRGB(v).join(',')})`;

/** MapLibre expression for the same ramp over a numeric property. */
export function rampExpression(prop = 'v') {
  return ['interpolate', ['linear'], ['get', prop], ...RAMP.flat()] as unknown as string;
}
