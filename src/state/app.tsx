import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ALERTS, type Severity } from '../data/sample';

export type Settings = {
  photoreal: boolean; terrain: boolean; buildings: boolean; reducedMotion: boolean;
  tempUnit: 'C' | 'F';
  notify: { minSeverity: Severity; aqiThreshold: number; predicted: boolean; anomalies: boolean; stations: boolean; industrial: boolean };
};

const DEFAULTS: Settings = {
  photoreal: false, terrain: true, buildings: true, reducedMotion: false, tempUnit: 'C',
  notify: { minSeverity: 'moderate', aqiThreshold: 300, predicted: true, anomalies: true, stations: true, industrial: true },
};

function load<T>(key: string, fallback: T): T {
  try { const v = localStorage.getItem(key); return v ? { ...fallback, ...JSON.parse(v) } : fallback; } catch { return fallback; }
}
function save(key: string, v: unknown) { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* storage unavailable */ } }

type Ctx = {
  settings: Settings; setSettings: (s: Settings) => void;
  readIds: Set<string>; markRead: (ids: string[]) => void; markUnread: (id: string) => void;
  unread: number;
  assistantOpen: boolean; setAssistantOpen: (v: boolean) => void;
  assistantContext: string | null; askAssistant: (context: string | null) => void;
};
const AppCtx = createContext<Ctx>(null!);

export function AppProvider({ children }: { children: ReactNode }) {
  const [settings, setSettingsState] = useState<Settings>(() => load('uaq.settings', DEFAULTS));
  const [readIds, setRead] = useState<Set<string>>(() => new Set(load<{ ids: string[] }>('uaq.read', { ids: [] }).ids));
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantContext, setAssistantContext] = useState<string | null>(null);

  const systemReduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  useEffect(() => {
    document.documentElement.classList.toggle('reduce-motion', settings.reducedMotion);
  }, [settings.reducedMotion]);

  const value = useMemo<Ctx>(() => ({
    settings: { ...settings, reducedMotion: settings.reducedMotion || systemReduced },
    setSettings: (s) => { setSettingsState(s); save('uaq.settings', s); },
    readIds,
    markRead: (ids) => setRead((prev) => { const n = new Set([...prev, ...ids]); save('uaq.read', { ids: [...n] }); return n; }),
    markUnread: (id) => setRead((prev) => { const n = new Set(prev); n.delete(id); save('uaq.read', { ids: [...n] }); return n; }),
    unread: ALERTS.filter((a) => !readIds.has(a.id)).length,
    assistantOpen, setAssistantOpen,
    assistantContext,
    askAssistant: (ctx) => { setAssistantContext(ctx); setAssistantOpen(true); },
  }), [settings, readIds, assistantOpen, assistantContext, systemReduced]);

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}

export const useApp = () => useContext(AppCtx);
