import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { RotateCcw } from 'lucide-react';
import { Page } from '../components/Page';
import { Glass, Segmented, Toggle } from '../components/Glass';
import { useApp, type Settings as S } from '../state/app';
import { CREDENTIALS, HAS_PHOTOREAL } from '../services';

function Card({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <Glass strong className="p-5">
      <h2 className="text-[15px] font-medium">{title}</h2>
      {sub && <p className="mb-3 mt-0.5 text-xs text-white/45">{sub}</p>}
      <div className="space-y-1">{children}</div>
    </Glass>
  );
}

const SOURCES: [string, string, 'real' | 'sample' | 'off'][] = [
  ['State & district boundaries', 'India GeoJSON (36 states/UTs, 760 districts)', 'real'],
  ['Satellite imagery', 'Esri World Imagery', 'real'],
  ['Buildings, roads, industrial land', 'OpenStreetMap via OpenFreeMap', 'real'],
  ['Terrain', 'AWS Terrain Tiles (Mapzen)', 'real'],
  ['Power plants', 'WRI Global Power Plant Database v1.3', 'real'],
  ['AQI & pollutant readings', 'Illustrative sample dataset', 'sample'],
  ['Forecasts & model metrics', 'Demonstration values', 'sample'],
  ['Alerts', 'Sample alerts', 'sample'],
  ['Monitoring-station locations', 'CPCB / OpenAQ — not connected', 'off'],
  ['Live traffic & vehicle counts', 'Not connected', 'off'],
  ['Satellite fire detections', 'NASA FIRMS — needs key', 'off'],
  ['Photorealistic 3D city tiles', HAS_PHOTOREAL ? `Google Photorealistic 3D Tiles (${CREDENTIALS.googleKey ? 'Map Tiles API key' : 'Cesium ion token'})` : 'Google via Cesium ion or Map Tiles API — add a key to .env.local', HAS_PHOTOREAL ? 'real' : 'off'],
  ['Map engine', 'CesiumJS 3D globe', 'real'],
];
const BADGE = { real: ['Real data', '#34e0a1'], sample: ['Sample', '#facc15'], off: ['Not connected', '#94a3b8'] } as const;

export default function Settings() {
  const { settings, setSettings } = useApp();
  const set = (p: Partial<S>) => setSettings({ ...settings, ...p });
  return (
    <Page kicker="Preferences" title="Settings" actions={
      <button onClick={() => setSettings({ ...settings, photoreal: false, terrain: true, buildings: true, reducedMotion: false, tempUnit: 'C' })} className="glass glass-hover flex items-center gap-2 rounded-2xl! px-4 py-2 text-sm"><RotateCcw size={15} /> Reset display defaults</button>
    }>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Map" sub="Applied live to the map and sources views.">
          <Toggle on={settings.photoreal && HAS_PHOTOREAL} disabled={!HAS_PHOTOREAL} onChange={(v) => set({ photoreal: v })} label="Google photorealistic 3D tiles"
            hint={HAS_PHOTOREAL ? 'Flat imagery in most Indian cities (no 3D mesh yet)' : 'Add VITE_CESIUM_ION_TOKEN or VITE_GOOGLE_MAPS_API_KEY'} />
          <Toggle on={settings.terrain} onChange={(v) => set({ terrain: v })} label="3D terrain" hint="Elevation from AWS terrain tiles" />
          <Toggle on={settings.buildings} onChange={(v) => set({ buildings: v })} label="3D buildings" hint="OpenStreetMap footprints, mapped heights, roof colours from imagery" />
        </Card>
        <Card title="Display">
          <Toggle on={settings.reducedMotion} onChange={(v) => set({ reducedMotion: v })} label="Reduce motion" hint="Also follows your system setting" />
          <div className="flex items-center justify-between px-2 py-2 text-sm"><span>Temperature unit</span>
            <Segmented id="unit" size="sm" value={settings.tempUnit} onChange={(v) => set({ tempUnit: v })} options={[{ value: 'C', label: '°C' }, { value: 'F', label: '°F' }]} />
          </div>
        </Card>
        <Card title="Notifications" sub="Thresholds and categories live in the alert center.">
          <div className="px-2 py-1 text-sm text-white/70">AQI threshold: <b className="text-white">{settings.notify.aqiThreshold}</b> · minimum severity: <b className="text-white">{settings.notify.minSeverity}</b></div>
          <Link to="/alerts" className="block px-2 pt-1 text-sm text-ice-300 hover:underline">Edit notification preferences →</Link>
        </Card>
      </div>
      <Glass strong className="mt-4 p-5">
        <h2 className="text-[15px] font-medium">Data sources</h2>
        <p className="mb-3 mt-0.5 text-xs text-white/45">What is real, what is sample, and what is waiting for an integration.</p>
        <ul className="divide-y divide-white/5">
          {SOURCES.map(([what, src, kind]) => (
            <li key={what} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
              <span className="text-white/90">{what}</span>
              <span className="flex items-center gap-3"><span className="text-white/50">{src}</span><span className="chip text-[10px]!"><i className="h-1.5 w-1.5 rounded-full" style={{ background: BADGE[kind][1] }} />{BADGE[kind][0]}</span></span>
            </li>
          ))}
        </ul>
      </Glass>
    </Page>
  );
}
