import { useApp } from '../state/app';

/** SVG filter used by `html.refract .glass` (Chromium) to bend the backdrop like curved water. */
export function GlassFilters() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden>
      <filter id="lg-refract" x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="sRGB">
        <feTurbulence type="fractalNoise" baseFrequency="0.006 0.011" numOctaves="2" seed="11" result="noise" />
        <feGaussianBlur in="noise" stdDeviation="2.5" result="soft" />
        <feDisplacementMap in="SourceGraphic" in2="soft" scale="22" xChannelSelector="R" yChannelSelector="G" />
      </filter>
    </svg>
  );
}

/** Shared deep-ocean backdrop for non-hero pages. */
export function Backdrop() {
  return (
    <div className="pointer-events-none fixed inset-0 -z-10" aria-hidden>
      <div className="absolute inset-0" style={{
        background:
          'radial-gradient(60% 50% at 18% 0%, rgba(40,120,170,.35), transparent 70%),' +
          'radial-gradient(50% 45% at 90% 15%, rgba(20,90,110,.28), transparent 70%),' +
          'radial-gradient(70% 60% at 50% 110%, rgba(12,70,100,.45), transparent 70%),' +
          'linear-gradient(180deg, #04101f, #030a16 60%, #020711)',
      }} />
      <div className="absolute inset-0 opacity-[0.18]" style={{
        backgroundImage: 'url(/textures/earth-blue-marble.jpg)', backgroundSize: '220% auto', backgroundPosition: '62% 38%',
        maskImage: 'radial-gradient(70% 55% at 20% 0%, #000, transparent 75%)', WebkitMaskImage: 'radial-gradient(70% 55% at 20% 0%, #000, transparent 75%)',
        filter: 'saturate(.8) brightness(.7)',
      }} />
    </div>
  );
}

const W1 = 'M0,.62 C.12,.48 .22,.58 .34,.7 C.46,.82 .6,.78 .72,.6 C.82,.45 .92,.36 1,.3 L1,1 L0,1 Z';
const W2 = 'M0,.58 C.13,.52 .23,.5 .35,.64 C.47,.78 .61,.82 .73,.64 C.83,.5 .92,.4 1,.34 L1,1 L0,1 Z';
const E1 = 'M0,.62 C.12,.48 .22,.58 .34,.7 C.46,.82 .6,.78 .72,.6 C.82,.45 .92,.36 1,.3';
const E2 = 'M0,.58 C.13,.52 .23,.5 .35,.64 C.47,.78 .61,.82 .73,.64 C.83,.5 .92,.4 1,.34';
const L1 = 'M0,.82 C.1,.7 .2,.76 .3,.9 C.36,.98 .44,1 .52,.96';
const L2 = 'M0,.78 C.1,.74 .21,.72 .31,.86 C.37,.95 .45,.99 .53,.97';

/** Flowing liquid-glass waves along the bottom edge (real backdrop blur clipped to the wave). */
export function LiquidWaves({ className = 'h-[30vh]' }: { className?: string }) {
  const { settings } = useApp();
  const anim = (a: string, b: string, dur: string) =>
    settings.reducedMotion ? null : <animate attributeName="d" dur={dur} repeatCount="indefinite" values={`${a};${b};${a}`} calcMode="spline" keySplines=".45 0 .55 1;.45 0 .55 1" />;
  return (
    <div className={`pointer-events-none absolute inset-x-0 bottom-0 ${className}`} aria-hidden>
      <svg width="0" height="0" style={{ position: 'absolute' }}>
        <clipPath id="wave-clip" clipPathUnits="objectBoundingBox"><path d={W1}>{anim(W1, W2, '14s')}</path></clipPath>
      </svg>
      <div className="absolute inset-0" style={{
        clipPath: 'url(#wave-clip)',
        background: 'linear-gradient(180deg, rgba(190,235,255,.26), rgba(90,170,215,.16) 30%, rgba(30,90,130,.3) 70%, rgba(10,40,70,.45))',
        backdropFilter: 'blur(14px) saturate(160%)', WebkitBackdropFilter: 'blur(14px) saturate(160%)',
      }} />
      <svg className="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 1 1" preserveAspectRatio="none">
        <defs>
          <linearGradient id="wave-edge" x1="0" x2="1">
            <stop offset="0" stopColor="#ffb3e6" stopOpacity=".9" />
            <stop offset=".18" stopColor="#ffffff" />
            <stop offset=".42" stopColor="#9be7ff" stopOpacity=".7" />
            <stop offset=".62" stopColor="#ffffff" stopOpacity=".55" />
            <stop offset=".8" stopColor="#c7b8ff" stopOpacity=".8" />
            <stop offset="1" stopColor="#ffffff" />
          </linearGradient>
          <linearGradient id="wave-low" x1="0" x2="1">
            <stop offset="0" stopColor="#fff" stopOpacity=".95" />
            <stop offset=".3" stopColor="#ffd2a8" stopOpacity=".7" />
            <stop offset=".55" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <filter id="wave-glow" x="-10%" y="-50%" width="120%" height="200%"><feGaussianBlur stdDeviation=".012" /></filter>
        </defs>
        <g fill="none" vectorEffect="non-scaling-stroke">
          <path d={E1} stroke="url(#wave-edge)" strokeWidth="14" opacity=".55" filter="url(#wave-glow)" vectorEffect="non-scaling-stroke">{anim(E1, E2, '14s')}</path>
          <path d={E1} stroke="url(#wave-edge)" strokeWidth="2.6" vectorEffect="non-scaling-stroke">{anim(E1, E2, '14s')}</path>
          <path d={L1} stroke="url(#wave-low)" strokeWidth="12" opacity=".6" filter="url(#wave-glow)" vectorEffect="non-scaling-stroke">{anim(L1, L2, '11s')}</path>
          <path d={L1} stroke="url(#wave-low)" strokeWidth="2.4" vectorEffect="non-scaling-stroke">{anim(L1, L2, '11s')}</path>
        </g>
      </svg>
    </div>
  );
}
