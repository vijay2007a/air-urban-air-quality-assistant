import { useEffect, useRef, useState } from 'react';
import { Box, Compass, Minus, Plus, RotateCcw, RotateCw, Loader2 } from 'lucide-react';
import {
  Cesium, Traffic, createGlobe, flyToBounds, flyToPoint, pickLonLat, cameraLonLat, showSelection, footprintHeights, syncPhotorealVisibility,
  PHOTOREAL, PHOTOREAL_SOURCE, type Globe,
} from '../lib/globe';
import { buildingsAround, tileFeatures, tileOf, type Footprint, type Geo } from '../lib/mvt';
import { metricInfo, rampRGB, aqiBand, type Metric } from '../lib/aqi';
import { bbox, centroid, circle, featureAt, haversine, pointInGeom, ringAreaM2, type FC, type LngLat } from '../lib/geo';
import { getDistricts, getPowerPlants, getStates, type DistrictProps, type PlantProps, type StateProps } from '../services';
import { ALERTS, CITY_READINGS, metricValue, type CityReading, type TimeView } from '../data/sample';
import { INDIA_BOUNDS, NEIGHBORHOODS, cityById, type Neighborhood } from '../data/places';
import { useApp } from '../state/app';

export type Level = 'india' | 'state' | 'district' | 'city' | 'neighborhood' | 'building' | 'facility';
export type BuildingInfo = {
  at: LngLat; height: number; levels?: number; area: number; place?: string; heightSource: 'photogrammetry' | 'osm';
  roads: string[]; industrialParcels: number; plants: { name: string; fuel: string; km: number }[];
};
export type FacilityInfo =
  | { kind: 'plant'; at: LngLat; props: PlantProps }
  | { kind: 'industrial'; at: LngLat; name?: string; areaKm2: number };
export type Selection = {
  level: Level; state?: string; district?: string; cityId?: string; neighborhood?: Neighborhood;
  building?: BuildingInfo; facility?: FacilityInfo; at?: LngLat;
};
export type LayerState = {
  metric: Metric; view: TimeView; overlayOpacity: number;
  stateFill: boolean; heatmap: boolean; stations: boolean; hotspots: boolean; alertZones: boolean;
  temperature: boolean; humidity: boolean; windDir: boolean; windSpeed: boolean;
  factories: boolean; industrial: boolean; plants: boolean; construction: boolean; traffic: boolean; fires: boolean;
};
export type MapTarget =
  | { kind: 'india' } | { kind: 'state'; name: string } | { kind: 'district'; name: string; state: string }
  | { kind: 'city'; id: string } | { kind: 'neighborhood'; id: string } | { kind: 'point'; at: LngLat; select?: boolean; range?: number };

/* camera-height tiers (metres) */
const STATE_H = 1_100_000, DISTRICT_H = 18_000, LOCAL_H = 45_000, BUILDING_H = 6_000;
const INDIA: [number, number, number, number] = [INDIA_BOUNDS[0][0], INDIA_BOUNDS[0][1], INDIA_BOUNDS[1][0], INDIA_BOUNDS[1][1]];
const FUEL_COLORS: Record<string, string> = { Coal: '#f87171', Gas: '#fb923c', Oil: '#facc15', Nuclear: '#c084fc', Hydro: '#38bdf8', Solar: '#fde047', Wind: '#5eead4', Biomass: '#86efac' };
const ROAD_COLORS: Record<string, string> = { motorway: '#ff4d4d', trunk: '#ff8a3d', primary: '#ffc93d', secondary: '#9be15d' };
const C = (css: string, a = 1) => Cesium.Color.fromCssColorString(css).withAlpha(a);
const rampColor = (v: number, a = 1) => { const [r, g, b] = rampRGB(v); return Cesium.Color.fromBytes(r, g, b, Math.round(a * 255)); };
const polys = (g: Geo): LngLat[][][] => (g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []);
const lines = (g: Geo): LngLat[][] => (g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []);
const hierarchy = ([outer, ...holes]: LngLat[][]) => new Cesium.PolygonHierarchy(
  Cesium.Cartesian3.fromDegreesArray(outer.flat()), holes.map((h) => new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray(h.flat()))));

function canvasUrl(size: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d')!);
  return c.toDataURL();
}
const ARROW = canvasUrl(48, (g) => {
  g.translate(24, 24); g.fillStyle = '#e6fbff'; g.strokeStyle = 'rgba(4,16,31,.85)'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(0, -18); g.lineTo(9, 4); g.lineTo(2.5, 1); g.lineTo(2.5, 18); g.lineTo(-2.5, 18); g.lineTo(-2.5, 1); g.lineTo(-9, 4); g.closePath(); g.stroke(); g.fill();
});
const HOTSPOT = canvasUrl(64, (g) => {
  const r = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,90,90,1)'); r.addColorStop(0.25, 'rgba(255,60,60,.8)'); r.addColorStop(0.55, 'rgba(255,40,60,.25)'); r.addColorStop(0.62, 'rgba(255,120,120,.9)'); r.addColorStop(0.7, 'rgba(255,40,60,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
});

/** Illustrative AQI surface over India: inverse-distance blend of sample city points, clipped to the real boundary. */
function heatUrl(states: FC<StateProps>, layers: LayerState) {
  const [W, S, E, N] = INDIA, w = 520, h = Math.round((w * (N - S)) / (E - W));
  const info = metricInfo(layers.metric);
  const pts = CITY_READINGS.map((c) => ({ x: ((c.at[0] - W) / (E - W)) * w, y: ((N - c.at[1]) / (N - S)) * h, v: metricValue(c, layers.metric, layers.view) * info.scale }));
  const img = new ImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let sw = 0, sv = 0;
    for (const p of pts) { const d = (x - p.x) ** 2 + (y - p.y) ** 2 + 4; const k = 1 / (d * Math.sqrt(d)); sw += k; sv += k * p.v; }
    const [r, g, b] = rampRGB(sv / sw), i = (y * w + x) * 4;
    img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = b; img.data[i + 3] = 205;
  }
  const raw = document.createElement('canvas'); raw.width = w; raw.height = h; raw.getContext('2d')!.putImageData(img, 0, 0);
  const out = document.createElement('canvas'); out.width = w; out.height = h;
  const g = out.getContext('2d')!;
  g.beginPath();
  for (const f of states.features) for (const [outer] of polys(f.geometry as Geo)) outer.forEach(([lon, lat], i) => {
    const px = ((lon - W) / (E - W)) * w, py = ((N - lat) / (N - S)) * h;
    if (i) g.lineTo(px, py); else g.moveTo(px, py);
  });
  g.clip(); g.drawImage(raw, 0, 0);
  return out.toDataURL();
}

type Data = { states?: FC<StateProps>; districts?: FC<DistrictProps>; plants?: Awaited<ReturnType<typeof getPowerPlants>> };
type Sources = Record<'states' | 'stateLines' | 'districtLines' | 'hover' | 'cities' | 'hotspots' | 'plants' | 'alerts' | 'local', Cesium.CustomDataSource>;

export function MapView({ layers, target, onSelect, onNavigate, onReady }: {
  layers: LayerState; target: MapTarget & { n: number }; onSelect: (s: Selection) => void; onNavigate: (t: MapTarget) => void; onReady?: () => void;
}) {
  const { settings } = useApp();
  const el = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const gRef = useRef<Globe | null>(null);
  const traffic = useRef<Traffic | null>(null);
  const ds = useRef<Sources | null>(null);
  const heat = useRef<Cesium.ImageryLayer | null>(null);
  const data = useRef<Data>({});
  const localKey = useRef('');
  const clearSel = useRef<() => void>(() => {});
  const latest = useRef({ layers, onSelect, onNavigate, settings });
  latest.current = { layers, onSelect, onNavigate, settings };
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [heading, setHeading] = useState(0);
  const [topDown, setTopDown] = useState(false);
  const [moving, setMoving] = useState(false);

  /* ── engine + data, once per mount ── */
  useEffect(() => {
    let disposed = false, handler: Cesium.ScreenSpaceEventHandler | undefined;
    (async () => {
      const g = await createGlobe(el.current!, { terrain: latest.current.settings.terrain });
      if (disposed) { g.viewer.destroy(); return; }
      gRef.current = g;
      const v = g.viewer;
      traffic.current = new Traffic(v);
      v.camera.setView({ destination: Cesium.Cartesian3.fromDegrees(80, 14, 2.4e7) });

      let globeTiles = 0, meshTiles = 0;
      v.scene.globe.tileLoadProgressEvent.addEventListener((n: number) => { globeTiles = n; setPending(globeTiles + meshTiles); });
      g.tileset?.loadProgress.addEventListener((p: number, q: number) => { meshTiles = p + q; setPending(globeTiles + meshTiles); });
      g.tileset?.tileFailed.addEventListener(() => setNotice('Some 3D tiles failed to load.'));
      v.imageryLayers.get(0).imageryProvider.errorEvent.addEventListener((e: Cesium.TileProviderError) => { if (e.timesRetried >= 3) setNotice('Satellite imagery is having trouble loading.'); });
      if (g.buildings) g.buildings.onLoading = (b) => setPending((p) => (b ? Math.max(p, 1) : globeTiles + meshTiles));

      console.warn(`DEBUG-T globe ${Math.round(performance.now())}`); // DEBUG-T
      const [states, districts, plants] = await Promise.all([getStates(), getDistricts(), getPowerPlants()]);
      console.warn(`DEBUG-T data ${Math.round(performance.now())}`); // DEBUG-T
      if (disposed) return;
      data.current = { states, districts, plants };
      const mk = (name: string) => { const d = new Cesium.CustomDataSource(name); v.dataSources.add(d); return d; };
      const S: Sources = {
        states: mk('states'), stateLines: mk('stateLines'), districtLines: mk('districtLines'), alerts: mk('alerts'), local: mk('local'),
        hover: mk('hover'), plants: mk('plants'), hotspots: mk('hotspots'), cities: mk('cities'),
      };
      ds.current = S;

      // real boundaries
      for (const f of states.features) {
        polys(f.geometry as Geo).forEach((p, i) => {
          S.states.entities.add({ id: `state:${f.properties.name}:${i}`, polygon: { hierarchy: hierarchy(p), material: C('#ffffff', 0), classificationType: Cesium.ClassificationType.TERRAIN } });
          S.stateLines.entities.add({ polyline: { positions: Cesium.Cartesian3.fromDegreesArray(p[0].flat()), clampToGround: true, width: 1.3, material: C('#ffffff', 0.5) } });
        });
      }
      for (const f of districts.features) for (const p of polys(f.geometry as Geo))
        S.districtLines.entities.add({ polyline: { positions: Cesium.Cartesian3.fromDegreesArray(p[0].flat()), clampToGround: true, width: 1, material: new Cesium.PolylineDashMaterialProperty({ color: C('#dff6ff', 0.4), dashLength: 14 }) } });

      // sample city points (label + wind arrow on the same entity)
      for (const c of CITY_READINGS) {
        S.cities.entities.add({
          id: `city:${c.id}`, position: Cesium.Cartesian3.fromDegrees(...c.at),
          point: { pixelSize: 9, outlineColor: Cesium.Color.WHITE, outlineWidth: 2, heightReference: Cesium.HeightReference.CLAMP_TO_GROUND, disableDepthTestDistance: Number.POSITIVE_INFINITY },
          label: {
            font: '600 13px Outfit, sans-serif', fillColor: Cesium.Color.WHITE, outlineColor: C('#03101f'), outlineWidth: 4, style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            pixelOffset: new Cesium.Cartesian2(0, 22), heightReference: Cesium.HeightReference.CLAMP_TO_GROUND, disableDepthTestDistance: Number.POSITIVE_INFINITY,
            distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 9e6), scaleByDistance: new Cesium.NearFarScalar(2e5, 1, 8e6, 0.8),
          },
          billboard: {
            image: ARROW, width: 26, height: 26, rotation: Cesium.Math.toRadians(-((c.windDir + 180) % 360)), alignedAxis: Cesium.Cartesian3.UNIT_Z,
            pixelOffset: new Cesium.Cartesian2(26, 0), heightReference: Cesium.HeightReference.CLAMP_TO_GROUND, disableDepthTestDistance: Number.POSITIVE_INFINITY,
            scale: 0.7 + c.windKmh / 40,
          },
        });
      }
      // WRI power plants
      for (const p of plants.features) {
        S.plants.entities.add({
          id: `plant:${p.properties.id}`, position: Cesium.Cartesian3.fromDegrees(...p.geometry.coordinates),
          point: { pixelSize: 3 + Math.min(11, Math.sqrt(p.properties.capacity_mw) / 5), color: C(FUEL_COLORS[p.properties.fuel] ?? '#e5e7eb', 0.9), outlineColor: C('#03101f'), outlineWidth: 1,
            heightReference: Cesium.HeightReference.CLAMP_TO_GROUND, disableDepthTestDistance: Number.POSITIVE_INFINITY },
          label: { text: p.properties.name, font: '12px Outfit, sans-serif', fillColor: C('#fff7e0'), outlineColor: C('#03101f'), outlineWidth: 3, style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            pixelOffset: new Cesium.Cartesian2(0, 16), heightReference: Cesium.HeightReference.CLAMP_TO_GROUND, distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 60_000), disableDepthTestDistance: Number.POSITIVE_INFINITY },
        });
      }
      // sample alert zones
      for (const a of ALERTS.filter((x) => x.severity !== 'info')) {
        const ring = circle(cityById(a.city)!.at, a.severity === 'critical' ? 45 : 30), col = a.severity === 'critical' ? '#ff4d6d' : a.severity === 'high' ? '#fb923c' : '#facc15';
        S.alerts.entities.add({ polygon: { hierarchy: hierarchy([ring]), material: C(col, 0.13), classificationType: Cesium.ClassificationType.TERRAIN } });
        S.alerts.entities.add({ polyline: { positions: Cesium.Cartesian3.fromDegreesArray(ring.flat()), clampToGround: true, width: 2, material: new Cesium.PolylineDashMaterialProperty({ color: C(col, 0.9) }) } });
      }

      v.camera.percentageChanged = 0.02;
      v.camera.changed.addEventListener(onCamera);
      v.camera.moveEnd.addEventListener(onMoveEnd);
      bindInput(g, (h) => { handler = h; });
      applyLayers();
      console.warn(`DEBUG-T ready ${Math.round(performance.now())}`); // DEBUG-T
      setReady(true);
      onReady?.();
    })().catch((e) => { console.error(e); if (!disposed) setFailed(String(e?.message ?? e)); });
    return () => {
      disposed = true; handler?.destroy();
      traffic.current?.stop(); traffic.current = null;
      const g = gRef.current; gRef.current = null; ds.current = null; heat.current = null; localKey.current = '';
      if (g && !g.viewer.isDestroyed()) g.viewer.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  /* ── what's visible depends on camera height (continuous India → building zoom) ── */
  function onCamera() {
    const g = gRef.current, S = ds.current;
    if (!g || !S) return;
    const h = g.viewer.camera.positionCartographic.height, L = latest.current.layers, st = latest.current.settings;
    syncPhotorealVisibility(g, st.photoreal);
    g.buildings?.setShow(st.buildings && !g.tileset?.show && h < BUILDING_H * 2);
    S.states.show = L.stateFill && h > 120_000;
    S.stateLines.show = h > 9_000;
    S.districtLines.show = h < STATE_H * 1.4 && h > 6_000;
    if (heat.current) heat.current.show = L.heatmap && h > 25_000;
    setHeading(Cesium.Math.toDegrees(g.viewer.camera.heading));
    g.viewer.scene.requestRender();
  }
  function onMoveEnd() {
    const g = gRef.current;
    if (!g) return;
    const { at, height } = cameraLonLat(g.viewer);
    console.warn(`DEBUG-T moveEnd h=${Math.round(height)} ${Math.round(performance.now())}`); // DEBUG-T
    setTopDown(Cesium.Math.toDegrees(g.viewer.camera.pitch) < -80);
    if (height < BUILDING_H * 2 && g.buildings && latest.current.settings.buildings && !g.tileset?.show) g.buildings.loadAround(at, 1);
    if (height < LOCAL_H) loadLocal(at);
    // illustrative vehicles on the real road network once you are down at street level
    const street = height < 3_500 && latest.current.settings.buildings && !latest.current.settings.reducedMotion && !g.tileset?.show;
    if (street) traffic.current?.start(at, 140, 1.1).then(() => setMoving(Boolean(traffic.current?.running)));
    else { traffic.current?.stop(); setMoving(false); }
  }

  /** OSM industrial land + major roads (congestion proxy) for the z12 tile block around the view. */
  async function loadLocal(at: LngLat) {
    const S = ds.current, L = latest.current.layers;
    if (!S) return;
    const t = tileOf(at, 12), key = `${t.x}/${t.y}/${L.industrial}/${L.traffic}/${L.overlayOpacity}`;
    if (key === localKey.current) return;
    localKey.current = key;
    const jobs: Promise<{ layer: string; fs: Awaited<ReturnType<typeof tileFeatures>> }>[] = [];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      if (L.industrial) jobs.push(tileFeatures(12, t.x + dx, t.y + dy, 'landuse').then((fs) => ({ layer: 'landuse', fs })));
      if (L.traffic) jobs.push(tileFeatures(12, t.x + dx, t.y + dy, 'transportation').then((fs) => ({ layer: 'transportation', fs })));
    }
    const res = await Promise.all(jobs);
    if (!ds.current || localKey.current !== key) return;
    S.local.entities.suspendEvents();
    S.local.entities.removeAll();
    const op = L.overlayOpacity;
    for (const { layer, fs } of res) for (const f of fs) {
      if (layer === 'landuse' && f.props.class === 'industrial') {
        polys(f.geometry).forEach((p, i) => S.local.entities.add({
          id: `ind:${f.id}:${i}`, name: String(f.props['name:en'] ?? f.props.name ?? ''),
          polygon: { hierarchy: hierarchy(p), material: C('#f59e0b', 0.32 * op), classificationType: Cesium.ClassificationType.BOTH },
        }));
      }
      if (layer === 'transportation' && ROAD_COLORS[String(f.props.class)]) {
        for (const l of lines(f.geometry)) S.local.entities.add({ polyline: { positions: Cesium.Cartesian3.fromDegreesArray(l.flat()), clampToGround: true, width: f.props.class === 'motorway' || f.props.class === 'trunk' ? 4 : 3, material: new Cesium.PolylineGlowMaterialProperty({ color: C(ROAD_COLORS[String(f.props.class)], 0.9 * op), glowPower: 0.15 }) } });
      }
    }
    S.local.entities.resumeEvents();
    gRef.current?.viewer.scene.requestRender();
  }

  /* ── layer toggles / metric / opacity ── */
  async function applyLayers() {
    const g = gRef.current, S = ds.current, d = data.current;
    if (!g || !S || !d.states) return;
    const L = latest.current.layers, info = metricInfo(L.metric), op = L.overlayOpacity, tempUnit = latest.current.settings.tempUnit;
    const stateVal = new Map(d.states.features.map((f) => {
      const cs = CITY_READINGS.filter((c) => c.state === f.properties.name);
      return [f.properties.name, cs.length ? (cs.reduce((s, c) => s + metricValue(c, L.metric, L.view), 0) / cs.length) * info.scale : 0];
    }));
    for (const e of S.states.entities.values) e.polygon!.material = new Cesium.ColorMaterialProperty(rampColor(stateVal.get(e.id.split(':')[1]) ?? 0, 0.5 * op));
    for (const c of CITY_READINGS) {
      const e = S.cities.entities.getById(`city:${c.id}`)!, v = metricValue(c, L.metric, L.view);
      const env = [L.temperature && `${tempUnit === 'C' ? c.temp : Math.round(c.temp * 1.8 + 32)}°${tempUnit}`, L.humidity && `${c.humidity}% RH`, L.windSpeed && `${c.windKmh} km/h`].filter(Boolean).join(' · ');
      e.point!.color = new Cesium.ConstantProperty(rampColor(v * info.scale));
      e.point!.show = new Cesium.ConstantProperty(L.stations);
      e.label!.text = new Cesium.ConstantProperty([L.stations && `${c.name} ${Math.round(v * 10) / 10}`, env].filter(Boolean).join('\n'));
      e.label!.show = new Cesium.ConstantProperty(L.stations || Boolean(env));
      e.billboard!.show = new Cesium.ConstantProperty(L.windDir);
    }
    S.plants.show = L.plants; S.alerts.show = L.alertZones;
    S.hotspots.entities.removeAll();
    if (L.hotspots) [...CITY_READINGS].sort((a, b) => metricValue(b, L.metric, L.view) - metricValue(a, L.metric, L.view)).slice(0, 6).forEach((c) => S.hotspots.entities.add({
      position: Cesium.Cartesian3.fromDegrees(...c.at), billboard: { image: HOTSPOT, width: 54, height: 54, heightReference: Cesium.HeightReference.CLAMP_TO_GROUND, disableDepthTestDistance: Number.POSITIVE_INFINITY },
    }));
    if (heat.current) { g.viewer.imageryLayers.remove(heat.current, true); heat.current = null; }
    if (L.heatmap) {
      const provider = await Cesium.SingleTileImageryProvider.fromUrl(heatUrl(d.states, L), { rectangle: Cesium.Rectangle.fromDegrees(...INDIA) });
      if (gRef.current !== g || g.viewer.isDestroyed()) return;
      if (heat.current) g.viewer.imageryLayers.remove(heat.current, true);
      heat.current = g.viewer.imageryLayers.addImageryProvider(provider);
      heat.current.alpha = 0.85 * op;
    }
    const { at, height } = cameraLonLat(g.viewer);
    if (height < LOCAL_H) loadLocal(at); else { localKey.current = ''; S.local.entities.removeAll(); }
    onCamera();
  }
  useEffect(() => { applyLayers(); }, [layers, settings.tempUnit, ready]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const g = gRef.current;
    if (!g || !ready) return;
    g.viewer.terrainProvider = settings.terrain ? g.terrain : new Cesium.EllipsoidTerrainProvider();
    onCamera();
    onMoveEnd();
  }, [settings.terrain, settings.photoreal, settings.buildings, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ── camera targets: search, breadcrumbs, deep links ── */
  useEffect(() => {
    const g = gRef.current, d = data.current;
    if (!g || !ready) return;
    const v = g.viewer, select = latest.current.onSelect, t = target;
    clearSel.current(); clearSel.current = () => {};
    if (t.kind === 'india') { flyToBounds(v, INDIA, { pitch: -62, fill: 0.92, duration: target.n === 0 ? 3.6 : 2.4 }); select({ level: 'india' }); }
    else if (t.kind === 'state') {
      const f = d.states?.features.find((x) => x.properties.name === t.name);
      if (!f) return;
      flyToBounds(v, bbox(f.geometry), { pitch: -52, heading: -6 });
      select({ level: 'state', state: t.name });
    } else if (t.kind === 'district') {
      const f = d.districts?.features.find((x) => x.properties.district === t.name && x.properties.state === t.state);
      if (!f) return;
      const mid = centroid(polys(f.geometry as Geo)[0][0]);
      flyToBounds(v, bbox(f.geometry), { pitch: -48, heading: -10, fill: 1.05 });
      select({ level: 'district', state: featureAt(d.states, mid)?.properties.name ?? t.state, district: t.name, at: mid });
    } else if (t.kind === 'city') {
      const c = cityById(t.id);
      if (!c) return;
      flyToPoint(v, c.at, 16_000, { pitch: -38, heading: -18, duration: 3.4 });
      select({ level: 'city', state: c.state, district: featureAt(d.districts, c.at)?.properties.district, cityId: c.id, at: c.at });
    } else if (t.kind === 'neighborhood') {
      const n = NEIGHBORHOODS.find((x) => x.id === t.id);
      if (!n) return;
      const c = cityById(n.city)!;
      flyToPoint(v, n.at, 1_500, { pitch: -34, heading: 25, duration: 3.6 });
      select({ level: 'neighborhood', state: c.state, district: featureAt(d.districts, n.at)?.properties.district, cityId: c.id, neighborhood: n, at: n.at });
    } else {
      flyToPoint(v, t.at, t.range ?? 900, { pitch: -33, heading: 20, duration: 3.4, complete: t.select ? () => { selectBuilding(t.at); } : undefined });
      if (!t.select) {
        const c = nearestCity(t.at);
        select({ level: 'neighborhood', state: c.state, district: featureAt(d.districts, t.at)?.properties.district, cityId: c.id, at: t.at });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.n, ready]);

  function nearestCity(at: LngLat): CityReading {
    return CITY_READINGS.reduce((a, c) => (haversine(at, c.at) < haversine(at, a.at) ? c : a));
  }

  /* ── building selection: real OSM footprint + photogrammetry/terrain heights ── */
  async function selectBuilding(at: LngLat, pickedId?: string) {
    const g = gRef.current, d = data.current;
    if (!g) return;
    let fp: Footprint | undefined = pickedId ? g.buildings?.byId.get(pickedId) : undefined;
    if (!fp) {
      const fps = await buildingsAround(at, 0);
      fp = fps.find((f) => pointInGeom(at, { type: 'Polygon', coordinates: [f.ring] }));
      if (!fp) {
        const near = fps.map((f) => ({ f, km: Math.min(...f.ring.map((p) => haversine(p, at))) })).sort((a, b) => a.km - b.km)[0];
        if (near && near.km < 0.012) fp = near.f;
      }
    }
    if (!fp) { setNotice('No mapped building footprint here — OpenStreetMap has no outline for this spot.'); return; }
    setNotice(null);
    const { base, top, source } = await footprintHeights(g, fp);
    if (gRef.current !== g) return;
    clearSel.current();
    clearSel.current = showSelection(g, fp.ring, base, top);
    const mid = centroid(fp.ring);
    const radius = Math.max(...fp.ring.map((p) => haversine(p, mid))) * 1000;
    flyToPoint(g.viewer, mid, Math.max(260, radius * 3.4, (top - base) * 4.6), { pitch: -30, heading: Cesium.Math.toDegrees(g.viewer.camera.heading) + 18, height: (base + top) / 2, duration: 1.8 });

    const tz = tileOf(mid, 14), t12 = tileOf(mid, 12);
    const [names, landuse, places] = await Promise.all([tileFeatures(14, tz.x, tz.y, 'transportation_name'), tileFeatures(12, t12.x, t12.y, 'landuse'), tileFeatures(14, tz.x, tz.y, 'place')]);
    const near = (geo: Geo, km: number) => [...lines(geo).flat(), ...polys(geo).flatMap((p) => p[0]), ...(geo.type === 'Point' ? [geo.coordinates] : [])].some((p) => haversine(mid, p) < km);
    const roads = [...new Set(names.filter((r) => near(r.geometry, 0.45)).map((r) => String(r.props['name:en'] ?? r.props.name ?? '')).filter(Boolean))].slice(0, 5);
    const parcels = landuse.filter((p) => p.props.class === 'industrial' && near(p.geometry, 2.5)).length;
    const plants = (d.plants?.features ?? []).map((p) => ({ name: p.properties.name, fuel: p.properties.fuel, km: haversine(mid, p.geometry.coordinates) })).filter((p) => p.km < 40).sort((a, b) => a.km - b.km).slice(0, 4);
    const nb = NEIGHBORHOODS.filter((n) => haversine(n.at, mid) < 3).sort((a, b) => haversine(a.at, mid) - haversine(b.at, mid))[0];
    const place = places.filter((p) => p.geometry.type === 'Point').sort((a, b) => haversine(mid, a.geometry.coordinates as LngLat) - haversine(mid, b.geometry.coordinates as LngLat))[0];
    const c = nearestCity(mid), h = Math.round(top - base);
    latest.current.onSelect({
      level: 'building', state: featureAt(d.states, mid)?.properties.name ?? c.state, district: featureAt(d.districts, mid)?.properties.district,
      cityId: c.id, neighborhood: nb, at,
      building: {
        at: mid, height: h, levels: h > 4 ? Math.max(1, Math.round(h / 3.4)) : undefined, area: Math.round(ringAreaM2(fp.ring)), heightSource: source,
        place: nb?.name ?? (place ? String(place.props['name:en'] ?? place.props.name) : undefined), roads, industrialParcels: parcels, plants,
      },
    });
  }

  /* ── hover + click ── */
  function bindInput(g: Globe, keep: (h: Cesium.ScreenSpaceEventHandler) => void) {
    const v = g.viewer, h = new Cesium.ScreenSpaceEventHandler(v.canvas);
    keep(h);
    let hoverKey = '', queued: Cesium.Cartesian2 | null = null;
    type Hit = { kind: string; id: string; f?: { geometry: unknown } };
    const identify = (pos: Cesium.Cartesian2): Hit | null => {
      const picked = v.scene.pick(pos) as { id?: unknown } | undefined;
      const id = picked?.id instanceof Cesium.Entity ? picked.id.id : typeof picked?.id === 'string' ? picked.id : '';
      const height = v.camera.positionCartographic.height;
      if (id.startsWith('city:') || id.startsWith('plant:') || id.startsWith('ind:')) return { kind: id.split(':')[0], id };
      if (height < BUILDING_H && picked) return { kind: 'building', id };
      const ll = pickLonLat(g, pos);
      if (!ll) return null;
      if (height > STATE_H) { const f = featureAt(data.current.states, ll); return f ? { kind: 'state', id: f.properties.name, f } : null; }
      if (height > DISTRICT_H) { const f = featureAt(data.current.districts, ll); return f ? { kind: 'district', id: `${f.properties.district}|${f.properties.state}`, f } : null; }
      return null;
    };
    const outline = (geo: Geo | undefined) => {
      const S = ds.current; if (!S) return;
      S.hover.entities.removeAll();
      if (geo) for (const p of polys(geo)) S.hover.entities.add({ polyline: { positions: Cesium.Cartesian3.fromDegreesArray(p[0].flat()), clampToGround: true, width: 3.2, material: new Cesium.PolylineGlowMaterialProperty({ color: C('#9be7ff'), glowPower: 0.25 }) } });
      v.scene.requestRender();
    };
    const showTip = (pos: Cesium.Cartesian2, html: string | null) => {
      const t = tip.current; if (!t) return;
      t.style.opacity = html ? '1' : '0';
      if (html) { t.innerHTML = html; t.style.transform = `translate(${pos.x + 14}px, ${pos.y + 14}px)`; }
    };
    h.setInputAction((m: { endPosition: Cesium.Cartesian2 }) => {
      if (!queued) requestAnimationFrame(() => {
        const pos = queued; queued = null;
        if (!pos || !gRef.current) return;
        const r = identify(pos), L = latest.current.layers, info = metricInfo(L.metric);
        v.canvas.style.cursor = r ? 'pointer' : '';
        const key = r ? `${r.kind}:${r.id}` : '';
        if (key !== hoverKey) { hoverKey = key; outline(r?.f ? (r.f.geometry as Geo) : undefined); }
        if (!r) return showTip(pos, null);
        if (r.kind === 'state') {
          const cs = CITY_READINGS.filter((c) => c.state === r.id), val = cs.length ? Math.round(cs.reduce((s, c) => s + metricValue(c, L.metric, L.view), 0) / cs.length) : null;
          showTip(pos, `<b>${r.id}</b><div class="opacity-70 text-[11px]">Sample ${info.label} ${val ?? '—'} · click to fly in</div>`);
        } else if (r.kind === 'district') showTip(pos, `<b>${r.id.split('|')[0]}</b><div class="opacity-70 text-[11px]">${r.id.split('|')[1]} · district</div>`);
        else if (r.kind === 'city') {
          const c = CITY_READINGS.find((x) => `city:${x.id}` === r.id)!, val = metricValue(c, L.metric, L.view);
          showTip(pos, `<b>${c.name}</b><div class="opacity-70 text-[11px]">Sample ${info.label} ${val}${L.metric === 'aqi' ? ' · ' + aqiBand(val).label : ' ' + info.unit}</div>`);
        } else if (r.kind === 'plant') {
          const p = data.current.plants?.features.find((x) => `plant:${x.properties.id}` === r.id)?.properties;
          showTip(pos, p ? `<b>${p.name}</b><div class="opacity-70 text-[11px]">${p.fuel} power plant · ${Math.round(p.capacity_mw)} MW · WRI</div>` : null);
        } else if (r.kind === 'ind') showTip(pos, `<b>${ds.current?.local.entities.getById(r.id)?.name || 'Industrial land'}</b><div class="opacity-70 text-[11px]">Mapped industrial land use (OSM)</div>`);
        else {
          const b = gRef.current.buildings?.byId.get(r.id);
          showTip(pos, `<b>${b ? 'Mapped building' : 'Building'}</b><div class="opacity-70 text-[11px]">${b ? `${Math.round(b.height)} m (OSM) · ` : ''}click to inspect</div>`);
        }
      });
      queued = m.endPosition.clone();
    }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);

    h.setInputAction((c: { position: Cesium.Cartesian2 }) => {
      const r = identify(c.position);
      if (!r) return;
      const go = latest.current.onNavigate, select = latest.current.onSelect, d = data.current;
      if (r.kind === 'state') go({ kind: 'state', name: r.id });
      else if (r.kind === 'district') go({ kind: 'district', name: r.id.split('|')[0], state: r.id.split('|')[1] });
      else if (r.kind === 'city') go({ kind: 'city', id: r.id.slice(5) });
      else if (r.kind === 'plant') {
        const p = d.plants?.features.find((x) => `plant:${x.properties.id}` === r.id);
        if (!p) return;
        flyToPoint(v, p.geometry.coordinates, 5_000, { pitch: -40, duration: 2.2 });
        select({ level: 'facility', at: p.geometry.coordinates, state: featureAt(d.states, p.geometry.coordinates)?.properties.name, facility: { kind: 'plant', at: p.geometry.coordinates, props: p.properties } });
      } else if (r.kind === 'ind') {
        const e = ds.current?.local.entities.getById(r.id), ll = pickLonLat(g, c.position);
        if (!ll) return;
        const pts = (e?.polygon?.hierarchy?.getValue(Cesium.JulianDate.now()) as Cesium.PolygonHierarchy | undefined)?.positions ?? [];
        const ring = pts.map((p) => { const k = Cesium.Cartographic.fromCartesian(p); return [Cesium.Math.toDegrees(k.longitude), Cesium.Math.toDegrees(k.latitude)] as LngLat; });
        select({ level: 'facility', at: ll, state: featureAt(d.states, ll)?.properties.name, facility: { kind: 'industrial', at: ll, name: e?.name || undefined, areaKm2: ring.length > 2 ? ringAreaM2([...ring, ring[0]]) / 1e6 : 0 } });
      } else if (r.kind === 'building') {
        const ll = pickLonLat(g, c.position);
        if (ll) selectBuilding(ll, r.id || undefined);
      }
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
  }

  /* ── controls: zoom, orbit, tilt, north ── */
  const orbit = (dHeading: number, pitch?: number) => {
    const g = gRef.current; if (!g) return;
    const v = g.viewer, { at } = cameraLonLat(v);
    const center = Cesium.Cartesian3.fromDegrees(...at), range = Cesium.Cartesian3.distance(center, v.camera.positionWC);
    v.camera.flyToBoundingSphere(new Cesium.BoundingSphere(center, 1), {
      offset: new Cesium.HeadingPitchRange(v.camera.heading + Cesium.Math.toRadians(dHeading), pitch === undefined ? v.camera.pitch : Cesium.Math.toRadians(pitch), range), duration: 0.9,
    });
  };
  const zoom = (k: number) => { const v = gRef.current?.viewer; if (v) v.camera.zoomIn(v.camera.positionCartographic.height * k); };
  const ctl = 'glass glass-hover grid h-11 w-11 place-items-center rounded-2xl!';
  const photoOn = PHOTOREAL && settings.photoreal;

  return (
    <div className="absolute inset-0">
      {/* Cesium's CSS is unlayered and sizes its own container, so size a wrapper instead */}
      <div className="absolute inset-0"><div ref={el} className="h-full w-full" /></div>
      {!ready && !failed && <div className="absolute inset-0 grid place-items-center bg-night-950/60"><div className="flex flex-col items-center gap-3 text-sm text-white/60"><div className="skeleton h-2 w-48" />Loading 3D globe &amp; real geography…</div></div>}
      {failed && (
        <div className="absolute inset-0 grid place-items-center bg-night-950/80 p-6 text-center">
          <div className="glass glass-strong max-w-sm p-6">
            <p className="text-sm text-white/80">The 3D map couldn't start ({failed}). It needs WebGL and a network connection.</p>
            <button onClick={() => { setFailed(null); setReady(false); setAttempt((a) => a + 1); }} className="glass glass-hover mx-auto mt-4 flex items-center gap-2 rounded-2xl! px-4 py-2 text-sm"><RotateCcw size={15} /> Try again</button>
          </div>
        </div>
      )}
      <div ref={tip} className="glass glass-strong pointer-events-none absolute left-0 top-0 z-20 rounded-xl! px-3 py-2 text-sm opacity-0 transition-opacity" />

      {/* status: data mode, tile streaming, recoverable problems */}
      <div className="pointer-events-none absolute bottom-3 left-1/2 z-10 hidden -translate-x-1/2 flex-col items-center gap-2 lg:flex">
        {notice && (
          <div className="glass glass-strong pointer-events-auto flex items-center gap-3 rounded-2xl! px-4 py-2 text-xs text-white/85" role="status">
            {notice}
            <button onClick={() => { setNotice(null); setReady(false); setAttempt((a) => a + 1); }} className="rounded-full bg-white/10 px-2.5 py-1 hover:bg-white/15">Reload map</button>
            <button onClick={() => setNotice(null)} aria-label="Dismiss" className="text-white/50 hover:text-white">✕</button>
          </div>
        )}
        <div className="flex items-center gap-2">
          {pending > 0 && <span className="chip"><Loader2 size={12} className="animate-spin" /> Streaming tiles</span>}
          {ready && <span className="chip" title={photoOn ? 'Google Photorealistic 3D Tiles' : 'OpenStreetMap footprints extruded to mapped heights'}>{photoOn ? `Photorealistic 3D · ${PHOTOREAL_SOURCE}` : 'Real OSM buildings · stylized facades'}</span>}
          {moving && <span className="chip" title="Roads are real OpenStreetMap streets; the vehicles are a simulation">Moving traffic is illustrative, not live</span>}
        </div>
      </div>

      <div className="absolute bottom-8 right-[436px] z-10 hidden flex-col gap-2 lg:flex">
        <button className={ctl} aria-label="Zoom in" onClick={() => zoom(0.45)}><Plus size={18} /></button>
        <button className={ctl} aria-label="Zoom out" onClick={() => zoom(-0.8)}><Minus size={18} /></button>
        <button className={ctl} aria-label="Orbit left" onClick={() => orbit(-35)}><RotateCcw size={17} /></button>
        <button className={ctl} aria-label="Orbit right" onClick={() => orbit(35)}><RotateCw size={17} /></button>
        <button className={ctl} aria-label={topDown ? 'Tilt to 3D view' : 'Top-down view'} aria-pressed={!topDown} onClick={() => orbit(0, topDown ? -35 : -89.9)}><Box size={18} className={topDown ? '' : 'text-ice-300'} /></button>
        <button className={ctl} aria-label="Reset north" onClick={() => orbit(-heading)}><Compass size={18} style={{ transform: `rotate(${-heading - 45}deg)` }} /></button>
      </div>
    </div>
  );
}
