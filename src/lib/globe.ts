/**
 * CesiumJS engine for the 3D city map.
 *
 * Photorealistic mode (Google Photorealistic 3D Tiles) turns on when either credential is present in .env.local:
 *   VITE_CESIUM_ION_TOKEN     — free Cesium ion account; streams Google's tiles as ion asset 2275207 + Cesium World Terrain
 *   VITE_GOOGLE_MAPS_API_KEY  — Google Maps Platform key with the Map Tiles API enabled
 * Without either, the honest fallback is Esri satellite imagery on real terrain plus real OSM building footprints
 * extruded to their mapped heights, each tinted with its own roof colour sampled from the imagery.
 */
import * as Cesium from 'cesium';
import 'cesium/Build/Cesium/Widgets/widgets.css';
import { CREDENTIALS, HAS_PHOTOREAL, TILES } from '../services';
import { buildingsAround, featuresAround, tileOf, type Footprint } from './mvt';
import { centroid, hash01, haversine, pointInGeom, type LngLat } from './geo';

const { ionToken: ION_TOKEN, googleKey: GOOGLE_KEY } = CREDENTIALS;
if (ION_TOKEN) Cesium.Ion.defaultAccessToken = ION_TOKEN;
if (GOOGLE_KEY) Cesium.GoogleMaps.defaultApiKey = GOOGLE_KEY;

export const PHOTOREAL = HAS_PHOTOREAL;
export const PHOTOREAL_SOURCE = GOOGLE_KEY ? 'Google Map Tiles API' : ION_TOKEN ? 'Google via Cesium ion' : null;
/** Above this camera height the Google mesh is hidden and the imagery globe takes over (never both at once). */
export const PHOTOREAL_MAX_HEIGHT = 60_000;
export { Cesium };

/* ───────────── terrain: AWS terrarium tiles decoded in the browser (keyless) ───────────── */
const demCache = new Map<string, Promise<Float32Array>>();
function terrarium(z: number, x: number, y: number) {
  const key = `${z}/${x}/${y}`;
  if (!demCache.has(key)) {
    if (demCache.size > 400) demCache.delete(demCache.keys().next().value!);
    demCache.set(key, (async () => {
      const url = TILES.dem.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
      const res = await fetch(url);
      if (!res.ok) throw new Error(`terrain ${res.status}`);
      const bmp = await createImageBitmap(await res.blob());
      const c = new OffscreenCanvas(256, 256), g = c.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(bmp, 0, 0);
      const d = g.getImageData(0, 0, 256, 256).data, h = new Float32Array(256 * 256);
      // terrarium = R·256 + G + B/256 − 32768; sea floor clamped to 0 so coasts don't drape into the ocean
      for (let i = 0; i < h.length; i++) h[i] = Math.max(0, d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768);
      return h;
    })().catch((e) => { demCache.delete(key); throw e; }));
  }
  return demCache.get(key)!;
}

export function terrariumTerrain() {
  const N = 65;
  return new Cesium.CustomHeightmapTerrainProvider({
    width: N, height: N, tilingScheme: new Cesium.WebMercatorTilingScheme(),
    callback: async (x, y, level) => {
      const z = Math.min(level, 12), s = 2 ** (level - z);
      try {
        const h = await terrarium(z, Math.floor(x / s), Math.floor(y / s));
        const span = 255 / s, ox = (x % s) * span, oy = (y % s) * span, out = new Float32Array(N * N);
        for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
          const u = ox + (i / (N - 1)) * span, v = oy + (j / (N - 1)) * span;
          const u0 = Math.floor(u), v0 = Math.floor(v), u1 = Math.min(255, u0 + 1), v1 = Math.min(255, v0 + 1), fu = u - u0, fv = v - v0;
          out[j * N + i] = (h[v0 * 256 + u0] * (1 - fu) + h[v0 * 256 + u1] * fu) * (1 - fv) + (h[v1 * 256 + u0] * (1 - fu) + h[v1 * 256 + u1] * fu) * fv;
        }
        return out;
      } catch {
        return new Float32Array(N * N); // unreachable tile: flat rather than a hole
      }
    },
  });
}

/* ───────────── viewer ───────────── */
export type Globe = { viewer: Cesium.Viewer; tileset?: Cesium.Cesium3DTileset; buildings: OsmBuildings; terrain: Cesium.TerrainProvider };

export async function createGlobe(container: HTMLElement, { mini = false, terrain = true } = {}): Promise<Globe> {
  const satellite = new Cesium.UrlTemplateImageryProvider({ url: TILES.satellite, maximumLevel: 19, credit: new Cesium.Credit(TILES.satelliteAttribution) });
  satellite.errorEvent.addEventListener((e: Cesium.TileProviderError) => { e.retry = e.timesRetried < 3; });
  const terrainProvider: Cesium.TerrainProvider = ION_TOKEN ? await Cesium.createWorldTerrainAsync() : terrariumTerrain();
  const viewer = new Cesium.Viewer(container, {
    baseLayer: new Cesium.ImageryLayer(satellite), terrainProvider: terrain ? terrainProvider : new Cesium.EllipsoidTerrainProvider(),
    baseLayerPicker: false, geocoder: false, homeButton: false, sceneModePicker: false, navigationHelpButton: false, animation: false,
    timeline: false, fullscreenButton: false, infoBox: false, selectionIndicator: false, scene3DOnly: true,
    requestRenderMode: !mini, maximumRenderTimeChange: Infinity, msaaSamples: 1, shadows: !PHOTOREAL, // MSAA + the AO pass hides opaque primitives; FXAA smooths edges instead
  });
  const s = viewer.scene;
  s.backgroundColor = Cesium.Color.fromCssColorString('#030a16');
  s.globe.baseColor = Cesium.Color.fromCssColorString('#06142a');
  s.globe.depthTestAgainstTerrain = true;
  s.globe.maximumScreenSpaceError = mini ? 2.5 : 1.6;
  s.screenSpaceCameraController.minimumZoomDistance = 30;
  s.screenSpaceCameraController.maximumZoomDistance = 2.2e7;
  s.postProcessStages.fxaa.enabled = true;
  if (s.skyAtmosphere) s.skyAtmosphere.brightnessShift = -0.15;
  // golden-hour sun over Chennai (~16:10 IST): warm light and long soft shadows give the city depth
  viewer.clock.currentTime = Cesium.JulianDate.fromIso8601('2026-02-18T10:40:00Z');
  s.highDynamicRange = false; // HDR tone-mapping washes this scene out to a flat haze
  viewer.clock.shouldAnimate = false;
  viewer.shadowMap.softShadows = true;
  viewer.shadowMap.size = mini ? 1024 : 2048;
  viewer.shadowMap.darkness = 0.42;
  viewer.shadowMap.maximumDistance = 2500;
  viewer.cesiumWidget.screenSpaceEventHandler.removeInputAction(Cesium.ScreenSpaceEventType.LEFT_DOUBLE_CLICK);
  // soft clay-model look: brighter sun + screen-space ambient occlusion in the creases between buildings
  s.light = new Cesium.SunLight({ intensity: 2.1 });
  if (!PHOTOREAL && Cesium.PostProcessStageLibrary.isAmbientOcclusionSupported(s)) {
    const ao = s.postProcessStages.ambientOcclusion;
    ao.enabled = true;
    Object.assign(ao.uniforms, { intensity: 2.4, bias: 0.12, lengthCap: 0.3, stepSize: 1.6, blurStepSize: 1.2 });
  }

  // real OSM footprints are always available: the keyless renderer, and the selection layer on top of photogrammetry
  const globe: Globe = { viewer, terrain: terrainProvider, buildings: new OsmBuildings(viewer) };
  if (PHOTOREAL) {
    globe.tileset = await Cesium.createGooglePhotorealistic3DTileset({ onlyUsingWithGoogleGeocoder: true }, {
      maximumScreenSpaceError: mini ? 24 : 12, shadows: Cesium.ShadowMode.DISABLED, // the mesh already has natural baked lighting
    });
    s.primitives.add(globe.tileset);
  }
  return globe;
}

/** Google's terms don't allow mixing its mesh with another basemap, so near the ground the Google mesh replaces the imagery globe. */
export function syncPhotorealVisibility(g: Globe, enabled = true) {
  if (!g.tileset) return;
  const near = g.viewer.camera.positionCartographic.height < PHOTOREAL_MAX_HEIGHT;
  g.tileset.show = enabled && near;
  g.viewer.scene.globe.show = !g.tileset.show;
}

/* ───────────── keyless 3D city: real OSM footprints with stylized facades + tree canopy seen in the imagery ───────────── */
const imageryTiles = new Map<string, Promise<ImageData | null>>();
/** Esri satellite tile (z16, ~2.4 m/px) as pixels; used to find tree canopy. */
function imageryTile(x: number, y: number) {
  const key = `${x}/${y}`;
  if (!imageryTiles.has(key)) {
    if (imageryTiles.size > 240) imageryTiles.delete(imageryTiles.keys().next().value!);
    const url = TILES.satellite.replace('{z}', '16').replace('{x}', String(x)).replace('{y}', String(y));
    imageryTiles.set(key, fetch(url).then((r) => r.blob()).then(createImageBitmap).then((b) => {
      const c = new OffscreenCanvas(256, 256), g = c.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(b, 0, 0);
      return g.getImageData(0, 0, 256, 256);
    }).catch(() => null));
  }
  return imageryTiles.get(key)!;
}

/**
 * Stylized facade shader on the real footprints: floors every 3.4 m, glazing with a sky-reflecting fresnel,
 * cream/white/grey plaster typical of Chennai, curtain-wall glass on some towers, darker ground-floor band, textured roofs.
 * Works in a local frame around `ref` (camera offset passed per frame) so window grids stay crisp in float32.
 */
const FACADE_GLSL = `
float h11(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
czm_material czm_getMaterial(czm_materialInput mi) {
  czm_material m = czm_getDefaultMaterial(mi);
  vec3 rel = camOff + czm_inverseViewRotation * (-mi.positionToEyeEC);
  vec3 nW = normalize(czm_inverseViewRotation * mi.normalEC);
  float h = dot(rel, upW);
  vec2 plan = vec2(dot(rel, eastW), dot(rel, northW));
  float rnd = h11(floor(plan / 26.0));
  vec3 wall = mix(vec3(0.88, 0.84, 0.76), vec3(0.95, 0.94, 0.91), rnd);
  if (rnd > 0.72) wall = mix(vec3(0.74, 0.77, 0.8), vec3(0.83, 0.85, 0.87), fract(rnd * 7.0));
  if (rnd < 0.12) wall = vec3(0.86, 0.73, 0.62);
  if (abs(dot(nW, upW)) > 0.6) {
    float grain = h11(floor(plan * 1.6)) * 0.05 + h11(floor(plan * 0.35)) * 0.06;
    m.diffuse = wall * 0.78 + grain;
    m.specular = 0.02;
    m.shininess = 2.0;
    return m;
  }
  vec3 tangent = normalize(cross(upW, nW));
  float s = dot(rel, tangent);
  bool tower = rnd > 0.86;
  float fy = fract(h / 3.4), fx = fract(s / (tower ? 1.6 : 3.2));
  bool win = h > 3.6 && fy > (tower ? 0.08 : 0.3) && fy < (tower ? 0.95 : 0.78) && fx > (tower ? 0.04 : 0.2) && fx < (tower ? 0.96 : 0.8);
  float facing = clamp(1.0 - abs(dot(normalize(mi.positionToEyeEC), mi.normalEC)), 0.0, 1.0);
  vec3 glass = mix(vec3(0.13, 0.19, 0.26), vec3(0.55, 0.68, 0.8), pow(facing, 1.6));
  glass += 0.05 * h11(floor(vec2(s / 3.2, h / 3.4)));
  vec3 base = h < 3.6 ? wall * 0.72 : wall;
  float sill = smoothstep(0.26, 0.3, fy) - smoothstep(0.8, 0.84, fy);
  m.diffuse = win ? glass : base * (1.0 - 0.06 * sill);
  m.specular = win ? 0.55 : 0.03;
  m.shininess = win ? 60.0 : 3.0;
  return m;
}`;

export type Tree = { at: LngLat; r: number; h: number; shade: number };
/**
 * Tree canopies where the satellite photo actually shows dark-green vegetation (excess-green index),
 * skipping points inside mapped buildings. Positions are observed, not invented; sizes are approximate.
 */
export async function treesAround(at: LngLat, fps: Footprint[]): Promise<Tree[]> {
  const c = tileOf(at, 15), n = 2 ** 16, STEP = 8; // ≈ 19 m sampling grid
  const cell = (p: LngLat) => `${Math.floor(p[0] * 800)}/${Math.floor(p[1] * 800)}`;
  const index = new Map<string, LngLat[][]>();
  for (const f of fps) {
    const xs = f.ring.map((p) => p[0]), ys = f.ring.map((p) => p[1]);
    for (let x = Math.floor(Math.min(...xs) * 800); x <= Math.floor(Math.max(...xs) * 800); x++)
      for (let y = Math.floor(Math.min(...ys) * 800); y <= Math.floor(Math.max(...ys) * 800); y++) {
        const k = `${x}/${y}`; (index.get(k) ?? index.set(k, []).get(k)!).push(f.ring);
      }
  }
  const inBuilding = (p: LngLat) => (index.get(cell(p)) ?? []).some((ring) => pointInGeom(p, { type: 'Polygon', coordinates: [ring] }));
  const jobs: Promise<Tree[]>[] = [];
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let sx = 0; sx < 2; sx++) for (let sy = 0; sy < 2; sy++) {
    const x = (c.x + dx) * 2 + sx, y = (c.y + dy) * 2 + sy;
    jobs.push(imageryTile(x, y).then((img) => {
      const out: Tree[] = [];
      if (!img) return out;
      for (let py = 3; py < 253; py += STEP) for (let px = 3; px < 253; px += STEP) {
        const j = hash01(`${x}/${y}/${px}/${py}`), qx = px + Math.round((j - 0.5) * 4), qy = py + Math.round((hash01(`${j}`) - 0.5) * 4);
        let r = 0, g = 0, b = 0;
        for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) { const i = ((qy + oy) * 256 + qx + ox) * 4; r += img.data[i]; g += img.data[i + 1]; b += img.data[i + 2]; }
        r /= 9; g /= 9; b /= 9;
        if (2 * g - r - b < 16 || (r + g + b) / 3 > 125 || g < 38) continue; // not dark-green canopy
        const lon = ((x + qx / 256) / n) * 360 - 180, lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + qy / 256)) / n))) * 180) / Math.PI;
        if (inBuilding([lon, lat])) continue;
        const rad = 2.6 + j * 2.6;
        out.push({ at: [lon, lat], r: rad, h: rad * (0.8 + hash01(`h${j}`) * 0.25), shade: j });
      }
      return out;
    }));
  }
  // keep the canopy nearest the view: enough for the scene, cheap enough to build in a couple of seconds
  return (await Promise.all(jobs)).flat().sort((a, b) => haversine(a.at, at) - haversine(b.at, at)).slice(0, 5000);
}

/** Keeps nudging the request-render loop until an async primitive has finished building in the workers. */
function whenReady(v: Cesium.Viewer, p: Cesium.Primitive, alive: () => boolean) {
  return new Promise<void>((done) => {
    const tick = setInterval(() => { if (p.ready || v.isDestroyed() || !alive()) { clearInterval(tick); done(); } else v.scene.requestRender(); }, 60);
  });
}

export type PlacedFootprint = Footprint & { ground: number };

export class OsmBuildings {
  private primitive?: Cesium.Primitive;
  private trees?: Cesium.Primitive;
  private tileKey = '';
  private run = 0;
  private ref = new Cesium.Cartesian3();
  private readonly material = new Cesium.Material({
    fabric: { type: 'CityFacade', uniforms: { camOff: new Cesium.Cartesian3(), upW: new Cesium.Cartesian3(0, 0, 1), eastW: new Cesium.Cartesian3(1, 0, 0), northW: new Cesium.Cartesian3(0, 1, 0) }, source: FACADE_GLSL },
  });
  readonly byId = new Map<string, PlacedFootprint>();
  show = true;
  onLoading?: (loading: boolean) => void;
  constructor(private viewer: Cesium.Viewer) {
    viewer.scene.preRender.addEventListener(() => {
      Cesium.Cartesian3.subtract(viewer.camera.positionWC, this.ref, this.material.uniforms.camOff);
    });
  }

  /** Streams the 3×3 block of z14 tiles around a point (only rebuilt when the centre tile changes). */
  async loadAround(at: LngLat, radius = 1) {
    const t = tileOf(at, 14), key = `${t.x}/${t.y}/${radius}`;
    if (key === this.tileKey) return;
    this.tileKey = key;
    const run = ++this.run, alive = () => run === this.run, v = this.viewer;
    this.onLoading?.(true);
    try {
      // only what a street-level view can see; dense areas (T. Nagar) have 50k+ footprints in the full 3×3 block
      const T0 = performance.now(); // DEBUG-T
      const fps = (await buildingsAround(at, radius)).filter((f) => haversine(f.ring[0], at) < 1.8);
      console.warn(`DEBUG-T footprints ${fps.length} ${Math.round(performance.now() - T0)}ms`); // DEBUG-T
      const [grounds, trees, [refGround]] = await Promise.all([
        Cesium.sampleTerrain(v.terrainProvider, 12, fps.map((f) => Cesium.Cartographic.fromDegrees(...centroid(f.ring)))),
        treesAround(at, fps),
        Cesium.sampleTerrain(v.terrainProvider, 12, [Cesium.Cartographic.fromDegrees(...at)]),
      ]);
      console.warn(`DEBUG-T grounds+trees ${trees.length} ${Math.round(performance.now() - T0)}ms`); // DEBUG-T
      const treeGround = await Cesium.sampleTerrain(v.terrainProvider, 12, trees.map((tr) => Cesium.Cartographic.fromDegrees(...tr.at)));
      console.warn(`DEBUG-T treeGround ${Math.round(performance.now() - T0)}ms`); // DEBUG-T
      if (!alive() || v.isDestroyed()) return;
      this.byId.clear();
      const buildings = new Cesium.Primitive({
        geometryInstances: fps.map((f, i) => {
          const ground = grounds[i]?.height ?? 0;
          this.byId.set(f.id, { ...f, ground });
          return new Cesium.GeometryInstance({
            id: f.id,
            geometry: new Cesium.PolygonGeometry({
              polygonHierarchy: new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray(f.ring.flat())),
              height: ground + f.base, extrudedHeight: ground + f.height, vertexFormat: Cesium.MaterialAppearance.MaterialSupport.BASIC.vertexFormat,
            }),
          });
        }),
        appearance: new Cesium.MaterialAppearance({ material: this.material, materialSupport: Cesium.MaterialAppearance.MaterialSupport.BASIC, faceForward: true, closed: true }),
        shadows: Cesium.ShadowMode.ENABLED, asynchronous: true, show: this.show,
      });
      const canopy = trees.length ? new Cesium.Primitive({
        geometryInstances: trees.map((tr, i) => new Cesium.GeometryInstance({
          geometry: new Cesium.EllipsoidGeometry({ radii: new Cesium.Cartesian3(tr.r, tr.r, tr.h), stackPartitions: 7, slicePartitions: 9, vertexFormat: Cesium.PerInstanceColorAppearance.VERTEX_FORMAT }),
          modelMatrix: Cesium.Transforms.eastNorthUpToFixedFrame(Cesium.Cartesian3.fromDegrees(tr.at[0], tr.at[1], (treeGround[i]?.height ?? 0) + 2.2 + tr.h)),
          attributes: { color: Cesium.ColorGeometryInstanceAttribute.fromColor(Cesium.Color.fromHsl(0.27 + tr.shade * 0.06, 0.42, 0.2 + tr.shade * 0.08)) },
        })),
        appearance: new Cesium.PerInstanceColorAppearance({ closed: true }), shadows: Cesium.ShadowMode.ENABLED, asynchronous: true, show: this.show, allowPicking: false,
      }) : undefined;
      // local frame for the facade grid, anchored on the ground at the load centre
      this.ref = Cesium.Cartesian3.fromDegrees(at[0], at[1], refGround?.height ?? 0);
      const enu = Cesium.Transforms.eastNorthUpToFixedFrame(this.ref);
      this.material.uniforms.eastW = Cesium.Cartesian3.fromCartesian4(Cesium.Matrix4.getColumn(enu, 0, new Cesium.Cartesian4()));
      this.material.uniforms.northW = Cesium.Cartesian3.fromCartesian4(Cesium.Matrix4.getColumn(enu, 1, new Cesium.Cartesian4()));
      this.material.uniforms.upW = Cesium.Cartesian3.fromCartesian4(Cesium.Matrix4.getColumn(enu, 2, new Cesium.Cartesian4()));
      v.scene.primitives.add(buildings);
      if (canopy) v.scene.primitives.add(canopy);
      console.warn(`DEBUG-T primitives created ${Math.round(performance.now() - T0)}ms`); // DEBUG-T
      await Promise.all([whenReady(v, buildings, alive).then(() => console.warn(`DEBUG-T buildings ready ${Math.round(performance.now() - T0)}ms`)), canopy && whenReady(v, canopy, alive).then(() => console.warn(`DEBUG-T trees ready ${Math.round(performance.now() - T0)}ms`))]);
      if (!alive() || v.isDestroyed()) { if (!v.isDestroyed()) { v.scene.primitives.remove(buildings); if (canopy) v.scene.primitives.remove(canopy); } return; }
      if (this.primitive) v.scene.primitives.remove(this.primitive);
      if (this.trees) v.scene.primitives.remove(this.trees);
      this.primitive = buildings; this.trees = canopy;
      v.scene.requestRender();
    } finally {
      if (alive()) this.onLoading?.(false);
    }
  }

  setShow(v: boolean) {
    this.show = v;
    if (this.primitive) this.primitive.show = v;
    if (this.trees) this.trees.show = v;
    this.viewer.scene.requestRender();
  }
}

/* ───────────── moving traffic: illustrative vehicles driving real OSM roads (India drives on the left) ───────────── */
type Path = { pts: Cesium.Cartesian3[]; cum: number[]; len: number; fwd: Cesium.Matrix3[]; back: Cesium.Matrix3[]; left: Cesium.Cartesian3[] };
type Car = { prim: Cesium.Primitive; path: Path; speed: number; phase: number; lane: number; m: Cesium.Matrix4 };
const ROAD_WEIGHT: Record<string, number> = { motorway: 3, trunk: 3, primary: 3, secondary: 2, tertiary: 1.4, minor: 0.8 };
const CAR_COLORS = ['#f4f4f2', '#f4f4f2', '#c8ccd0', '#8d939a', '#2b2f35', '#b32b2b', '#2f5ea8', '#f2c230'];

function vehicle(kind: 'car' | 'bus', color: string, seed: number, k = 1) {
  const [L, W, H] = (kind === 'bus' ? [10.5, 2.5, 2.9] : [4.3, 1.8, 0.85]).map((d) => d * k);
  const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: Cesium.Color) => new Cesium.GeometryInstance({
    geometry: new Cesium.BoxGeometry({ minimum: new Cesium.Cartesian3(x0, y0, z0), maximum: new Cesium.Cartesian3(x1, y1, z1), vertexFormat: Cesium.PerInstanceColorAppearance.VERTEX_FORMAT }),
    attributes: { color: Cesium.ColorGeometryInstanceAttribute.fromColor(c) },
  });
  const body = Cesium.Color.fromCssColorString(color), glass = Cesium.Color.fromCssColorString(seed > 0.5 ? '#1d2a36' : '#26333f');
  const parts = kind === 'bus'
    ? [box(-L / 2, -W / 2, 0.3, L / 2, W / 2, H, body), box(-L / 2 + 0.3 * k, -W / 2 - 0.02, 1.6 * k, L / 2 - 0.3 * k, W / 2 + 0.02, 2.4 * k, glass)]
    : [box(-L / 2, -W / 2, 0.2, L / 2, W / 2, H, body), box(-L * 0.28, -W / 2 + 0.12 * k, H, L * 0.2, W / 2 - 0.12 * k, H + 0.6 * k, glass)];
  return new Cesium.Primitive({ geometryInstances: parts, appearance: new Cesium.PerInstanceColorAppearance({ closed: true }), asynchronous: false, allowPicking: false, modelMatrix: Cesium.Matrix4.clone(Cesium.Matrix4.IDENTITY) });
}

export class Traffic {
  private cars: Car[] = [];
  private group?: Cesium.PrimitiveCollection;
  private off?: () => void;
  private key = '';
  private run = 0;
  private restoreRequestMode = true;
  constructor(private viewer: Cesium.Viewer) {}
  get running() { return this.cars.length > 0; }

  /** Spawns `count` vehicles on the real road network within `radiusKm` of a point (`scale` > 1 exaggerates them for small views). */
  async start(at: LngLat, count: number, radiusKm: number, scale = 1) {
    const t = tileOf(at, 15), key = `${t.x}/${t.y}/${count}`;
    if (key === this.key) return;
    this.key = key;
    const run = ++this.run, v = this.viewer;
    const roads = (await featuresAround(at, 14, 'transportation', 1)).filter((f) => ROAD_WEIGHT[String(f.props.class)]);
    const runs: { pts: LngLat[]; w: number }[] = [];
    for (const r of roads) {
      const lines = r.geometry.type === 'LineString' ? [r.geometry.coordinates] : r.geometry.type === 'MultiLineString' ? r.geometry.coordinates : [];
      for (const line of lines) {
        let cur: LngLat[] = [];
        for (const p of [...line, [Infinity, Infinity] as LngLat]) {
          if (Number.isFinite(p[0]) && haversine(p, at) < radiusKm) { cur.push(p); continue; }
          if (cur.length > 1) runs.push({ pts: cur, w: ROAD_WEIGHT[String(r.props.class)] });
          cur = [];
        }
      }
    }
    const grounds = await Cesium.sampleTerrain(v.terrainProvider, 12, runs.flatMap((r) => r.pts.map((p) => Cesium.Cartographic.fromDegrees(...p))));
    if (run !== this.run || v.isDestroyed()) return;
    let gi = 0;
    const paths: (Path & { w: number })[] = [];
    for (const r of runs) {
      const pts = r.pts.map((p) => Cesium.Cartesian3.fromDegrees(p[0], p[1], (grounds[gi++]?.height ?? 0) + 0.05));
      const cum = [0], fwd: Cesium.Matrix3[] = [], back: Cesium.Matrix3[] = [], left: Cesium.Cartesian3[] = [];
      for (let i = 1; i < pts.length; i++) {
        cum.push(cum[i - 1] + Cesium.Cartesian3.distance(pts[i - 1], pts[i]));
        const d = Cesium.Cartesian3.normalize(Cesium.Cartesian3.subtract(pts[i], pts[i - 1], new Cesium.Cartesian3()), new Cesium.Cartesian3());
        const up = Cesium.Ellipsoid.WGS84.geodeticSurfaceNormal(pts[i - 1], new Cesium.Cartesian3());
        fwd.push(Cesium.Transforms.rotationMatrixFromPositionVelocity(pts[i - 1], d));
        back.push(Cesium.Transforms.rotationMatrixFromPositionVelocity(pts[i - 1], Cesium.Cartesian3.negate(d, new Cesium.Cartesian3())));
        left.push(Cesium.Cartesian3.normalize(Cesium.Cartesian3.cross(up, d, new Cesium.Cartesian3()), new Cesium.Cartesian3()));
      }
      const len = cum[cum.length - 1];
      if (len > 60) paths.push({ pts, cum, len, fwd, back, left, w: r.w * len });
    }
    this.stop();
    if (!paths.length) return;
    this.key = key;
    const total = paths.reduce((s, p) => s + p.w, 0);
    this.group = v.scene.primitives.add(new Cesium.PrimitiveCollection()) as Cesium.PrimitiveCollection;
    for (let i = 0; i < count; i++) {
      const j = hash01(`car${key}${i}`);
      let pick = j * total, path = paths[0];
      for (const p of paths) { pick -= p.w; if (pick <= 0) { path = p; break; } }
      const bus = path.w / path.len >= 2 && hash01(`bus${i}`) < 0.12;
      const prim = vehicle(bus ? 'bus' : 'car', CAR_COLORS[Math.floor(hash01(`c${i}`) * CAR_COLORS.length)], j, scale);
      this.group.add(prim);
      this.cars.push({ prim, path, speed: bus ? 6 + j * 3 : 8 + hash01(`s${i}`) * 7, phase: hash01(`p${i}`) * path.len * 2, lane: (bus ? 2.2 : 1.7) * scale, m: prim.modelMatrix });
    }
    const t0 = performance.now(), pos = new Cesium.Cartesian3(), off = new Cesium.Cartesian3();
    this.off = v.scene.preRender.addEventListener(() => {
      const secs = (performance.now() - t0) / 1000;
      for (const c of this.cars) {
        const { path } = c, L = path.len;
        let s = (c.phase + c.speed * secs) % (2 * L);
        const back = s > L; // ping-pong: drive back on the other side of the road
        if (back) s = 2 * L - s;
        let i = 1;
        while (i < path.cum.length - 1 && path.cum[i] < s) i++;
        const a = path.cum[i - 1], f = (s - a) / Math.max(path.cum[i] - a, 1e-6);
        Cesium.Cartesian3.lerp(path.pts[i - 1], path.pts[i], f, pos);
        Cesium.Cartesian3.multiplyByScalar(path.left[i - 1], back ? -c.lane : c.lane, off); // keep left of travel
        Cesium.Cartesian3.add(pos, off, pos);
        Cesium.Matrix4.fromRotationTranslation(back ? path.back[i - 1] : path.fwd[i - 1], pos, c.m);
        c.prim.modelMatrix = c.m;
      }
    });
    this.restoreRequestMode = v.scene.requestRenderMode;
    v.scene.requestRenderMode = false; // moving vehicles need continuous frames
  }

  stop() {
    const v = this.viewer;
    this.off?.(); this.off = undefined;
    if (this.group && !v.isDestroyed()) v.scene.primitives.remove(this.group);
    this.group = undefined;
    if (this.cars.length && !v.isDestroyed()) v.scene.requestRenderMode = this.restoreRequestMode;
    this.cars = []; this.key = '';
  }
}

/* ───────────── selection: cyan shell + thin glowing magenta wireframe (+ tint on the real mesh) ───────────── */
const SEL_CYAN = Cesium.Color.fromCssColorString('#3fe6ff');
const SEL_MAGENTA = Cesium.Color.fromCssColorString('#e14bff');

/** Drops near-collinear vertices so the wireframe reads like the reference box, not every OSM node. */
function simplify(ring: LngLat[], meters = 1.2) {
  const c = centroid(ring), kx = 111320 * Math.cos((c[1] * Math.PI) / 180), ky = 110574;
  const pts = ring.slice(0, -1);
  const keep = pts.filter((p, i) => {
    const a = pts[(i - 1 + pts.length) % pts.length], b = pts[(i + 1) % pts.length];
    const ax = (a[0] - p[0]) * kx, ay = (a[1] - p[1]) * ky, bx = (b[0] - p[0]) * kx, by = (b[1] - p[1]) * ky;
    const dist = Math.abs(ax * by - ay * bx) / (Math.hypot(ax - bx, ay - by) || 1);
    return dist > meters;
  });
  return keep.length >= 3 ? keep : pts;
}

function grow(ring: LngLat[], meters: number): LngLat[] {
  const c = centroid([...ring, ring[0]]), kx = 111320 * Math.cos((c[1] * Math.PI) / 180), ky = 110574;
  return ring.map(([x, y]) => {
    const dx = (x - c[0]) * kx, dy = (y - c[1]) * ky, d = Math.hypot(dx, dy) || 1, k = (d + meters) / d;
    return [c[0] + (dx * k) / kx, c[1] + (dy * k) / ky];
  });
}

export function showSelection(g: Globe, ring: LngLat[], base: number, top: number) {
  const { viewer } = g;
  const pts = grow(simplify(ring), 1.0), H = top + 2;
  const flat = (h: number) => Cesium.Cartesian3.fromDegreesArrayHeights(pts.flatMap(([x, y]) => [x, y, h]));
  const glow = new Cesium.PolylineGlowMaterialProperty({ color: SEL_MAGENTA, glowPower: 0.22, taperPower: 1 });
  const entities = [
    viewer.entities.add({ polygon: { hierarchy: new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray(pts.flat())), height: base, extrudedHeight: H, material: SEL_CYAN.withAlpha(0.2), outline: false, shadows: Cesium.ShadowMode.DISABLED } }),
    viewer.entities.add({ polyline: { positions: [...flat(H), flat(H)[0]], width: 5, material: glow, arcType: Cesium.ArcType.NONE } }),
    viewer.entities.add({ polyline: { positions: [...flat(base), flat(base)[0]], width: 4, material: glow, arcType: Cesium.ArcType.NONE } }),
    ...pts.slice(0, 32).map(([x, y]) => viewer.entities.add({
      polyline: { positions: Cesium.Cartesian3.fromDegreesArrayHeights([x, y, base, x, y, H]), width: 5, material: glow, arcType: Cesium.ArcType.NONE },
    })),
  ];
  // on the photorealistic mesh, also tint the building's own surfaces
  const tint = g.tileset ? viewer.scene.primitives.add(new Cesium.ClassificationPrimitive({
    geometryInstances: new Cesium.GeometryInstance({
      geometry: new Cesium.PolygonGeometry({ polygonHierarchy: new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray(grow(ring.slice(0, -1), 0.6).flat())), height: base - 3, extrudedHeight: H }),
      attributes: { color: Cesium.ColorGeometryInstanceAttribute.fromColor(SEL_CYAN.withAlpha(0.33)) },
    }),
    classificationType: Cesium.ClassificationType.CESIUM_3D_TILE,
  })) as Cesium.ClassificationPrimitive : undefined;
  viewer.scene.requestRender();
  return () => {
    if (viewer.isDestroyed()) return;
    entities.forEach((e) => viewer.entities.remove(e));
    if (tint) viewer.scene.primitives.remove(tint);
    viewer.scene.requestRender();
  };
}

/** Ground and roof heights of a footprint: from the photogrammetry mesh when present, else terrain + OSM height. */
export async function footprintHeights(g: Globe, f: Footprint): Promise<{ base: number; top: number; source: 'photogrammetry' | 'osm' }> {
  const placed = g.buildings.byId.get(f.id);
  if (!g.tileset?.show) {
    const ground = placed?.ground ?? (await Cesium.sampleTerrain(g.terrain, 12, [Cesium.Cartographic.fromDegrees(...centroid(f.ring))]))[0].height;
    return { base: ground + f.base, top: ground + f.height, source: 'osm' };
  }
  const c = centroid(f.ring);
  const outside = grow(f.ring.slice(0, -1), 7).map(([x, y]) => Cesium.Cartographic.fromDegrees(x, y));
  const inside = [c, ...grow(f.ring.slice(0, -1), -2)].map(([x, y]) => Cesium.Cartographic.fromDegrees(x, y));
  const [o, i] = await Promise.all([g.viewer.scene.sampleHeightMostDetailed(outside), g.viewer.scene.sampleHeightMostDetailed(inside)]);
  const heights = (a: (Cesium.Cartographic | undefined)[]) => a.map((p) => p?.height).filter((h): h is number => Number.isFinite(h));
  const base = Math.min(...heights(o));
  const top = Math.max(...heights(i));
  return Number.isFinite(base) && Number.isFinite(top) && top > base
    ? { base, top, source: 'photogrammetry' }
    : { base: Number.isFinite(base) ? base : 0, top: (Number.isFinite(base) ? base : 0) + f.height, source: 'osm' };
}

/* ───────────── camera ───────────── */
const rad = Cesium.Math.toRadians;
export function flyToBounds(v: Cesium.Viewer, [w, s, e, n]: [number, number, number, number], { pitch = -55, heading = 0, duration = 2.6, fill = 1 } = {}) {
  const corners = [[w, s], [e, n], [w, n], [e, s]].map(([x, y]) => Cesium.Cartesian3.fromDegrees(x, y));
  const sphere = Cesium.BoundingSphere.fromPoints(corners);
  v.camera.flyToBoundingSphere(sphere, { offset: new Cesium.HeadingPitchRange(rad(heading), rad(pitch), sphere.radius * 2.3 * fill), duration });
}
export function flyToPoint(v: Cesium.Viewer, [lon, lat]: LngLat, range: number, { pitch = -35, heading = -18, duration = 3, height = 0, complete }: { pitch?: number; heading?: number; duration?: number; height?: number; complete?: () => void } = {}) {
  v.camera.flyToBoundingSphere(new Cesium.BoundingSphere(Cesium.Cartesian3.fromDegrees(lon, lat, height), 1), {
    offset: new Cesium.HeadingPitchRange(rad(heading), rad(pitch), range), duration, complete,
  });
}

/** Lon/lat under a screen position: on the 3D mesh/buildings when hit, else on the globe. */
export function pickLonLat(g: Globe, pos: Cesium.Cartesian2): LngLat | null {
  const s = g.viewer.scene;
  let p: Cesium.Cartesian3 | undefined;
  if (s.pickPositionSupported) {
    const picked = s.pick(pos);
    if (picked) p = s.pickPosition(pos);
  }
  if (!p && s.globe.show) {
    const ray = g.viewer.camera.getPickRay(pos);
    p = ray ? s.globe.pick(ray, s) : undefined;
  }
  if (!p && s.pickPositionSupported) p = s.pickPosition(pos);
  if (!p) return null;
  const c = Cesium.Cartographic.fromCartesian(p);
  return [Cesium.Math.toDegrees(c.longitude), Cesium.Math.toDegrees(c.latitude)];
}

export function cameraLonLat(v: Cesium.Viewer): { at: LngLat; height: number } {
  const ray = new Cesium.Ray(v.camera.positionWC, v.camera.directionWC);
  const hit = v.scene.globe.pick(ray, v.scene) ?? v.scene.camera.pickEllipsoid(new Cesium.Cartesian2(v.canvas.clientWidth / 2, v.canvas.clientHeight / 2));
  const c = Cesium.Cartographic.fromCartesian(hit ?? v.camera.positionWC);
  return { at: [Cesium.Math.toDegrees(c.longitude), Cesium.Math.toDegrees(c.latitude)], height: v.camera.positionCartographic.height };
}
