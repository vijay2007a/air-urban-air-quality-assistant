/**
 * ILLUSTRATIVE SAMPLE DATA — not measurements.
 * Every number here is invented for UI demonstration and must be labelled as such wherever shown.
 * Real feeds plug in through src/services/index.ts.
 */
import { CITIES, type City } from './places';
import { hash01, type LngLat } from '../lib/geo';
import type { Metric } from '../lib/aqi';

export const SAMPLE_LABEL = 'Illustrative sample · not live';

const AQI: Record<string, number> = {
  delhi: 312, ghaziabad: 298, noida: 285, gurugram: 262, faridabad: 270, kanpur: 248, lucknow: 231, patna: 244, varanasi: 205,
  agra: 214, ludhiana: 219, amritsar: 196, chandigarh: 172, jaipur: 168, jodhpur: 182, ahmedabad: 171, surat: 142, mumbai: 138,
  pune: 121, nagpur: 134, bhopal: 156, indore: 149, raipur: 167, ranchi: 158, dhanbad: 204, asansol: 189, kolkata: 182,
  bhubaneswar: 128, hyderabad: 118, visakhapatnam: 112, vijayawada: 106, chennai: 96, bengaluru: 88, coimbatore: 64, madurai: 72,
  kochi: 58, thiruvananthapuram: 46, panaji: 52, guwahati: 132, shillong: 44, aizawl: 38, imphal: 61, kohima: 48, agartala: 92,
  gangtok: 41, itanagar: 45, dehradun: 112, shimla: 58, srinagar: 86, leh: 54, 'port-blair': 34, kavaratti: 29, puducherry: 78, silvassa: 118,
};

export type Reading = {
  aqi: number; pm25: number; pm10: number; no2: number; so2: number; o3: number; co: number;
  temp: number; humidity: number; windDir: number; windKmh: number;
};
export type CityReading = City & Reading;

function reading(key: string, aqi: number, lat: number, coastal = false): Reading {
  const j = (s: string, spread = 0.25) => 1 - spread / 2 + hash01(key + s) * spread;
  return {
    aqi,
    pm25: Math.round(aqi * 0.56 * j('pm25')),
    pm10: Math.round(aqi * 0.98 * j('pm10')),
    no2: Math.round(14 + aqi * 0.15 * j('no2', 0.5)),
    so2: Math.round(5 + aqi * 0.045 * j('so2', 0.6)),
    o3: Math.round(22 + aqi * 0.11 * j('o3', 0.6)),
    co: +(0.4 + aqi * 0.0055 * j('co', 0.5)).toFixed(1),
    temp: Math.round(34 - (lat - 8) * 0.45 + hash01(key + 't') * 3),
    humidity: Math.round((coastal ? 68 : 42) + hash01(key + 'h') * 18),
    windDir: Math.round(hash01(key + 'wd') * 360),
    windKmh: Math.round(4 + hash01(key + 'ws') * 16),
  };
}

const COASTAL = new Set(['mumbai', 'chennai', 'kolkata', 'kochi', 'thiruvananthapuram', 'panaji', 'visakhapatnam', 'surat', 'puducherry', 'port-blair', 'kavaratti']);
export const CITY_READINGS: CityReading[] = CITIES.map((c) => ({ ...c, ...reading(c.id, AQI[c.id] ?? 100, c.at[1], COASTAL.has(c.id)) }));

export const cityReading = (id: string) => CITY_READINGS.find((c) => c.id === id);

/** Headline numbers from the reference design. */
export const NATIONAL = { aqi: 164, highest: 'delhi', cleanest: 'aizawl', stations: 1068 };

export type TimeView = 'now' | 'forecast' | 'lastyear';
/** Sample value for a metric under a time view (+24h forecast or same day last year). */
export function metricValue(r: CityReading, m: Metric, view: TimeView) {
  const k = view === 'now' ? 1 : view === 'forecast' ? 0.88 + hash01(r.id + 'f') * 0.3 : 0.75 + hash01(r.id + 'ly') * 0.5;
  return Math.round(r[m] * k * 10) / 10;
}

/** Rural anchor points (illustrative) that shape the national surface between cities. */
export const SURFACE_ANCHORS: { at: LngLat; aqi: number }[] = [
  { at: [75.5, 12.2], aqi: 42 }, { at: [80.5, 22.6], aqi: 98 }, { at: [84.2, 20.6], aqi: 84 }, { at: [81.6, 19.0], aqi: 58 },
  { at: [71.4, 27.1], aqi: 150 }, { at: [76.0, 15.2], aqi: 78 }, { at: [79.0, 15.3], aqi: 92 }, { at: [78.6, 11.0], aqi: 66 },
  { at: [75.6, 19.6], aqi: 112 }, { at: [70.0, 23.5], aqi: 128 }, { at: [79.5, 29.8], aqi: 70 }, { at: [76.5, 33.8], aqi: 40 },
  { at: [93.5, 27.8], aqi: 34 }, { at: [94.5, 25.0], aqi: 40 }, { at: [88.5, 26.5], aqi: 120 }, { at: [86.0, 25.6], aqi: 230 },
  { at: [83.0, 26.7], aqi: 236 }, { at: [79.0, 28.5], aqi: 246 }, { at: [76.3, 29.5], aqi: 238 }, { at: [74.2, 21.0], aqi: 130 },
  { at: [77.6, 18.0], aqi: 102 }, { at: [73.9, 17.0], aqi: 70 }, { at: [76.8, 10.4], aqi: 44 }, { at: [82.8, 23.4], aqi: 140 },
];

/** Diurnal-shaped series for charts (deterministic). */
export function hourlySeries(id: string, hours: number, base: number) {
  const now = new Date(); now.setMinutes(0, 0, 0);
  return Array.from({ length: hours }, (_, i) => {
    const t = new Date(now.getTime() - (hours - 1 - i) * 3600e3);
    const h = t.getHours();
    const diurnal = 1 + 0.22 * Math.cos(((h - 8) / 24) * 2 * Math.PI) + 0.12 * Math.cos(((h - 21) / 12) * 2 * Math.PI);
    const noise = 0.9 + hash01(id + i) * 0.2;
    return { t: t.getTime(), aqi: Math.round(base * diurnal * noise) };
  });
}

export function dailySeries(id: string, days: number, base: number) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return Array.from({ length: days }, (_, i) => {
    const t = new Date(today.getTime() - (days - 1 - i) * 864e5);
    const season = 1 + 0.35 * Math.cos(((t.getMonth() - 0.5) / 12) * 2 * Math.PI); // winter peak
    return { t: t.getTime(), aqi: Math.round(base * season * (0.85 + hash01(id + 'd' + i) * 0.3)) };
  });
}

/* ───────── Forecast models (demonstration results) ───────── */
export const MODELS = [
  { id: 'rf', name: 'Random Forest', kind: 'Tree ensemble', mae: 14.8, rmse: 19.6, color: '#7dd3fc' },
  { id: 'xgb', name: 'XGBoost', kind: 'Gradient boosting', mae: 12.9, rmse: 17.2, color: '#a78bfa' },
  { id: 'lstm', name: 'LSTM', kind: 'Recurrent neural net', mae: 13.6, rmse: 18.1, color: '#f472b6' },
  { id: 'gru', name: 'GRU', kind: 'Recurrent neural net', mae: 13.9, rmse: 18.4, color: '#fb923c' },
  { id: 'sarimax', name: 'SARIMAX', kind: 'Statistical time series', mae: 17.4, rmse: 23.1, color: '#facc15' },
  { id: 'ens', name: 'Ensemble Forecast', kind: 'Weighted blend', mae: 11.7, rmse: 15.8, color: '#34e0a1' },
] as const;
export type ModelId = (typeof MODELS)[number]['id'];
export const HORIZONS = [1, 3, 6, 12, 24, 48] as const;

export function forecastSeries(cityId: string, hours: number, model: ModelId) {
  const r = cityReading(cityId)!;
  const m = MODELS.find((x) => x.id === model)!;
  const start = new Date(); start.setMinutes(0, 0, 0);
  return Array.from({ length: hours + 1 }, (_, i) => {
    const t = new Date(start.getTime() + i * 3600e3);
    const h = t.getHours();
    const trend = 1 + 0.2 * Math.cos(((h - 8) / 24) * 2 * Math.PI) + (hash01(cityId + model + i) - 0.5) * 0.08;
    const v = Math.round(r.aqi * trend);
    const spread = m.rmse * (0.45 + i / Math.max(hours, 1)) ;
    return { t: t.getTime(), v, band: [Math.max(0, Math.round(v - spread)), Math.round(v + spread)] as [number, number] };
  });
}

/* ───────── Alerts (sample) ───────── */
export type Severity = 'critical' | 'high' | 'moderate' | 'info';
export type AlertItem = {
  id: string; kind: string; title: string; detail: string; city: string; severity: Severity;
  pollutant?: Metric; minutesAgo: number; verification?: 'unverified';
};
export const ALERTS: AlertItem[] = [
  { id: 'a1', kind: 'AQI threshold exceeded', title: 'AQI above 300 in Delhi', detail: 'Sample reading of 312 crosses the hazardous threshold you configured (300).', city: 'delhi', severity: 'critical', pollutant: 'aqi', minutesAgo: 6 },
  { id: 'a2', kind: 'PM2.5 spike', title: 'PM2.5 rose 38% in 2 hours — Ghaziabad', detail: 'Sample series shows a sharp evening rise, consistent with low wind and traffic peak.', city: 'ghaziabad', severity: 'high', pollutant: 'pm25', minutesAgo: 24 },
  { id: 'a3', kind: 'Predicted increase', title: 'Forecast: Kanpur may reach 280 by 9 PM', detail: 'Ensemble demo forecast predicts a rise over the next 6 hours (wide confidence band).', city: 'kanpur', severity: 'high', pollutant: 'aqi', minutesAgo: 41 },
  { id: 'a4', kind: 'Potential industrial emission event', title: 'Unusual NO₂ near Manali industrial area — requires verification', detail: 'A sample anomaly near mapped industrial land. This is NOT a confirmed violation; no facility has been identified.', city: 'chennai', severity: 'moderate', pollutant: 'no2', minutesAgo: 75, verification: 'unverified' },
  { id: 'a5', kind: 'High-risk conditions', title: 'Stagnant air expected over the Indo-Gangetic Plain', detail: 'Low wind speeds and a temperature inversion in the sample scenario favour pollutant build-up.', city: 'lucknow', severity: 'moderate', minutesAgo: 130 },
  { id: 'a6', kind: 'Unusual anomaly', title: 'SO₂ pattern differs from 30-day baseline — Dhanbad', detail: 'Sample anomaly score 0.82. Could be sensor drift or a real change; check nearby stations.', city: 'dhanbad', severity: 'moderate', pollutant: 'so2', minutesAgo: 190 },
  { id: 'a7', kind: 'Station unavailable', title: 'Monitoring feed offline — Guwahati (sample)', detail: 'No data received for 3 hours in the sample feed. Values for this area are interpolated.', city: 'guwahati', severity: 'info', minutesAgo: 260 },
  { id: 'a8', kind: 'AQI threshold exceeded', title: 'Mumbai crossed 150 (Unhealthy for Sensitive Groups)', detail: 'Sample reading 138 → 152 overnight near Chembur.', city: 'mumbai', severity: 'info', pollutant: 'aqi', minutesAgo: 540 },
];
