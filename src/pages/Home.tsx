import { Link, useNavigate } from 'react-router';
import { ArrowRight, ChevronRight, ClipboardList, Leaf, MapPin, RadioTower, Waves } from 'lucide-react';
import { IndiaHero3D } from '../components/IndiaHero3D';
import { CityPreview } from '../components/CityPreview';
import { LiquidWaves } from '../components/Ambient';
import { Glass } from '../components/Glass';
import { useApp } from '../state/app';
import { cityReading, NATIONAL } from '../data/sample';
import { aqiBand } from '../lib/aqi';

const fs = (min: number, vw: number, max: number) => `clamp(${min}px, ${vw}vw, ${max}px)`;

function InfoCard({ icon, label, value, onClick, tint, extra }: {
  icon: React.ReactNode; label: string; value: React.ReactNode; onClick: () => void; tint?: string; extra?: React.ReactNode;
}) {
  return (
    <Glass hover role="link" tabIndex={0} onClick={onClick} onKeyDown={(e) => e.key === 'Enter' && onClick()}
      className="flex h-full items-center gap-4 rounded-[26px]! px-[6%] py-4 lg:py-0" style={tint ? { background: tint } : undefined}>
      <span className="shrink-0 text-white/90">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-white/80" style={{ fontSize: fs(13, 1.12, 20) }}>{label}</span>
        <span className="mt-0.5 flex items-center gap-2 truncate font-medium text-white" style={{ fontSize: fs(16, 1.38, 25) }}>{value}{extra}</span>
      </span>
      <ChevronRight className="shrink-0 text-white/85" size={26} strokeWidth={1.6} />
    </Glass>
  );
}

export default function Home() {
  const nav = useNavigate();
  const { settings } = useApp();
  const high = cityReading(NATIONAL.highest)!, clean = cityReading(NATIONAL.cleanest)!;
  const band = aqiBand(NATIONAL.aqi);

  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden lg:block lg:h-dvh lg:min-h-[640px]">
      <p className="sr-only">Real-time air-quality monitoring, intelligent analysis, forecasts and environmental insights across India. Values on this prototype are illustrative samples.</p>

      {/* centre: 3D India (full-bleed behind everything on desktop) */}
      <div className="relative order-2 h-[62vh] min-h-[380px] lg:absolute lg:inset-0 lg:z-0 lg:h-auto">
        <IndiaHero3D reducedMotion={settings.reducedMotion} onSelectState={(s) => nav(`/map?state=${encodeURIComponent(s)}`)} />
        <span className="chip absolute bottom-3 left-1/2 max-w-[80%] -translate-x-1/2 whitespace-normal! text-center lg:bottom-[5.5%] lg:left-[50%]">Illustrative AQI surface · real boundaries &amp; terrain</span>
      </div>

      <LiquidWaves className="z-[1] hidden h-[34vh] lg:block" />

      {/* left: title + CTA */}
      <section className="relative z-10 order-1 px-6 pt-28 lg:absolute lg:left-[5.3%] lg:top-[25.5%] lg:p-0">
        <h1 className="font-semibold leading-[1.04] tracking-[-0.01em] text-white" style={{ fontSize: fs(40, 4.15, 92), textShadow: '0 2px 30px rgba(0,0,0,.45)' }}>
          Urban <span className="text-gradient-air">Air</span><br />Quality <span className="text-[#dfe9f3]">Assistant</span>
        </h1>
        <div className="mt-[clamp(28px,5vh,56px)] flex flex-wrap items-center gap-3 lg:gap-[1.2vw]">
          <button onClick={() => nav('/map')} className="droplet flex items-center justify-center gap-[1.2vw] font-medium text-white"
            style={{ width: fs(250, 22.9, 500), height: fs(68, 6, 124), fontSize: fs(20, 1.72, 34), textShadow: '0 1px 8px rgba(10,40,80,.5)' }}>
            Explore Map <ArrowRight strokeWidth={1.8} style={{ width: '1.2em', height: '1.2em' }} />
          </button>
          <Link to="/plan" className="glass glass-hover flex items-center gap-2 rounded-full! px-5 py-3 font-medium text-white" style={{ fontSize: fs(15, 1.05, 19) }}>
            <ClipboardList size={18} strokeWidth={1.8} /> Plan my family's day
          </Link>
        </div>
      </section>

      {/* right: headline cards */}
      <aside aria-label="National overview (illustrative sample)" className="relative z-10 order-3 grid gap-3 px-5 pb-6 sm:grid-cols-2 lg:absolute lg:left-[74%] lg:top-[17%] lg:flex lg:h-[61%] lg:w-[24.2%] lg:flex-col lg:gap-[1.9vh] lg:p-0">
        <Glass hover role="link" tabIndex={0} onClick={() => nav('/analytics')} onKeyDown={(e) => e.key === 'Enter' && nav('/analytics')}
          className="glass-warm relative flex min-h-[200px] flex-col justify-between overflow-hidden rounded-[30px]! p-[6%] sm:col-span-2 lg:min-h-0 lg:flex-[2.3]">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-3 text-white/90" style={{ fontSize: fs(14, 1.12, 20) }}><Waves size={26} strokeWidth={1.5} /> India AQI</span>
            <span className="chip text-[10px]!">Sample</span>
          </div>
          <div className="relative z-10">
            <div className="text-gradient-aqi font-medium leading-none tracking-tight" style={{ fontSize: fs(56, 4.3, 92) }}>{NATIONAL.aqi}</div>
            <span className="mt-3 inline-block rounded-full px-[1.1em] py-[0.35em] font-medium text-white" style={{ fontSize: fs(14, 1.25, 22), background: 'linear-gradient(180deg,#c9303f,#a51c2c)', boxShadow: `inset 0 1px 0 rgba(255,255,255,.35), 0 0 22px -4px ${band.color}` }}>{band.label}</span>
          </div>
          <svg className="pointer-events-none absolute -right-2 bottom-[8%] h-[46%] w-[72%]" viewBox="0 0 300 100" preserveAspectRatio="none" aria-hidden>
            <defs>
              <linearGradient id="aqi-wave" x1="0" x2="1"><stop offset="0" stopColor="#ff8fa0" stopOpacity="0" /><stop offset=".35" stopColor="#ff8a9a" /><stop offset="1" stopColor="#ffd0d6" /></linearGradient>
              <filter id="aqi-glow"><feGaussianBlur stdDeviation="3" /></filter>
            </defs>
            <path d="M0,80 C40,82 70,60 110,66 C150,72 170,84 200,62 C230,40 260,30 300,36" fill="none" stroke="url(#aqi-wave)" strokeWidth="6" opacity=".55" filter="url(#aqi-glow)" />
            <path d="M0,80 C40,82 70,60 110,66 C150,72 170,84 200,62 C230,40 260,30 300,36" fill="none" stroke="url(#aqi-wave)" strokeWidth="1.8" />
          </svg>
        </Glass>
        <div className="min-h-[84px] lg:min-h-0 lg:flex-1">
          <InfoCard icon={<MapPin size={34} strokeWidth={1.4} />} label="Highest Pollution" value={`${high.name} (AQI ${high.aqi})`} onClick={() => nav('/map?city=delhi')} />
        </div>
        <div className="min-h-[84px] lg:min-h-0 lg:flex-1">
          <InfoCard icon={<Leaf size={34} strokeWidth={1.4} />} label="Cleanest Region" value={`${clean.name} (AQI ${clean.aqi})`} onClick={() => nav('/map?city=aizawl')}
            tint="radial-gradient(140% 90% at 50% -20%, rgba(255,255,255,.12), transparent 55%), linear-gradient(160deg, rgba(90,220,190,.16), rgba(20,80,80,.22) 50%, rgba(8,34,45,.32))" />
        </div>
        <div className="min-h-[84px] sm:col-span-2 lg:min-h-0 lg:flex-1">
          <InfoCard icon={<RadioTower size={34} strokeWidth={1.4} />} label="Live Monitoring" onClick={() => nav('/map?layer=stations')}
            value={<><span className="h-2.5 w-2.5 rounded-full bg-amber-300 shadow-[0_0_10px_#fcd34d]" title="Demo count — live feed not connected" />{NATIONAL.stations.toLocaleString('en-IN')} Stations</>}
            extra={<span className="sr-only">(sample count, live feed not connected)</span>} />
        </div>
      </aside>

      {/* bottom-left: live 3D city preview */}
      <div className="relative z-10 order-4 mx-5 mb-8 h-[300px] lg:absolute lg:left-[3.95%] lg:top-[59.3%] lg:m-0 lg:h-[28.5%] lg:w-[30.9%]">
        <CityPreview reducedMotion={settings.reducedMotion} photoreal={settings.photoreal} onExpand={([lng, lat]) => nav(`/map?lng=${lng.toFixed(6)}&lat=${lat.toFixed(6)}&select=1`)} />
      </div>
    </div>
  );
}
