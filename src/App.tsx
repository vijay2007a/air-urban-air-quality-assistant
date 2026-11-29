import { lazy, Suspense } from 'react';
import { Route, Routes, useLocation } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import { AppProvider } from './state/app';
import { Header } from './components/Header';
import { GlassFilters } from './components/Ambient';
import { AssistantDock } from './components/AssistantDock';

const Home = lazy(() => import('./pages/Home'));
const MapPage = lazy(() => import('./pages/MapPage'));
const Analytics = lazy(() => import('./pages/Analytics'));
const Forecast = lazy(() => import('./pages/Forecast'));
const Sources = lazy(() => import('./pages/Sources'));
const Alerts = lazy(() => import('./pages/Alerts'));
const AssistantPage = lazy(() => import('./pages/AssistantPage'));
const Settings = lazy(() => import('./pages/Settings'));
const Plan = lazy(() => import('./pages/Plan'));

function Loading() {
  return <div className="grid h-dvh place-items-center"><div className="skeleton h-2 w-40" /></div>;
}

export default function App() {
  const location = useLocation();
  return (
    <AppProvider>
      <GlassFilters />
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:rounded-full focus:bg-night-800 focus:px-4 focus:py-2">Skip to content</a>
      <Header />
      <AnimatePresence mode="wait">
        <motion.main id="main" key={location.pathname} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
          <Suspense fallback={<Loading />}>
            <Routes location={location}>
              <Route path="/" element={<Home />} />
              <Route path="/map" element={<MapPage />} />
              <Route path="/analytics" element={<Analytics />} />
              <Route path="/forecast" element={<Forecast />} />
              <Route path="/sources" element={<Sources />} />
              <Route path="/alerts" element={<Alerts />} />
              <Route path="/assistant" element={<AssistantPage />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="/plan" element={<Plan />} />
              <Route path="*" element={<Home />} />
            </Routes>
          </Suspense>
        </motion.main>
      </AnimatePresence>
      {location.pathname !== '/assistant' && <AssistantDock />}
    </AppProvider>
  );
}
