import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { getStates, TILES, type StateProps } from '../services';
import { CITY_READINGS, SURFACE_ANCHORS } from '../data/sample';
import { rampRGB, aqiBand } from '../lib/aqi';
import type { FC, LngLat } from '../lib/geo';

/* Web-Mercator in degree units so the map and the terrain tiles line up exactly. */
const mercY = (lat: number) => (Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * 180) / Math.PI;
const BBOX = { w: 68.0, e: 97.5, s: 6.5, n: 37.2 };
const MX0 = BBOX.w, MX1 = BBOX.e, MY0 = mercY(BBOX.s), MY1 = mercY(BBOX.n);
const CX = (MX0 + MX1) / 2, CY = (MY0 + MY1) / 2, SCALE = 10 / (MX1 - MX0);
const toXY = ([lon, lat]: LngLat) => new THREE.Vector2((lon - CX) * SCALE, (mercY(lat) - CY) * SCALE);
const DEPTH = 0.32;
const TILT = -0.52;

type StateMesh = THREE.Mesh<THREE.ExtrudeGeometry, THREE.MeshStandardMaterial[]> & { userData: { name: string; aqi: number; lift: number } };

/** Illustrative AQI field: inverse-distance blend of sample points + urban hotspots + organic noise. */
function heatCanvas(W: number, H: number) {
  const gw = 420, gh = Math.round((gw * H) / W);
  const pts = [
    ...CITY_READINGS.map((c) => ({ x: (c.at[0] - MX0) / (MX1 - MX0), y: (MY1 - mercY(c.at[1])) / (MY1 - MY0), v: c.aqi })),
    ...SURFACE_ANCHORS.map((a) => ({ x: (a.at[0] - MX0) / (MX1 - MX0), y: (MY1 - mercY(a.at[1])) / (MY1 - MY0), v: a.aqi })),
  ];
  const noise = (x: number, y: number) =>
    Math.sin(x * 23.1 + Math.sin(y * 17.3) * 2.1) * 0.5 + Math.sin(y * 31.7 + Math.sin(x * 13.9) * 1.7) * 0.35 + Math.sin((x + y) * 61.3) * 0.15
    + Math.sin(x * 57 + Math.cos(y * 43) * 2.4) * Math.sin(y * 49 + Math.sin(x * 37) * 2) * 0.35;
  const img = new ImageData(gw, gh);
  for (let j = 0; j < gh; j++) {
    for (let i = 0; i < gw; i++) {
      const x = i / gw, y = j / gh;
      let sw = 0, sv = 0, hot = 0;
      for (const p of pts) {
        const d2 = (x - p.x) ** 2 + ((y - p.y) * H / W) ** 2 + 1e-5;
        const w = 1 / (d2 * Math.sqrt(d2)); sw += w; sv += w * p.v;
        hot += Math.max(0, p.v - 90) * 0.28 * Math.exp(-d2 / 0.0006);
      }
      const v = sv / sw + hot + noise(x, y) * 20;
      const [r, g, b] = rampRGB(v);
      const k = (j * gw + i) * 4;
      img.data[k] = r; img.data[k + 1] = g; img.data[k + 2] = b; img.data[k + 3] = 255;
    }
  }
  const small = document.createElement('canvas'); small.width = gw; small.height = gh;
  small.getContext('2d')!.putImageData(img, 0, 0);
  return small;
}

/** Real relief: AWS terrain tiles (terrarium) → hillshade, cropped to the same Mercator bbox. */
async function hillshadeCanvas(W: number, H: number) {
  const z = 5, n = 2 ** z;
  const tx = (lon: number) => ((lon + 180) / 360) * n;
  const ty = (lat: number) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n;
  const x0 = Math.floor(tx(BBOX.w)), x1 = Math.floor(tx(BBOX.e)), y0 = Math.floor(ty(BBOX.n)), y1 = Math.floor(ty(BBOX.s));
  const mosaic = document.createElement('canvas');
  mosaic.width = (x1 - x0 + 1) * 256; mosaic.height = (y1 - y0 + 1) * 256;
  const mctx = mosaic.getContext('2d', { willReadFrequently: true })!;
  const jobs: Promise<void>[] = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    jobs.push(new Promise((res, rej) => {
      const im = new Image(); im.crossOrigin = 'anonymous';
      im.onload = () => { mctx.drawImage(im, (x - x0) * 256, (y - y0) * 256); res(); };
      im.onerror = rej;
      im.src = TILES.dem.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
    }));
  }
  await Promise.all(jobs);
  const { width: mw, height: mh } = mosaic;
  const src = mctx.getImageData(0, 0, mw, mh).data;
  const elev = new Float32Array(mw * mh);
  for (let i = 0; i < mw * mh; i++) elev[i] = src[i * 4] * 256 + src[i * 4 + 1] + src[i * 4 + 2] / 256 - 32768;
  const out = new ImageData(mw, mh);
  const cell = 4500, zf = 4, az = (315 * Math.PI) / 180, alt = (40 * Math.PI) / 180;
  for (let y = 1; y < mh - 1; y++) for (let x = 1; x < mw - 1; x++) {
    const e = (dx: number, dy: number) => Math.max(0, elev[(y + dy) * mw + x + dx]);
    const dzdx = ((e(1, -1) + 2 * e(1, 0) + e(1, 1)) - (e(-1, -1) + 2 * e(-1, 0) + e(-1, 1))) / (8 * cell) * zf;
    const dzdy = ((e(-1, 1) + 2 * e(0, 1) + e(1, 1)) - (e(-1, -1) + 2 * e(0, -1) + e(1, -1))) / (8 * cell) * zf;
    const slope = Math.atan(Math.hypot(dzdx, dzdy)), aspect = Math.atan2(dzdy, -dzdx);
    const shade = Math.cos(Math.PI / 2 - alt) * Math.cos(slope) + Math.sin(Math.PI / 2 - alt) * Math.sin(slope) * Math.cos(az - Math.PI / 2 - aspect);
    const g = Math.max(0, Math.min(255, 128 + (shade - 0.64) * 420));
    const k = (y * mw + x) * 4;
    out.data[k] = out.data[k + 1] = out.data[k + 2] = g; out.data[k + 3] = 255;
  }
  mctx.putImageData(out, 0, 0);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const sx = (tx(BBOX.w) - x0) * 256, sy = (ty(BBOX.n) - y0) * 256;
  c.getContext('2d')!.drawImage(mosaic, sx, sy, (tx(BBOX.e) - x0) * 256 - sx, (ty(BBOX.s) - y0) * 256 - sy, 0, 0, W, H);
  return c;
}

function eachRing(f: FC<StateProps>['features'][number], cb: (outer: LngLat[], holes: LngLat[][]) => void) {
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  for (const [outer, ...holes] of polys) cb(outer as LngLat[], holes as LngLat[][]);
}

function glowCanvas(states: FC<StateProps>) {
  const W = 1024, H = Math.round((W * (MY1 - MY0)) / (MX1 - MX0)), pad = 160;
  const c = document.createElement('canvas'); c.width = W + pad * 2; c.height = H + pad * 2;
  const ctx = c.getContext('2d')!;
  ctx.translate(pad, pad);
  ctx.shadowColor = 'rgba(190,255,120,1)'; ctx.shadowBlur = 70; ctx.fillStyle = 'rgba(190,255,140,.9)';
  for (const f of states.features) eachRing(f, (outer) => {
    ctx.beginPath();
    outer.forEach(([lon, lat], i) => {
      const x = ((lon - MX0) / (MX1 - MX0)) * W, y = ((MY1 - mercY(lat)) / (MY1 - MY0)) * H;
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    });
    ctx.fill();
  });
  return { canvas: c, padFrac: pad / W };
}

export function IndiaHero3D({ onSelectState, reducedMotion }: { onSelectState: (name: string) => void; reducedMotion: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const onSelect = useRef(onSelectState); onSelect.current = onSelectState;

  useEffect(() => {
    const el = host.current!;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }); }
    catch { setFailed(true); return; }
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    el.appendChild(renderer.domElement);
    renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';

    const scene = new THREE.Scene();
    const sky = document.createElement('canvas'); sky.width = 2; sky.height = 256;
    const sg = sky.getContext('2d')!.createLinearGradient(0, 0, 0, 256);
    sg.addColorStop(0, '#061630'); sg.addColorStop(0.45, '#04101f'); sg.addColorStop(0.8, '#071d30'); sg.addColorStop(1, '#0b2a40');
    const skyCtx = sky.getContext('2d')!; skyCtx.fillStyle = sg; skyCtx.fillRect(0, 0, 2, 256);
    const skyTex = new THREE.CanvasTexture(sky); skyTex.colorSpace = THREE.SRGBColorSpace;
    scene.background = skyTex;
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 1200);
    camera.position.set(0, 0, 24);

    /* ── Earth backdrop (NASA Blue Marble), self-lit so the map lights don't wash it out ── */
    const earthTex = new THREE.TextureLoader().load('/textures/earth-blue-marble.jpg');
    earthTex.colorSpace = THREE.SRGBColorSpace;
    const earth = new THREE.Mesh(new THREE.SphereGeometry(400, 192, 128), new THREE.ShaderMaterial({
      uniforms: { map: { value: earthTex }, sunDir: { value: new THREE.Vector3(-0.7, -0.6, 0.4).normalize() } },
      vertexShader: 'varying vec2 vUv; varying vec3 vN; void main(){ vUv = uv; vN = normalize(mat3(modelMatrix)*normal); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'uniform sampler2D map; uniform vec3 sunDir; varying vec2 vUv; varying vec3 vN; void main(){ vec3 c = texture2D(map, vUv).rgb; float d = dot(normalize(vN), sunDir); float day = smoothstep(-0.2, 0.7, d); gl_FragColor = vec4(c*(0.03 + 0.62*day)*vec3(0.9,0.97,1.08) + vec3(0.01,0.03,0.07), 1.); }',
    }));
    // a huge, distant globe so its limb reads as a gently curved horizon across the top band
    earth.position.set(-60, 427, -150);
    // SphereGeometry puts lon -90° at +z: turn ~55°E to the front, then tip ~31–51°N (Iran / Central Asia) onto the visible limb
    earth.rotation.set(2.0, -2.53, 0);
    scene.add(earth);
    const atmo = new THREE.Mesh(new THREE.SphereGeometry(404, 160, 96), new THREE.ShaderMaterial({
      side: THREE.BackSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      uniforms: { sunDir: { value: new THREE.Vector3(-0.7, -0.6, 0.4).normalize() } },
      vertexShader: 'varying vec3 vN; varying vec3 vP; varying vec3 vW; void main(){ vN = normalize(normalMatrix*normal); vW = normalize(mat3(modelMatrix)*normal); vec4 p = modelViewMatrix*vec4(position,1.); vP = p.xyz; gl_Position = projectionMatrix*p; }',
      fragmentShader: 'uniform vec3 sunDir; varying vec3 vN; varying vec3 vP; varying vec3 vW; void main(){ float f = pow(clamp(0.9 + dot(normalize(vP), vN), 0., 1.), 4.0); float lit = 0.05 + 1.3*smoothstep(0.1, 0.95, dot(vW, sunDir)); gl_FragColor = vec4(vec3(0.42,0.78,1.0)*f*1.25*lit, f); }',
    }));
    atmo.position.copy(earth.position);
    scene.add(atmo);

    /* stars */
    const starPos = new Float32Array(1400 * 3);
    for (let i = 0; i < 1400; i++) { starPos[i * 3] = (Math.random() - 0.5) * 300; starPos[i * 3 + 1] = (Math.random() - 0.5) * 200; starPos[i * 3 + 2] = -140 - Math.random() * 40; }
    const stars = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(starPos, 3)),
      new THREE.PointsMaterial({ size: 0.35, color: '#bfe6ff', transparent: true, opacity: 0.55, depthWrite: false }));
    scene.add(stars);

    /* ── India group ── */
    const india = new THREE.Group();
    const tilt = new THREE.Group();
    tilt.add(india);
    tilt.rotation.x = TILT;
    tilt.scale.setScalar(0.86);
    scene.add(tilt);
    scene.add(new THREE.AmbientLight('#d6ecff', 0.55));
    const key = new THREE.DirectionalLight('#ffffff', 1.15); key.position.set(-6, 10, 12); scene.add(key);
    const rim = new THREE.DirectionalLight('#7fdcff', 0.7); rim.position.set(8, -4, -6); scene.add(rim);

    const TW = 2048, TH = Math.round((TW * (MY1 - MY0)) / (MX1 - MX0));
    const texCanvas = document.createElement('canvas'); texCanvas.width = TW; texCanvas.height = TH;
    const tctx = texCanvas.getContext('2d')!;
    tctx.imageSmoothingQuality = 'high';
    tctx.drawImage(heatCanvas(TW, TH), 0, 0, TW, TH);
    const texture = new THREE.CanvasTexture(texCanvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = renderer.capabilities.getMaxAnisotropy();

    const meshes: StateMesh[] = [];
    let disposed = false;
    const W = (MX1 - MX0) * SCALE, Hh = (MY1 - MY0) * SCALE, minX = -W / 2, minY = -Hh / 2;

    getStates(true).then(async (states) => {
      if (disposed) return;
      const lineMat = new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.38 });
      for (const f of states.features) {
        const shapes: THREE.Shape[] = [];
        const borders: THREE.Vector3[] = [];
        eachRing(f, (outer, holes) => {
          const s = new THREE.Shape(outer.map(toXY));
          holes.forEach((h) => s.holes.push(new THREE.Path(h.map(toXY))));
          shapes.push(s);
          for (let i = 0; i < outer.length - 1; i++) {
            const a = toXY(outer[i]), b = toXY(outer[i + 1]);
            borders.push(new THREE.Vector3(a.x, a.y, DEPTH + 0.003), new THREE.Vector3(b.x, b.y, DEPTH + 0.003));
          }
        });
        const geo = new THREE.ExtrudeGeometry(shapes, { depth: DEPTH, bevelEnabled: false, curveSegments: 1 });
        const pos = geo.attributes.position, uv = geo.attributes.uv;
        for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) - minX) / W, (pos.getY(i) - minY) / Hh);
        uv.needsUpdate = true;
        geo.computeVertexNormals();
        const top = new THREE.MeshStandardMaterial({ map: texture, emissive: '#ffffff', emissiveMap: texture, emissiveIntensity: 0.2, roughness: 0.5, metalness: 0.05 });
        const side = new THREE.MeshStandardMaterial({ map: texture, emissive: '#ffffff', emissiveMap: texture, emissiveIntensity: 0.55, roughness: 0.35 });
        const mesh = new THREE.Mesh(geo, [top, side]) as unknown as StateMesh;
        const nm = f.properties.name;
        const vals = CITY_READINGS.filter((c) => c.state === nm);
        mesh.userData = { name: nm, aqi: vals.length ? Math.round(vals.reduce((s, c) => s + c.aqi, 0) / vals.length) : 0, lift: 0 };
        mesh.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(borders), lineMat));
        india.add(mesh);
        meshes.push(mesh);
      }

      // soft glow halo hugging the coastline
      const { canvas: gc, padFrac } = glowCanvas(states);
      const glowTex = new THREE.CanvasTexture(gc); glowTex.colorSpace = THREE.SRGBColorSpace;
      // pad is the same pixel count on every side, so it adds padFrac·W world units on each edge
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(W * (1 + 2 * padFrac), Hh + 2 * padFrac * W),
        new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false }));
      glow.position.z = -0.05;
      india.add(glow);

      // overlay state borders + real hillshade relief into the texture
      const drawBorders = () => {
        tctx.save();
        tctx.strokeStyle = 'rgba(255,255,255,0.28)'; tctx.lineWidth = 1.6; tctx.lineJoin = 'round';
        for (const f of states.features) eachRing(f, (outer) => {
          tctx.beginPath();
          outer.forEach(([lon, lat], i) => { const x = ((lon - MX0) / (MX1 - MX0)) * TW, y = ((MY1 - mercY(lat)) / (MY1 - MY0)) * TH; if (i) tctx.lineTo(x, y); else tctx.moveTo(x, y); });
          tctx.stroke();
        });
        tctx.restore();
      };
      drawBorders(); texture.needsUpdate = true;
      try {
        const hs = await hillshadeCanvas(TW, TH);
        if (disposed) return;
        tctx.globalCompositeOperation = 'overlay'; tctx.globalAlpha = 0.85;
        tctx.drawImage(hs, 0, 0);
        tctx.globalCompositeOperation = 'source-over'; tctx.globalAlpha = 1;
        drawBorders();
        texture.needsUpdate = true;
      } catch { /* terrain tiles unreachable: keep the flat colour field */ }
    });

    /* ── holographic pedestal ring under the peninsula ── */
    const ringGroup = new THREE.Group();
    ringGroup.rotation.x = -Math.PI / 2 + 0.16;
    const ringMat = (o: number, c = '#7fe7ff') => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    ringGroup.add(new THREE.Mesh(new THREE.RingGeometry(2.74, 2.8, 160), ringMat(0.9)));
    ringGroup.add(new THREE.Mesh(new THREE.RingGeometry(2.9, 2.92, 160), ringMat(0.35)));
    const discCanvas = document.createElement('canvas'); discCanvas.width = discCanvas.height = 256;
    const dctx = discCanvas.getContext('2d')!;
    const grad = dctx.createRadialGradient(128, 128, 20, 128, 128, 128);
    grad.addColorStop(0, 'rgba(90,200,255,0.0)'); grad.addColorStop(0.75, 'rgba(90,200,255,0.10)'); grad.addColorStop(0.98, 'rgba(140,230,255,0.45)'); grad.addColorStop(1, 'rgba(140,230,255,0)');
    dctx.fillStyle = grad; dctx.fillRect(0, 0, 256, 256);
    ringGroup.add(new THREE.Mesh(new THREE.CircleGeometry(2.8, 96), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(discCanvas), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })));
    const ticks = new THREE.Group();
    for (let i = 0; i < 120; i++) {
      const t = new THREE.Mesh(new THREE.PlaneGeometry(0.018, i % 10 === 0 ? 0.14 : 0.07), ringMat(i % 10 === 0 ? 0.9 : 0.5));
      const a = (i / 120) * Math.PI * 2; t.position.set(Math.cos(a) * 2.6, Math.sin(a) * 2.6, 0); t.rotation.z = a + Math.PI / 2;
      ticks.add(t);
    }
    ringGroup.add(ticks);
    scene.add(ringGroup);

    /* island sparkles (Lakshadweep / Andaman glints) */
    const sparkPos: number[] = [];
    for (const [lon, lat] of [[72.6, 10.6], [72.7, 11.2], [73.0, 8.3], [92.7, 11.6], [92.9, 12.5], [93.0, 13.3], [92.5, 10.6], [93.8, 7.0]] as LngLat[]) {
      const p = toXY([lon, lat]); sparkPos.push(p.x, p.y, DEPTH + 0.05);
    }
    india.add(new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(sparkPos, 3)),
      new THREE.PointsMaterial({ size: 0.09, color: '#f4ff7a', transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false })));

    /* ── post-processing ── */
    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.45, 0.6, 0.78);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());

    /* ── layout: keep India centred between the hero columns at any aspect ── */
    const resize = () => {
      const w = el.clientWidth, h = el.clientHeight;
      renderer.setSize(w, h, false); composer.setSize(w, h); bloom.resolution.set(w, h);
      camera.aspect = w / h;
      const narrow = w < 1024;
      camera.position.set(0, narrow ? -0.6 : -0.2, narrow ? 31 / Math.min(1, camera.aspect * 1.25) : 23.5);
      camera.updateProjectionMatrix();
      // narrow screens show a taller slice of sky, so lift the horizon to just a glow at the top
      earth.position.y = atmo.position.y = narrow ? 447 : 427;
      ringGroup.position.set(narrow ? -0.3 : 0.05, narrow ? -2.9 : -3.2, 0.6);
      tilt.position.set(narrow ? 0 : 0.9, narrow ? 0.6 : 0.42, 0);
    };
    resize();
    const ro = new ResizeObserver(resize); ro.observe(el);

    /* ── interaction: hover lifts a state, click flies to it on the map ── */
    const ray = new THREE.Raycaster();
    const mouse = new THREE.Vector2(9, 9);
    let hovered: StateMesh | null = null;
    const parallax = { x: 0, y: 0 };
    const onMove = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      parallax.x = mouse.x; parallax.y = mouse.y;
      if (tip.current) { tip.current.style.transform = `translate(${e.clientX - r.left + 16}px, ${e.clientY - r.top + 16}px)`; }
    };
    const onLeave = () => mouse.set(9, 9);
    const onClick = () => { if (hovered) onSelect.current(hovered.userData.name); };
    el.addEventListener('pointermove', onMove); el.addEventListener('pointerleave', onLeave); el.addEventListener('click', onClick);

    let raf = 0;
    const t0 = performance.now();
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const t = (performance.now() - t0) / 1000;
      ray.setFromCamera(mouse, camera);
      const hit = ray.intersectObjects(meshes, false)[0]?.object as StateMesh | undefined;
      if (hit !== hovered) {
        hovered = hit ?? null;
        el.style.cursor = hovered ? 'pointer' : '';
        if (tip.current) {
          tip.current.style.opacity = hovered ? '1' : '0';
          if (hovered) {
            const { name, aqi } = hovered.userData;
            tip.current.innerHTML = `<div style="font-weight:600">${name}</div><div style="opacity:.7;font-size:11px">Sample AQI ${aqi || '—'}${aqi ? ' · ' + aqiBand(aqi).label : ''} · click to explore</div>`;
          }
        }
      }
      for (const m of meshes) {
        const target = m === hovered ? 0.22 : 0;
        m.userData.lift += (target - m.userData.lift) * 0.15;
        m.position.z = m.userData.lift;
        m.material[0].emissiveIntensity = 0.2 + m.userData.lift * 1.8;
      }
      if (!reducedMotion) {
        tilt.rotation.y += (parallax.x * 0.06 - tilt.rotation.y) * 0.04;
        tilt.rotation.x += (TILT - parallax.y * 0.04 - tilt.rotation.x) * 0.04;
        india.position.y = Math.sin(t * 0.6) * 0.05;
        ticks.rotation.z = t * 0.05;
        earth.rotation.y = -2.53 + t * 0.0004;
      }
      composer.render();
    };
    loop();

    return () => {
      disposed = true;
      cancelAnimationFrame(raf); ro.disconnect();
      el.removeEventListener('pointermove', onMove); el.removeEventListener('pointerleave', onLeave); el.removeEventListener('click', onClick);
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        (Array.isArray(m.material) ? m.material : m.material ? [m.material] : []).forEach((mt) => { (mt as THREE.MeshBasicMaterial).map?.dispose(); mt.dispose(); });
      });
      composer.dispose(); renderer.dispose(); renderer.domElement.remove();
    };
  }, [reducedMotion]);

  return (
    <div ref={host} className="absolute inset-0" role="img" aria-label="3D map of India coloured by illustrative air-quality values. Hover a state for details; click to open it on the map.">
      {failed && <div className="absolute inset-0 grid place-items-center text-white/50">3D view needs WebGL — open the Map page for the 2D view.</div>}
      <div ref={tip} className="glass glass-strong pointer-events-none absolute left-0 top-0 z-10 rounded-xl! px-3 py-2 text-sm opacity-0 transition-opacity" />
    </div>
  );
}
