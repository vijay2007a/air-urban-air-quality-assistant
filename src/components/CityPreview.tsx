import { useEffect, useRef, useState } from 'react';
import { Building2, Maximize2, RotateCcw } from 'lucide-react';
import type { LngLat } from '../lib/geo';

/** Express Avenue / Anna Salai, Chennai: among the best-mapped OSM building heights in the city. */
export const PREVIEW_CENTER: LngLat = [80.2641, 13.0587];

type Status = 'loading' | 'ready' | 'error';

/** Live CesiumJS view of a real Chennai block: tallest mapped building selected, traffic moving on the real streets. */
export function CityPreview({ onExpand, reducedMotion, photoreal }: { onExpand: (at: LngLat) => void; reducedMotion: boolean; photoreal: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const selected = useRef<LngLat>(PREVIEW_CENTER);
  const [status, setStatus] = useState<Status>('loading');
  const [mode, setMode] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let disposed = false, cleanup = () => {};
    (async () => {
      // Cesium is large: load it after the hero has painted
      const [{ createGlobe, syncPhotorealVisibility, showSelection, footprintHeights, Traffic, Cesium, PHOTOREAL, PHOTOREAL_SOURCE }, { buildingsAround }, { centroid, haversine }] =
        await Promise.all([import('../lib/globe'), import('../lib/mvt'), import('../lib/geo')]);
      if (disposed || !ref.current) return;
      const g = await createGlobe(ref.current, { mini: true });
      const v = g.viewer;
      const traffic = new Traffic(v);
      cleanup = () => { traffic.stop(); if (!v.isDestroyed()) v.destroy(); };
      if (disposed) return cleanup();
      const mesh = PHOTOREAL && photoreal;
      setMode(mesh ? `Photorealistic · ${PHOTOREAL_SOURCE}` : 'Real OSM buildings · stylized facades');

      // the tallest mapped building near the preview centre becomes the selection
      const fps = (await buildingsAround(PREVIEW_CENTER, 0)).filter((f) => haversine(centroid(f.ring), PREVIEW_CENTER) < 350);
      const best = fps.reduce<(typeof fps)[number] | undefined>((a, f) => (f.height > (a?.height ?? 0) ? f : a), undefined);
      const at = best ? centroid(best.ring) : PREVIEW_CENTER;
      selected.current = at;
      let target = Cesium.Cartesian3.fromDegrees(at[0], at[1], 30);
      let heading = Cesium.Math.toRadians(-35), range = 560;
      const pitch = Cesium.Math.toRadians(-30);
      v.camera.lookAt(target, new Cesium.HeadingPitchRange(heading, pitch, range));
      syncPhotorealVisibility(g, mesh);

      if (!mesh) await g.buildings.loadAround(at, 0);
      else if (g.tileset) await new Promise<void>((done) => { const off = g.tileset!.initialTilesLoaded.addEventListener(() => { off(); done(); }); setTimeout(done, 12000); });
      if (disposed) return;
      if (best) {
        const { base, top } = await footprintHeights(g, best);
        if (disposed) return;
        showSelection(g, best.ring, base, top);
        target = Cesium.Cartesian3.fromDegrees(at[0], at[1], (base + top) / 2);
        range = Math.max(330, (top - base) * 4.6);
        v.camera.lookAt(target, new Cesium.HeadingPitchRange(heading, pitch, range));
      }
      // vehicles drawn 1.6× so motion reads at this size; positions are illustrative, roads are real
      if (!reducedMotion) traffic.start(at, 70, 0.5, 1.6);
      setStatus('ready');

      // slow cinematic orbit until the visitor takes over (drag orbits around the building, wheel zooms)
      v.scene.screenSpaceCameraController.enableInputs = !matchMedia('(pointer: coarse)').matches; // touch users can still scroll past
      let orbit = !reducedMotion;
      const h = new Cesium.ScreenSpaceEventHandler(v.canvas);
      for (const t of [Cesium.ScreenSpaceEventType.LEFT_DOWN, Cesium.ScreenSpaceEventType.RIGHT_DOWN, Cesium.ScreenSpaceEventType.MIDDLE_DOWN, Cesium.ScreenSpaceEventType.WHEEL])
        h.setInputAction(() => { orbit = false; }, t);
      const offTick = v.scene.preRender.addEventListener(() => {
        if (!orbit) return;
        heading += 0.0016;
        v.camera.lookAt(target, new Cesium.HeadingPitchRange(heading, pitch, range));
      });
      cleanup = () => { offTick(); h.destroy(); traffic.stop(); if (!v.isDestroyed()) v.destroy(); };
    })().catch((e) => { console.error('3D preview failed', e); if (!disposed) setStatus('error'); });
    return () => { disposed = true; cleanup(); };
  }, [reducedMotion, photoreal, attempt]);

  return (
    <div className="glass relative h-full w-full overflow-hidden p-[5px]">
      <div className="relative h-full w-full overflow-hidden rounded-[22px] bg-night-900">
        {/* Cesium's widget CSS is unlayered and sizes its own container, so size a wrapper instead */}
        <div className="absolute inset-0"><div ref={ref} className="h-full w-full" role="img" aria-label="Interactive 3D view of a real Chennai block; drag to orbit, scroll to zoom" /></div>
        {status === 'loading' && <div className="skeleton absolute inset-0 rounded-none!" />}
        {status === 'error' && (
          <div className="absolute inset-0 grid place-items-center text-center text-sm text-white/60">
            <div>3D view couldn't load.<br />
              <button onClick={() => { setStatus('loading'); setAttempt((a) => a + 1); }} className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-white hover:bg-white/15"><RotateCcw size={14} /> Retry</button>
            </div>
          </div>
        )}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-[#06182c]/85 to-transparent" />
        <div className="absolute inset-x-0 top-0 flex items-center justify-between px-4 py-3">
          <span className="flex items-center gap-2 text-[clamp(13px,1.05vw,17px)] text-white/95"><Building2 size={18} strokeWidth={1.7} /> 3D City View (Chennai)</span>
          <button aria-label="Open this building in the full 3D map" onClick={() => onExpand(selected.current)} className="grid h-8 w-8 place-items-center rounded-lg text-white/90 hover:bg-white/10">
            <Maximize2 size={18} strokeWidth={1.8} />
          </button>
        </div>
        {mode && <span className="chip pointer-events-none absolute bottom-2 right-2 text-[10px]!" title="Footprints and heights are real OpenStreetMap data; facade textures and moving traffic are illustrative">{mode}</span>}
      </div>
    </div>
  );
}
