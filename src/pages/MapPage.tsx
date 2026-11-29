import { useCallback, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import { Globe, Layers, PanelRightOpen } from 'lucide-react';
import { MapView, type LayerState, type MapTarget, type Selection } from '../components/MapView';
import { Breadcrumbs, ContextPanel, LayerNotices, LayerPanel, Legend, SearchBox } from '../components/MapPanels';
import { cx } from '../components/Glass';

export const DEFAULT_LAYERS: LayerState = {
  metric: 'aqi', view: 'now', overlayOpacity: 0.75, stateFill: true, heatmap: true, stations: true, hotspots: false, alertZones: false,
  temperature: false, humidity: false, windDir: false, windSpeed: false,
  factories: false, industrial: false, plants: false, construction: false, traffic: false, fires: false,
};

function targetFromParams(p: URLSearchParams): MapTarget {
  const lng = Number(p.get('lng')), lat = Number(p.get('lat'));
  if (p.get('lng') && Number.isFinite(lng) && Number.isFinite(lat) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180)
    return { kind: 'point', at: [lng, lat], select: p.get('select') === '1' };
  if (p.get('neighborhood')) return { kind: 'neighborhood', id: p.get('neighborhood')! };
  if (p.get('city')) return { kind: 'city', id: p.get('city')! };
  if (p.get('state')) return { kind: 'state', name: p.get('state')! };
  return { kind: 'india' };
}

export function useMapNav(initial: MapTarget) {
  const [target, setTarget] = useState<MapTarget & { n: number }>({ ...initial, n: 0 });
  const go = useCallback((t: MapTarget) => setTarget((p) => ({ ...t, n: p.n + 1 })), []);
  return { target, go };
}

export default function MapPage() {
  const [params] = useSearchParams();
  const initial = useMemo(() => targetFromParams(params), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [layers, setLayers] = useState<LayerState>(() => ({ ...DEFAULT_LAYERS, ...(params.get('layer') === 'stations' ? { stations: true, hotspots: true } : {}) }));
  const set = useCallback((p: Partial<LayerState>) => setLayers((l) => ({ ...l, ...p })), []);
  const { target, go } = useMapNav(initial);
  const [sel, setSel] = useState<Selection>({ level: 'india' });
  const [layersOpen, setLayersOpen] = useState(() => innerWidth >= 1024);
  const [panelOpen, setPanelOpen] = useState(true);
  const onSelect = useCallback((s: Selection) => { setSel(s); setPanelOpen(true); }, []);

  return (
    <div className="fixed inset-0 overflow-hidden bg-night-950">
      <MapView layers={layers} target={target} onSelect={onSelect} onNavigate={go} />

      {/* top-left: search + breadcrumbs */}
      <div className="pointer-events-none absolute inset-x-3 top-[68px] z-20 flex flex-col gap-2 md:top-[96px] lg:left-4 lg:right-[440px] lg:flex-row lg:items-start">
        <div className="pointer-events-auto w-full lg:w-[320px]"><SearchBox onGo={go} /></div>
        <div className="pointer-events-auto flex min-w-0 items-center gap-2">
          <Breadcrumbs sel={sel} onGo={go} />
          {sel.level !== 'india' && (
            <button onClick={() => go({ kind: 'india' })} className="glass glass-hover flex shrink-0 items-center gap-2 rounded-2xl! px-3 py-2.5 text-sm"><Globe size={16} /> <span className="hidden sm:inline">Back to India</span></button>
          )}
        </div>
      </div>

      {/* left: layer manager */}
      <AnimatePresence>
        {layersOpen && (
          <motion.div initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            className="absolute inset-x-3 bottom-3 top-[120px] z-30 lg:bottom-auto lg:left-4 lg:right-auto lg:top-[160px] lg:w-[320px]">
            <LayerPanel layers={layers} set={set} onClose={() => setLayersOpen(false)} />
          </motion.div>
        )}
      </AnimatePresence>
      {!layersOpen && (
        <button onClick={() => setLayersOpen(true)} className="glass glass-hover absolute left-3 top-[172px] z-20 flex items-center gap-2 rounded-2xl! px-4 py-2.5 text-sm lg:left-4 lg:top-[160px]">
          <Layers size={16} /> Layers
        </button>
      )}

      {/* bottom-left: legend + honest notices */}
      <div className={cx('absolute bottom-4 left-4 z-10 hidden lg:block', layersOpen && 'lg:hidden xl:block xl:left-[350px]')}><Legend layers={layers} /></div>
      <div className="pointer-events-none absolute inset-x-0 bottom-6 z-10 hidden px-4 lg:block"><LayerNotices layers={layers} /></div>

      {/* right: context / inspector (bottom sheet on small screens) */}
      <AnimatePresence>
        {panelOpen && (
          <motion.aside key="panel" aria-label="Location details"
            initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 30 }} transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
            className="glass glass-strong absolute inset-x-2 bottom-2 z-20 max-h-[46dvh] overflow-y-auto rounded-[28px]! p-4 lg:inset-x-auto lg:bottom-auto lg:right-4 lg:top-[96px] lg:max-h-[calc(100dvh-112px)] lg:w-[410px] lg:p-5">
            <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-white/25 lg:hidden" aria-hidden />
            <motion.div key={`${sel.level}-${sel.cityId}-${sel.state}-${sel.district}-${sel.building?.at.join()}-${sel.facility?.at.join()}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }}>
              <ContextPanel sel={sel} layers={layers} onGo={go} onClose={() => setPanelOpen(false)} />
            </motion.div>
          </motion.aside>
        )}
      </AnimatePresence>
      {!panelOpen && (
        <button onClick={() => setPanelOpen(true)} className="glass glass-hover absolute bottom-4 right-4 z-20 flex items-center gap-2 rounded-2xl! px-4 py-2.5 text-sm lg:top-[96px] lg:bottom-auto">
          <PanelRightOpen size={16} /> Details
        </button>
      )}
    </div>
  );
}
