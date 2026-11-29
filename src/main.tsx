import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import './index.css';

// Cesium fetches workers and assets from here (copied into public/cesium by vite.config.ts).
(window as Window & { CESIUM_BASE_URL?: string }).CESIUM_BASE_URL = '/cesium';
import App from './App';

// Only Chromium renders SVG filters inside backdrop-filter; others keep the plain frosted glass.
const brands = (navigator as Navigator & { userAgentData?: { brands: { brand: string }[] } }).userAgentData?.brands ?? [];
if (brands.some((b) => b.brand === 'Chromium')) document.documentElement.classList.add('refract');

// Pointer-tracked specular highlight + soft ripple on every glass surface.
document.addEventListener('pointermove', (e) => {
  const g = (e.target as Element).closest?.('.glass, .droplet') as HTMLElement | null;
  if (!g) return;
  const r = g.getBoundingClientRect();
  g.style.setProperty('--mx', `${((e.clientX - r.left) / r.width) * 100}%`);
  g.style.setProperty('--my', `${((e.clientY - r.top) / r.height) * 100}%`);
}, { passive: true });
document.addEventListener('pointerdown', (e) => {
  const g = (e.target as Element).closest?.('.glass-hover, .droplet') as HTMLElement | null;
  if (!g || document.documentElement.classList.contains('reduce-motion')) return;
  const r = g.getBoundingClientRect(), d = Math.max(r.width, r.height) * 2;
  const s = document.createElement('span');
  s.className = 'ripple';
  s.style.cssText = `left:${e.clientX - r.left}px;top:${e.clientY - r.top}px;width:${d}px;height:${d}px`;
  g.appendChild(s);
  setTimeout(() => s.remove(), 700);
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
