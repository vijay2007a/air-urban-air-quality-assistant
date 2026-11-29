/**
 * Frontend data layer. Every screen reads through these functions, so connecting real services
 * (CPCB/OpenAQ readings, a forecast model server, an alerts API, a facility registry) means
 * replacing the bodies here — components stay unchanged.
 *
 * Geography is real: boundaries, OSM buildings/roads/industrial land, WRI power plants.
 * Readings, forecasts, alerts and assistant answers are illustrative samples (see data/sample.ts).
 */
import { useEffect, useState } from 'react';
import type { FC } from '../lib/geo';
import { ALERTS, CITY_READINGS, MODELS, NATIONAL, forecastSeries, type ModelId } from '../data/sample';

export const DATA_SOURCE = { live: false, label: 'Illustrative sample dataset' } as const;

/** Map tiles & datasets (all keyless). */
export const TILES = {
  satellite: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  satelliteAttribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
  vector: 'https://tiles.openfreemap.org/planet',
  dem: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
  demAttribution: 'Terrain: Mapzen / AWS Terrain Tiles',
};

/** Photorealistic 3D city tiles need one of these in .env.local (see .env.example). */
const env = import.meta.env as Record<string, string | undefined>;
export const CREDENTIALS = { ionToken: env.VITE_CESIUM_ION_TOKEN?.trim() || undefined, googleKey: env.VITE_GOOGLE_MAPS_API_KEY?.trim() || undefined };
export const HAS_PHOTOREAL = Boolean(CREDENTIALS.ionToken || CREDENTIALS.googleKey);

const cache = new Map<string, Promise<unknown>>();
function loadJSON<T>(url: string): Promise<T> {
  if (!cache.has(url)) {
    cache.set(url, fetch(url).then((r) => {
      if (!r.ok) throw new Error(`${url}: ${r.status}`);
      return r.json();
    }).catch((e) => { cache.delete(url); throw e; }));
  }
  return cache.get(url) as Promise<T>;
}

export type StateProps = { name: string };
export type DistrictProps = { district: string; state: string };
export type PlantProps = { id: string; name: string; capacity_mw: number; fuel: string; year: number | null; owner: string | null; source: string };
export type PointFC<P> = { type: 'FeatureCollection'; features: { type: 'Feature'; properties: P; geometry: { type: 'Point'; coordinates: [number, number] } }[] };

export const getStates = (lite = false) => loadJSON<FC<StateProps>>(lite ? '/geo/india-states-lite.geojson' : '/geo/india-states.geojson');
export const getDistricts = () => loadJSON<FC<DistrictProps>>('/geo/india-districts.geojson');
/** WRI Global Power Plant Database v1.3 (CC BY 4.0), India subset. */
export const getPowerPlants = () => loadJSON<PointFC<PlantProps>>('/geo/india-power-plants.geojson');

export const getCityReadings = async () => CITY_READINGS;
export const getNational = async () => NATIONAL;
export const getAlerts = async () => ALERTS;
export const getModels = async () => MODELS;
export const getForecast = async (cityId: string, hours: number, model: ModelId) => forecastSeries(cityId, hours, model);

/** Tiny async-state hook for the getters above (loading → skeletons, error → message). */
export function useData<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [state, set] = useState<{ data?: T; loading: boolean; error?: string }>({ loading: true });
  useEffect(() => {
    let live = true;
    set((s) => ({ ...s, loading: true }));
    fn().then((data) => live && set({ data, loading: false }), (e) => live && set({ loading: false, error: String(e?.message ?? e) }));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}
