import { Bot, Database, Info, MapPin, ShieldCheck } from 'lucide-react';
import { Page } from '../components/Page';
import { Chat } from '../components/Assistant';
import { Glass, SampleBadge } from '../components/Glass';

export default function AssistantPage() {
  return (
    <Page kicker="Conversational intelligence" title="Air Assistant" actions={<SampleBadge text="Demo responses · no AI connected" />}>
      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <Glass strong className="flex h-[calc(100dvh-230px)] min-h-[480px] flex-col p-4 md:p-6">
          <div className="mb-3 flex items-center gap-2"><div className="grid h-9 w-9 place-items-center rounded-full bg-ice-400/20 text-ice-200"><Bot size={18} /></div><div className="text-sm text-white/70">Ask about any city, neighbourhood or building in India.</div></div>
          <Chat full />
        </Glass>
        <div className="space-y-4">
          {[
            { icon: <MapPin size={16} />, t: 'Map-aware', d: 'Answers link straight to the place on the 3D map and to its forecast.' },
            { icon: <Database size={16} />, t: 'Cites its sources', d: 'Each reply lists what it drew on — sample readings, OSM context or the WRI plant database.' },
            { icon: <ShieldCheck size={16} />, t: 'Honest about uncertainty', d: 'Confidence is shown on every answer; proximity is never presented as proof of pollution.' },
            { icon: <Info size={16} />, t: 'Integration point', d: 'Replace answer() in components/Assistant.tsx with a real model endpoint and stream its tokens.' },
          ].map((x) => (
            <Glass strong key={x.t} className="p-4">
              <div className="flex items-center gap-2 text-sm font-medium">{x.icon}{x.t}</div>
              <p className="mt-1 text-sm text-white/55">{x.d}</p>
            </Glass>
          ))}
        </div>
      </div>
    </Page>
  );
}
