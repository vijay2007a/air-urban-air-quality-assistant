import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { CITIES } from '../data/places.ts';
import { POST, PlanInputSchema, PlanSchema, aiPlan, checkPlan, parseForecast, rulesPlan, type Evidence, type Plan, type PlanInput } from '../../api/plan.js';

/** Open-Meteo-shaped fixture: clean 05–07, polluted 18–20, 40 µg/m³ otherwise; "now" is 21:30 on day 1. */
function fixture(pm: (h: number) => number = h => (h >= 5 && h <= 7 ? 20 : h >= 18 && h <= 20 ? 80 : 40)) {
  const time: string[] = [], pm2_5: number[] = [], pm10: number[] = [];
  for (const d of ['2026-11-28', '2026-11-29']) for (let h = 0; h < 24; h++) {
    time.push(`${d}T${String(h).padStart(2, '0')}:00`); pm2_5.push(pm(h)); pm10.push(pm(h) + 10);
  }
  return { current: { time: '2026-11-28T21:30', pm2_5: 38, pm10: 46, nitrogen_dioxide: 5, ozone: 112 }, hourly: { time, pm2_5, pm10 } };
}
const evidence = (json: unknown = fixture()): Evidence => ({
  forecast: parseForecast(json, '2026-11-28T16:01:00.000Z'),
  station: { status: 'unavailable', reason: 'x' }, indianAqi: { status: 'not_computed', reason: 'x' },
});
const CHENNAI: PlanInput = {
  city: { name: 'Chennai', lat: 13.0827, lon: 80.2707 },
  household: { adults: 2, children: 1, elderly: 1, sensitive: true },
  commute: { mode: 'twowheeler', km: 12, leave: '08:30', back: '19:00', flexMin: 30 },
  school: { mode: 'auto', time: '07:30' },
  exercise: { time: '18:00' },
  home: { fuel: 'lpg', exhaust: false, purifier: false, incense: true, smoking: false },
  budget: 'low', demo: true,
};

test('parseForecast keeps the next 24 hours from the current model hour', () => {
  const f = evidence().forecast;
  assert.equal(f.status, 'ok');
  if (f.status !== 'ok') return;
  assert.equal(f.hours.length, 24);
  assert.equal(f.hours[0].time, '2026-11-28T21:00');
  assert.equal(f.hours[23].time, '2026-11-29T20:00');
  assert.equal(f.validAt, '2026-11-28T21:30');
  assert.equal(f.current.pm25, 38);
});

test('parseForecast reports unavailable data instead of guessing', () => {
  assert.equal(parseForecast({ nope: 1 }, 't').status, 'unavailable');
  const holes = fixture(); holes.hourly.pm2_5 = holes.hourly.pm2_5.map(() => null as unknown as number);
  assert.equal(parseForecast(holes, 't').status, 'unavailable');
});

test('rule plan for the Chennai example is tailored, schema-valid and passes its own safety checks', () => {
  const ev = evidence(), plan = rulesPlan(CHENNAI, ev);
  PlanSchema.parse(plan);
  assert.deepEqual(checkPlan(plan, ev), []);
  const exercise = plan.routine.find((s) => s.tag === 'exercise')!;
  assert.equal(exercise.time, '05:00', 'outdoor exercise moves from 18:00 (80) to the cleanest hour (20)');
  const commute = plan.routine.find((s) => s.tag === 'commute' && /Swap/.test(s.title));
  assert.equal(commute?.time, '08:30');;
  assert.doesNotMatch(commute.detail, /leave at|minutes earlier/i, '07:xx is outside the 08:00–09:00 window');
  assert.ok(plan.routine.some((s) => s.time === '19:00'), 'the trip home sits in the peak hours, so it gets a step');
  assert.ok(plan.routine.some((s) => s.tag === 'health'), 'sensitive member → doctor plan reminder');
  assert.ok(plan.impact.some((s) => s.includes('24 km')), 'distance impact is derived from 12 km each way');
  assert.ok(plan.indoor.some((s) => /incense/i.test(s.title)));
  assert.match(plan.headline, /cleanest air around 05:00 tomorrow \(20 µg\/m³\).*around 18:00 tomorrow \(80 µg\/m³\)/);
});

test('commute shifts respect minute flexibility, dated forecast slots and midnight', () => {
  for (const [leave, flexMin, cleanHour, expected] of [
    ['08:30', 30, 7, '08:30'], ['08:30', 60, 7, '07:30'], ['08:10', 15, 7, '08:10'],
    ['08:50', 15, 9, '09:00'], ['00:30', 60, 23, '23:30'], ['23:30', 60, 0, '00:00'],
    ['21:35', 15, 20, '21:35'],
  ] as const) {
    const ev = evidence(fixture(h => h === cleanHour ? 10 : 80));
    const plan = rulesPlan({ ...CHENNAI, commute: { ...CHENNAI.commute!, leave, flexMin } }, ev);
    const trip = plan.routine.find(step => step.tag === 'commute' && /Swap/.test(step.title))!;
    assert.equal(trip.time, expected);
    if (expected !== leave) assert.ok(trip.detail.includes('leave at ' + expected));
  }
});

test('school trips and tradeoffs reflect each selected mode', () => {
  for (const mode of ['bus', 'metro', 'car', 'auto', 'twowheeler', 'walk', 'cycle'] as const) {
    const ev = evidence();
    const plan = rulesPlan({ ...CHENNAI, school: { mode, time: '07:30' } }, ev);
    PlanSchema.parse(plan);
    assert.deepEqual(checkPlan(plan, ev), []);
    const trip = plan.routine.find(step => step.tag === 'school')!;
    assert.equal(trip.time, '07:30');
    const motor = ['car', 'auto', 'twowheeler'].includes(mode);
    assert.equal(plan.tradeoffs.some(t => t.choice.startsWith('Carpool or school bus')), motor);
    if (motor) {
      assert.match(trip.title, /Share the school run/);
      assert.match(trip.detail, /never idle/);
    } else if (mode === 'bus' || mode === 'metro') {
      assert.ok(trip.title.includes(mode));
      assert.match(trip.detail, /stop or station/);
      assert.doesNotMatch(trip.title + trip.detail, /walk|cycle/i);
    } else {
      assert.match(trip.title, /Walk or cycle to school/);
      assert.match(trip.detail, /side away from traffic/);
    }
  }
});

test('rule plan without a forecast says so and quotes no pollutant numbers', () => {
  const ev: Evidence = { ...evidence(), forecast: { status: 'unavailable', reason: 'down', fetchedAt: 't' } };
  const plan = rulesPlan(CHENNAI, ev);
  PlanSchema.parse(plan);
  assert.match(plan.headline, /unavailable/);
  assert.doesNotMatch(JSON.stringify(plan), /µg/);
});

test('flat forecast: no time shifting, ventilation advice is untimed', () => {
  const ev = evidence(fixture(() => 40)), plan = rulesPlan(CHENNAI, ev);
  PlanSchema.parse(plan);
  assert.equal(plan.routine.find((s) => s.tag === 'exercise')!.time, '18:00');
  assert.equal(plan.routine.find((s) => s.tag === 'ventilation')!.time, null);
  assert.match(plan.headline, /fairly steady/);
});

test('minimal household (bus, biomass, flexible budget) still yields a valid plan', () => {
  const p: PlanInput = { ...CHENNAI, household: { adults: 1, children: 0, elderly: 0, sensitive: false }, commute: { mode: 'bus', km: 5, leave: '09:00', back: '18:00', flexMin: 0 }, school: null, exercise: null, home: { fuel: 'biomass', exhaust: true, purifier: false, incense: false, smoking: true }, budget: 'flexible', demo: false };
  const ev = evidence(), plan = rulesPlan(p, ev);
  PlanSchema.parse(plan);
  assert.deepEqual(checkPlan(plan, ev), []);
  assert.match(plan.indoor[0].title, /LPG, PNG or induction/);
  assert.ok(plan.indoor.some((s) => /HEPA/.test(s.title)));
});

test('input validation rejects bad times, places outside India and empty households', () => {
  assert.equal(PlanInputSchema.safeParse(CHENNAI).success, true);
  assert.equal(PlanInputSchema.safeParse({ ...CHENNAI, exercise: { time: '25:00' } }).success, false);
  assert.equal(PlanInputSchema.safeParse({ ...CHENNAI, city: { name: 'London', lat: 51.5, lon: -0.1 } }).success, false);
  assert.equal(PlanInputSchema.safeParse({ ...CHENNAI, household: { adults: 0, children: 0, elderly: 0, sensitive: false } }).success, false);
  assert.equal(PlanInputSchema.safeParse({ ...CHENNAI, city: { ...CHENNAI.city, name: '<script>' } }).success, false);
});

test('every city the UI offers passes server validation', () => {
  assert.equal(CITIES.length, 54);
  for (const c of CITIES) assert.ok(PlanInputSchema.safeParse({ ...CHENNAI, city: { name: c.name, lat: c.at[1], lon: c.at[0] } }).success, c.name);
});

test('checkPlan catches quantified benefits, medical promises, AQI talk and invented numbers', () => {
  const ev = evidence(), base = rulesPlan(CHENNAI, ev);
  const withText = (s: string): Plan => ({ ...base, impact: [...base.impact.slice(0, 5), s] });
  assert.match(checkPlan(withText('This cuts your exposure by 40%.'), ev)[0], /quantified/);
  assert.match(checkPlan(withText('This plan guarantees no asthma attacks.'), ev)[0], /medical/);
  assert.match(checkPlan(withText('Your AQI will be 90.'), ev)[0], /AQI/);
  assert.match(checkPlan(withText('PM2.5 will fall to 12 µg/m³.'), ev)[0], /12 µg/);
  assert.match(checkPlan(withText('Expect 12–80 µg/m³ tomorrow.'), ev)[0], /12 µg/, 'both ends of a range are checked');
  assert.deepEqual(checkPlan(withText('That is above the 60 µg/m³ standard; the model shows 80 μg/m3 at 18:00.'), ev), []);
});

test('structured-output schema can be built for the API', () => {
  assert.doesNotThrow(() => zodOutputFormat(PlanSchema));
});

type Parse = Parameters<typeof aiPlan>[3];
const fake = (reply: object | Error, seen: unknown[] = []) => ({
  parse: async (req: unknown) => { seen.push(req); if (reply instanceof Error) throw reply; return reply; },
}) as unknown as Parse;

test('AI path: a valid, grounded reply is used; the model only sees a coarse summary', async () => {
  const ev = evidence(), draft = rulesPlan(CHENNAI, ev), seen: unknown[] = [];
  const better = { ...draft, headline: 'Chennai: go out early tomorrow; the model forecasts 20 µg/m³ at 05:00.' };
  const out = await aiPlan(CHENNAI, ev, draft, fake({ stop_reason: 'end_turn', parsed_output: better }, seen), 'claude-opus-5-5');
  assert.deepEqual(out, { plan: better });
  const req = seen[0] as { model: string; output_config: { effort: string; format: unknown }; messages: { content: string }[] };
  assert.equal(req.model, 'claude-opus-5-5');
  assert.equal(req.output_config.effort, 'low');
  assert.ok(req.output_config.format);
  assert.doesNotMatch(req.messages[0].content, /13\.08|80\.27|"lat"|"lon"|"demo"/, 'no coordinates or flags beyond the plan inputs');
});

test('AI rewrite may repeat an interpolated value from the rule draft', async () => {
  const ev = evidence(fixture(h => h === 7 ? 20 : 80));
  const input = { ...CHENNAI, commute: { ...CHENNAI.commute!, flexMin: 60 as const } };
  const draft = rulesPlan(input, ev);
  assert.match(JSON.stringify(draft), /about 50 µg\/m³/);
  assert.deepEqual(await aiPlan(input, ev, draft, fake({ stop_reason: 'end_turn', parsed_output: draft }), 'm'), { plan: draft });
});

test('AI path: malformed, unsafe, refused or failed replies fall back with a reason', async () => {
  const ev = evidence(), draft = rulesPlan(CHENNAI, ev), run = (r: object | Error) => aiPlan(CHENNAI, ev, draft, fake(r), 'm');
  assert.deepEqual(await run({ stop_reason: 'end_turn', parsed_output: null }), { error: 'the reply did not match the plan schema' });
  assert.match((await run({ stop_reason: 'end_turn', parsed_output: { ...draft, headline: 'Cuts exposure by 50%' } }) as { error: string }).error, /safety check/);
  assert.deepEqual(await run({ stop_reason: 'refusal', parsed_output: null }), { error: 'the model declined the request' });
  assert.deepEqual(await run(new Error('boom')), { error: 'the reply could not be read as a valid plan' });
});

test('POST: validates input, serves the rule plan with labelled evidence when no AI key is set', async () => {
  delete process.env.ANTHROPIC_API_KEY;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify(fixture()))) as typeof fetch;
  try {
    const post = (body: string) => POST(new Request('http://x/api/plan', { method: 'POST', body }));
    const ok = await post(JSON.stringify(CHENNAI));
    assert.equal(ok.status, 200);
    const body = await ok.json();
    assert.equal(body.engine, 'rules');
    assert.match(body.engineNote, /no AI key/);
    assert.equal(body.demoInput, true);
    assert.equal(body.evidence.forecast.status, 'ok');
    assert.equal(body.evidence.station.status, 'unavailable');
    assert.equal(body.evidence.indianAqi.status, 'not_computed');
    PlanSchema.parse(body.plan);
    assert.equal((await post('{nope')).status, 400);
    assert.equal((await post(JSON.stringify({ ...CHENNAI, budget: 'lots' }))).status, 400);
    assert.equal((await post('x'.repeat(5000))).status, 413);
  } finally { globalThis.fetch = realFetch; }
});

test('POST: optional Supabase usage row holds only coarse, non-identifying fields', async () => {
  const realFetch = globalThis.fetch, calls: { url: string; body?: string; headers?: HeadersInit }[] = [];
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), body: init?.body as string, headers: init?.headers });
    return String(url).includes('open-meteo') ? new Response(JSON.stringify(fixture())) : new Response(null, { status: 201 });
  }) as typeof fetch;
  const post = () => POST(new Request('http://x/api/plan', { method: 'POST', body: JSON.stringify(CHENNAI) }));
  try {
    await post();
    assert.equal(calls.filter((c) => c.url.includes('/rest/v1/')).length, 0, 'off by default');
    process.env.SUPABASE_URL = 'https://example.supabase.co'; process.env.SUPABASE_ANON_KEY = 'anon-test-key';
    assert.equal((await post()).status, 200);
    const row = calls.find((c) => c.url === 'https://example.supabase.co/rest/v1/plan_events')!;
    assert.deepEqual(JSON.parse(row.body!), { city: 'Chennai', engine: 'rules', forecast: 'ok', demo: true });
  } finally {
    globalThis.fetch = realFetch; delete process.env.SUPABASE_URL; delete process.env.SUPABASE_ANON_KEY;
  }
});
