import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/** Runs the Vercel Functions in api/ under `vite dev` and `vite preview`, so the real server path works locally. */
function apiRoutes(): Plugin {
  const handle = (load: (file: string) => Promise<Record<string, unknown>>) => async (req: IncomingMessage, res: ServerResponse, next: (e?: unknown) => void) => {
    const name = req.url?.match(/^\/api\/([a-z-]+)\/?(?:\?|$)/)?.[1];
    if (!name || !existsSync(`api/${name}.js`)) return next();
    try {
      const fn = (await load(`api/${name}.js`))[req.method ?? 'GET'];
      if (typeof fn !== 'function') { res.statusCode = 405; return res.end(); }
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const r: Response = await fn(new Request(`http://localhost${req.url}`, { method: req.method, headers: { 'content-type': String(req.headers['content-type'] ?? '') }, body: chunks.length ? Buffer.concat(chunks) : undefined }));
      res.statusCode = r.status;
      r.headers.forEach((v, k) => res.setHeader(k, v));
      res.end(Buffer.from(await r.arrayBuffer()));
    } catch (e) { next(e); }
  };
  return {
    name: 'api-routes',
    configureServer: (server) => { server.middlewares.use(handle((f) => server.ssrLoadModule(`/${f}`))); },
    configurePreviewServer: (server) => { server.middlewares.use(handle((f) => import(pathToFileURL(resolve(f)).href))); },
  };
}

// Cesium loads its workers, textures and widget assets at runtime from CESIUM_BASE_URL (/cesium).
const cesiumVersion = JSON.parse(readFileSync('node_modules/cesium/package.json', 'utf8')).version;
if (!existsSync('public/cesium/VERSION') || readFileSync('public/cesium/VERSION', 'utf8') !== cesiumVersion) {
  for (const dir of ['Workers', 'ThirdParty', 'Assets', 'Widgets']) cpSync(`node_modules/cesium/Build/Cesium/${dir}`, `public/cesium/${dir}`, { recursive: true });
  writeFileSync('public/cesium/VERSION', cesiumVersion);
}

export default defineConfig(({ mode }) => {
  // Server-only secrets (e.g. ANTHROPIC_API_KEY) from .env.local reach api/ handlers; only VITE_* ever reach the browser.
  for (const [k, v] of Object.entries(loadEnv(mode, process.cwd(), ''))) process.env[k] ??= v;
  return { plugins: [react(), tailwindcss(), apiRoutes()] };
});
