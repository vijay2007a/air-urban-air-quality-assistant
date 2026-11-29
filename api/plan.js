// @ts-check
/**
 * POST /api/plan — server side of the family clean-air planner.
 * Runs as a Vercel Function in production; `vite dev` / `vite preview` mount the same handler (vite.config.ts).
 * Plain JavaScript with JSDoc types (checked by tsc), so Vercel runs it without compiling TypeScript.
 *
 * 1. Validates the household routine (zod). Nothing is stored or logged; coordinates are rounded to 0.1° (~11 km).
 * 2. Fetches public evidence: the CAMS model forecast via Open-Meteo (keyless). No station feed, no Indian AQI.
 * 3. Builds a deterministic rule-based plan from routine + evidence.
 * 4. Only if ANTHROPIC_API_KEY is set: Claude refines that draft into the same schema, and the reply must pass
 *    schema, grounding and safety checks. Any failure returns the rule-based plan, labelled as such.
 */
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';

/* ───────── Input ───────── */
const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const MODE = z.enum(['walk', 'cycle', 'bus', 'metro', 'auto', 'twowheeler', 'car']);
const FUEL = z.enum(['lpg', 'png', 'electric', 'biomass', 'kerosene']);
const COUNT = z.number().int().min(0).max(12);
/** @typedef {z.infer<typeof MODE>} Mode */
/** @typedef {z.infer<typeof FUEL>} Fuel */

export const PlanInputSchema = z.object({
  city: z.object({
    name: z.string().regex(/^[A-Za-z][A-Za-z .'-]{1,39}$/),
    lat: z.number().min(6).max(37.5), // India's bounding box
    lon: z.number().min(68).max(97.5),
  }),
  household: z.object({ adults: COUNT, children: COUNT, elderly: COUNT, sensitive: z.boolean() })
    .refine((h) => h.adults + h.children + h.elderly > 0, 'Add at least one person'),
  commute: z.object({ mode: MODE, km: z.number().min(0.5).max(150), leave: HHMM, back: HHMM, flexMin: z.union([z.literal(0), z.literal(15), z.literal(30), z.literal(60)]) }).nullable(),
  school: z.object({ mode: MODE, time: HHMM }).nullable(),
  exercise: z.object({ time: HHMM }).nullable(),
  home: z.object({ fuel: FUEL, exhaust: z.boolean(), purifier: z.boolean(), incense: z.boolean(), smoking: z.boolean() }),
  budget: z.enum(['none', 'low', 'flexible']),
  demo: z.boolean(),
});
/** @typedef {z.infer<typeof PlanInputSchema>} PlanInput */

/* ───────── Plan (rule engine output and AI output share this schema) ───────── */
/** @param {number} max */
const Text = (max) => z.string().min(1).max(max);
export const PlanSchema = z.object({
  headline: Text(240),
  routine: z.array(z.object({
    time: HHMM.nullable(),
    tag: z.enum(['commute', 'school', 'exercise', 'ventilation', 'health']),
    title: Text(100), detail: Text(340), why: Text(260).nullable(),
  })).min(1).max(10),
  indoor: z.array(z.object({ title: Text(100), detail: Text(340), cost: z.enum(['free', 'low', 'higher']) })).min(1).max(8),
  tradeoffs: z.array(z.object({ choice: Text(120), gain: Text(240), cost: Text(240) })).min(1).max(7),
  impact: z.array(Text(280)).min(1).max(6),
  caveats: z.array(Text(280)).min(1).max(5),
});
/** @typedef {z.infer<typeof PlanSchema>} Plan */

/* ───────── Evidence ───────── */
/** @typedef {{ time: string, pm25: number | null, pm10: number | null }} Hour */
/**
 * @typedef {{ status: 'ok', source: string, url: string, fetchedAt: string, validAt: string, current: { pm25: number | null, pm10: number | null, no2: number | null, o3: number | null }, mean24: number, hours: Hour[] }
 *   | { status: 'unavailable', reason: string, fetchedAt: string }} Forecast
 */
/** @typedef {{ forecast: Forecast, station: { status: 'unavailable', reason: string }, indianAqi: { status: 'not_computed', reason: string } }} Evidence */
/** @typedef {{ engine: 'ai' | 'rules', engineNote: string, model: string | null, demoInput: boolean, city: string, generatedAt: string, evidence: Evidence, plan: Plan }} PlanResponse */

export const FORECAST_SOURCE = 'CAMS global atmospheric model (Copernicus), via Open-Meteo';
/** @type {Evidence['station']} */
const STATION = { status: 'unavailable', reason: 'No ground-station feed (CPCB or OpenAQ) is connected yet, so nothing here is a station observation.' };
/** @type {Evidence['indianAqi']} */
const INDIAN_AQI = { status: 'not_computed', reason: "India's AQI (CPCB) needs 24-hour station averages for at least three pollutants, including PM2.5 or PM10. A model forecast can't stand in for that, so it isn't computed or shown." };

/** @param {unknown} x */
const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
/** @param {unknown} v @returns {v is Record<string, unknown>} */
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Open-Meteo air-quality JSON (timezone=Asia/Kolkata) → the next 24 forecast hours, or an "unavailable" record.
 * @param {unknown} j @param {string} fetchedAt @returns {Forecast}
 */
export function parseForecast(j, fetchedAt) {
  /** @param {string} reason @returns {Forecast} */
  const bad = (reason) => ({ status: 'unavailable', reason, fetchedAt });
  if (!isObj(j) || !isObj(j.current) || !isObj(j.hourly)) return bad('The forecast service returned data in an unexpected format.');
  const { time, pm2_5, pm10 } = j.hourly, now = j.current.time;
  if (!Array.isArray(time) || !Array.isArray(pm2_5) || !Array.isArray(pm10) || typeof now !== 'string') return bad('The forecast service returned data in an unexpected format.');
  const start = time.findIndex((t) => typeof t === 'string' && t >= `${now.slice(0, 13)}:00`); // ISO local times sort as strings
  if (start < 0) return bad('The forecast did not cover the coming hours.');
  const hours = time.slice(start, start + 24).map((t, i) => ({ time: String(t), pm25: num(pm2_5[start + i]), pm10: num(pm10[start + i]) }));
  const vals = hours.map((h) => h.pm25).filter((v) => v !== null);
  if (vals.length < 12) return bad('The forecast had too many missing hours to plan with.');
  return {
    status: 'ok', source: FORECAST_SOURCE, url: 'https://open-meteo.com/en/docs/air-quality-api', fetchedAt, validAt: now,
    current: { pm25: num(j.current.pm2_5), pm10: num(j.current.pm10), no2: num(j.current.nitrogen_dioxide), o3: num(j.current.ozone) },
    mean24: Math.round(vals.reduce((a, b) => a + b, 0) / vals.length), hours,
  };
}

// shortcut: per-instance memory cache (lost on cold start); use a shared cache if traffic grows past Open-Meteo's free limits.
/** @type {Map<string, { at: number, forecast: Forecast }>} */
const cache = new Map();
/** @param {PlanInput['city']} city @returns {Promise<Evidence>} */
async function getEvidence(city) {
  const lat = Math.round(city.lat * 10) / 10, lon = Math.round(city.lon * 10) / 10, key = `${lat},${lon}`;
  const hit = cache.get(key);
  /** @type {Forecast} */
  let forecast;
  if (hit && Date.now() - hit.at < 15 * 60e3) forecast = hit.forecast;
  else {
    const fetchedAt = new Date().toISOString();
    try {
      const r = await fetch(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}&current=pm2_5,pm10,nitrogen_dioxide,ozone&hourly=pm2_5,pm10&timezone=Asia%2FKolkata&forecast_days=2`, { signal: AbortSignal.timeout(6000) });
      forecast = r.ok ? parseForecast(await r.json(), fetchedAt) : { status: 'unavailable', reason: `The public forecast service answered with an error (HTTP ${r.status}).`, fetchedAt };
    } catch {
      forecast = { status: 'unavailable', reason: 'The public forecast service did not respond in time. Try again in a minute.', fetchedAt };
    }
    if (forecast.status === 'ok') cache.set(key, { at: Date.now(), forecast });
  }
  return { forecast, station: STATION, indianAqi: INDIAN_AQI };
}

/* ───────── Rule engine (deterministic) ───────── */
/** @typedef {Hour & { pm25: number }} H */
/** @param {string} t "YYYY-MM-DDTHH:MM" */
const isoHour = (t) => Number(t.slice(11, 13));
/** @param {string} t "HH:MM" */
const clockHour = (t) => Number(t.slice(0, 2));
/** @param {number} h */
const hh = (h) => `${String(h).padStart(2, '0')}:00`;
/** @param {number} v */
const ug = (v) => `${Math.round(v)} µg/m³`;
/** @param {number} a @param {number} b */
const range = (a, b) => {
  const lo = Math.round(Math.min(a, b)), hi = Math.round(Math.max(a, b));
  return lo === hi ? ug(lo) : `${lo}–${ug(hi)}`;
};
/** A difference worth changing a routine for: at least 5 µg/m³ and 15% lower. @param {number} worse @param {number} better */
export const meaningful = (worse, better) => worse - better >= 5 && (worse - better) / worse >= 0.15;
/** @type {Set<Mode>} */
const MOTOR = new Set(['car', 'twowheeler', 'auto']);
/** @type {Record<Mode, string>} */
const MODE_NAME = { walk: 'walking', cycle: 'cycling', bus: 'bus', metro: 'metro', auto: 'auto-rickshaw', twowheeler: 'two-wheeler', car: 'car' };

/** @param {PlanInput} p @param {Evidence} ev @returns {Plan} */
export function rulesPlan(p, ev) {
  const f = ev.forecast.status === 'ok' ? ev.forecast : null;
  const hours = (f?.hours ?? []).filter(/** @returns {x is H} */ (x) => x.pm25 !== null);
  const day = hours.filter((x) => isoHour(x.time) >= 5 && isoHour(x.time) <= 21);
  const firstDate = f?.hours[0]?.time.slice(0, 10);
  /** @param {Hour} x */
  const when = (x) => `${hh(isoHour(x.time))}${x.time.slice(0, 10) === firstDate ? '' : ' tomorrow'}`;
  /** next occurrence of a clock hour within the 24-hour window @param {number} h */
  const at = (h) => hours.find((x) => isoHour(x.time) === h) ?? null;
  const best = day.length ? day.reduce((a, b) => (b.pm25 < a.pm25 ? b : a)) : null;
  const worst = day.length ? day.reduce((a, b) => (b.pm25 > a.pm25 ? b : a)) : null;
  const flat = !best || !worst || !meaningful(worst.pm25, best.pm25);
  const peaks = flat ? [] : [...day].sort((a, b) => b.pm25 - a.pm25).slice(0, 3);
  const sensitive = p.household.sensitive || p.household.children > 0 || p.household.elderly > 0;

  /** @type {Plan['routine']} */ const routine = [];
  /** @type {Plan['indoor']} */ const indoor = [];
  /** @type {Plan['tradeoffs']} */ const tradeoffs = [];
  /** @type {string[]} */ const impact = [];
  /** @type {string[]} */ const moved = [];

  const c = p.commute;
  if (c) {
    const name = MODE_NAME[c.mode], motor = MOTOR.has(c.mode), active = c.mode === 'walk' || c.mode === 'cycle';
    const dep = at(clockHour(c.leave));
    /** @type {{ time: string, pm: number, baseline: number, distance: number } | null} */
    let shift = null;
    if (dep && f && c.flexMin) {
      // Compare local times on a single dated timeline; morning and midnight may span two dates.
      const minuteOf = (/** @type {string} */ time) => Date.parse(time + ':00+05:30') / 60000;
      const departure = minuteOf(dep.time.slice(0, 11) + c.leave);
      const validFrom = minuteOf(f.validAt);
      const readings = new Map(hours.map(h => [minuteOf(h.time), h.pm25]));
      const estimate = (/** @type {number} */ minute) => {
        if (minute < validFrom) return null;
        const fraction = (minute + 330) % 60;
        const start = minute - fraction;
        const before = readings.get(start);
        if (before === undefined) return null;
        if (fraction === 0) return before;
        const after = readings.get(start + 60);
        return after === undefined ? null : before + (after - before) * fraction / 60;
      };
      const baseline = estimate(departure);
      const first = Math.max(validFrom, departure - c.flexMin);
      const last = departure + c.flexMin;
      const candidates = [first, last, ...Array.from(readings.keys()).filter(t => t >= first && t <= last)];
      for (const minute of candidates) {
        const pm = estimate(minute);
        const distance = Math.abs(minute - departure);
        if (baseline === null || pm === null || !meaningful(baseline, pm)) continue;
        if (!shift || pm < shift.pm || (pm === shift.pm && distance < shift.distance)) {
          const time = new Date((minute + 330) * 60000).toISOString().slice(11, 16);
          shift = { time, pm, baseline, distance };
        }
      }
    }
    const shiftText = shift ? `If your schedule allows, leave at ${shift.time} instead of ${c.leave}. ` : '';
    if (shift) moved.push('the commute');
    const why = dep ? (shift ? `Model forecast: estimated PM2.5 about ${ug(shift.pm)} around ${shift.time} versus about ${ug(shift.baseline)} around ${c.leave}, interpolated from hourly values.` : `Model forecast at ${when(dep)}: PM2.5 ${ug(dep.pm25)}.`) : null;
    if (motor) {
      const short = c.km <= 3, km = Math.round(c.km * 2);
      routine.push({
        time: shift?.time ?? c.leave, tag: 'commute',
        title: short ? `Walk or cycle the ${c.km} km trip on most days` : `Swap the ${name} commute for metro, bus or a carpool 2–3 days a week`,
        detail: shiftText + (c.mode === 'car'
          ? 'On car days, keep windows up with the AC on recirculate in heavy traffic, and switch the engine off while waiting.'
          : c.mode === 'twowheeler'
            ? 'On riding days, take quieter roads, keep the bike serviced with a valid PUC certificate, and wear a well-fitted N95 mask in heavy traffic; no mask removes all exposure.'
            : 'Shared autos or the bus put fewer vehicles on the road; ask drivers not to idle while waiting.'),
        why,
      });
      tradeoffs.push({
        choice: short ? `Walking or cycling instead of the ${name}` : `Metro or bus instead of the ${name}`,
        gain: `About ${km} km less ${name} travel on each day you switch, and less time sitting in traffic exhaust.`,
        cost: short ? 'More time and effort, and you are outdoors, so pick quieter streets.' : 'Usually slower door to door and less flexible; plan the walk to the station.',
      });
      impact.push(`Each day the commute moves off the ${name}, the household cuts about ${km} km of ${name} travel (${c.km} km each way).`);
    } else {
      routine.push({
        time: shift?.time ?? c.leave, tag: 'commute',
        title: active ? `Keep ${name}, on quieter streets` : `Keep the ${name}: it is already a low-emission choice`,
        detail: shiftText + (active ? 'Side streets and parks usually have cleaner air than main roads, even a block away.' : 'Wait set back from the road edge, and use quieter streets for the walk to the stop.'),
        why,
      });
    }
    const back = at(clockHour(c.back));
    if (back && peaks.includes(back)) routine.push({
      time: c.back, tag: 'commute', title: 'Your trip home falls in the most polluted hours',
      detail: c.mode === 'car' ? 'Windows up with the AC on recirculate, and avoid the busiest junctions if you can.' : motor ? 'Take the quietest route home and wear the mask for this trip.' : 'Take the quietest route home, away from main roads.',
      why: `Model forecast: PM2.5 ${ug(back.pm25)} at ${when(back)}, near the day's high of ${ug(peaks[0].pm25)}.`,
    });
  }

  if (p.school) {
    const s = p.school, x = at(clockHour(s.time)), motor = MOTOR.has(s.mode);
    const transit = s.mode === 'bus' || s.mode === 'metro';
    routine.push({
      time: s.time, tag: 'school',
      title: motor ? 'Share the school run, and switch off at the gate' : transit ? `Keep the ${MODE_NAME[s.mode]} trip to school` : 'Walk or cycle to school on the quietest route',
      detail: motor ? 'Carpool with a neighbour or use the school bus or van on some days, and never idle the engine while waiting at the gate.' : transit ? 'Use a quieter approach to the stop or station. Wait away from idling vehicles where possible.' : 'Avoid the main road where you can, and let children walk on the side away from traffic.',
      why: `Children breathe more air for their body size than adults.${x ? ` Model forecast at ${when(x)}: PM2.5 ${ug(x.pm25)}.` : ''}`,
    });
    if (motor) tradeoffs.push({ choice: 'Carpool or school bus instead of a separate drop-off', gain: 'Fewer engines idling at the school gate, where children gather.', cost: 'Less flexibility on timing, and it needs coordination with other parents.' });
  }

  if (p.exercise) {
    const t = p.exercise.time, x = at(clockHour(t));
    if (x && best && meaningful(x.pm25, best.pm25)) {
      routine.push({ time: hh(isoHour(best.time)), tag: 'exercise', title: `Move the outdoor walk or workout to around ${hh(isoHour(best.time))}`, detail: `Instead of ${t}. Choose a park or quiet street, away from main roads.`, why: `Model forecast: PM2.5 ${ug(best.pm25)} at ${when(best)} versus ${ug(x.pm25)} at ${when(x)}.` });
      tradeoffs.push({ choice: `Exercising at ${hh(isoHour(best.time))} instead of ${t}`, gain: 'Lower modelled PM2.5 during the time you breathe hardest.', cost: 'A change of routine, and forecasts shift, so check again the day before.' });
      moved.push('outdoor exercise');
    } else if (x && x.pm25 > 60 && sensitive) {
      routine.push({ time: t, tag: 'exercise', title: 'Swap outdoor exercise for an indoor session today', detail: 'Stretching, yoga or a lighter indoor routine; go back outdoors when the forecast drops.', why: `Model forecast at ${when(x)}: PM2.5 ${ug(x.pm25)}, above the 60 µg/m³ level in India's 24-hour PM2.5 standard.` });
    } else {
      routine.push({ time: t, tag: 'exercise', title: 'Keep your exercise time, away from main roads', detail: 'Parks and quiet streets usually have cleaner air than arterial roads.', why: x ? `Model forecast at ${when(x)}: PM2.5 ${ug(x.pm25)}${best && best !== x ? `. The lowest in the next 24 hours is ${ug(best.pm25)} at ${when(best)}, too close to be worth moving for.` : '.'}` : 'No forecast is available right now, so choose the quietest route.' });
    }
  }

  // ventilation: the cleanest and dirtiest two consecutive waking hours
  const pairs = day.slice(1).map((b, i) => /** @type {[H, H]} */ ([day[i], b])).filter(([a, b]) => isoHour(b.time) === isoHour(a.time) + 1 && a.time.slice(0, 10) === b.time.slice(0, 10));
  /** @param {[H, H]} w */
  const avg = (w) => (w[0].pm25 + w[1].pm25) / 2;
  /** @param {[H, H]} w */
  const span = (w) => `${hh(isoHour(w[0].time))}–${hh(isoHour(w[0].time) + 2)}`;
  if (pairs.length && !flat) {
    const lo = pairs.reduce((m, w) => (avg(w) < avg(m) ? w : m)), hi = pairs.reduce((m, w) => (avg(w) > avg(m) ? w : m));
    routine.push({ time: hh(isoHour(lo[0].time)), tag: 'ventilation', title: `Air out the home ${span(lo)}`, detail: 'Open windows on opposite sides for a cross-breeze for 15–30 minutes.', why: `Cleanest hours in the model forecast: PM2.5 ${range(lo[0].pm25, lo[1].pm25)}.` });
    routine.push({ time: hh(isoHour(hi[0].time)), tag: 'ventilation', title: `Keep windows shut ${span(hi)}`, detail: p.home.purifier ? 'Run the purifier on high in the room where people are.' : 'Keep doors and windows closed, and avoid frying or burning incense in these hours.', why: `Most polluted hours in the model forecast: PM2.5 ${range(hi[0].pm25, hi[1].pm25)}.` });
  } else {
    routine.push({ time: null, tag: 'ventilation', title: 'Ventilate when convenient, and always while cooking', detail: 'Open windows on opposite sides for a cross-breeze; close them if you notice smoke or dust outside.', why: f && best && worst ? `The model forecasts PM2.5 in a narrow band (${range(best.pm25, worst.pm25)}) through the day, so timing matters little.` : 'No forecast could be fetched right now, so check a live source before airing out at other times.' });
  }

  if (p.household.sensitive) routine.push({ time: null, tag: 'health', title: "Keep the doctor's plan and medicines handy", detail: 'If someone has asthma or a heart or lung condition, follow the action plan their doctor gave you, and seek medical advice if symptoms get worse.', why: null });

  const dirty = p.home.fuel === 'biomass' || p.home.fuel === 'kerosene', gas = p.home.fuel === 'lpg' || p.home.fuel === 'png';
  if (dirty) {
    indoor.push({ title: 'Move daily cooking to LPG, PNG or induction', detail: `${p.home.fuel === 'biomass' ? 'Wood, dung and other solid fuels' : 'Kerosene'} put far more smoke into the home than gas or electric cooking. If cost is the barrier, check eligibility for an LPG connection under Pradhan Mantri Ujjwala Yojana.`, cost: 'higher' });
    tradeoffs.push({ choice: `Switching from ${p.home.fuel === 'biomass' ? 'solid fuel' : 'kerosene'} to LPG or induction`, gain: 'Removes what is usually the biggest source of smoke inside the home.', cost: 'An upfront connection or stove cost, and a monthly fuel bill.' });
    impact.push('Switching to cleaner cooking fuel removes the main indoor smoke source in homes that cook with solid fuel or kerosene.');
  }
  indoor.push(p.home.exhaust
    ? { title: 'Run the chimney or exhaust fan every time you cook', detail: `${gas ? 'Gas flames give off nitrogen dioxide as well as heat. ' : ''}Switch it on before lighting the stove and leave it on for 10–15 minutes after; use lids on pots.`, cost: 'free' }
    : { title: 'Ventilate the kitchen while cooking', detail: `${gas ? 'Gas flames give off nitrogen dioxide as well as heat. ' : ''}Open the kitchen window and a door on the other side for a cross-breeze, and use lids on pots. An exhaust fan is a worthwhile upgrade later.`, cost: 'free' });
  if (p.home.incense) indoor.push({ title: 'Cut back on incense and mosquito coils indoors', detail: 'Both release fine smoke. Use bed nets or window mesh instead of coils, and light incense briefly near an open window.', cost: 'low' });
  if (p.home.smoking) indoor.push({ title: 'Keep smoking outside, away from doors and windows', detail: 'Second-hand smoke lingers indoors for hours and affects children and older adults most.', cost: 'free' });
  if (p.home.purifier) indoor.push({ title: 'Run the purifier where people sleep', detail: 'Doors closed, on high during the most polluted hours, and change the filter on schedule. Purifiers remove particles, not gases like nitrogen dioxide.', cost: 'free' });
  else if (p.budget === 'flexible') {
    indoor.push({ title: 'Consider a HEPA air purifier for the main bedroom', detail: 'Pick one whose clean-air delivery rate (CADR) suits the room size, and put it where the most sensitive person sleeps.', cost: 'higher' });
    tradeoffs.push({ choice: 'Buying a HEPA purifier', gain: 'Cleaner air in one closed room, most useful at night and in the most polluted hours.', cost: 'The purchase price, filter replacements and electricity; it does not remove gases.' });
  } else indoor.push({ title: 'Make one room the clean room', detail: 'Keep the bedroom door and windows shut in the most polluted hours, close obvious gaps, and keep cooking smoke, incense and smoking away from it.', cost: 'free' });
  indoor.push({ title: 'Wet-mop floors and damp-dust surfaces', detail: 'Dry sweeping throws settled dust back into the air.', cost: 'free' });

  tradeoffs.push({ choice: 'Keeping windows shut when outdoor air is worse', gain: 'Less outdoor smoke and dust drifting in.', cost: 'Cooking fumes and humidity build up, so run the exhaust or open the kitchen window while cooking.' });
  if (moved.length) impact.unshift(`Moves ${moved.join(' and ')} out of the more polluted hours in the model forecast.`);
  impact.push("We don't put a number on how much less pollution you'll breathe: that depends on your routes, home and habits, which a city-scale model can't see.");

  const headline = !f || !best || !worst
    ? `${p.city.name}: the public forecast is unavailable right now, so this plan uses general guidance only.`
    : flat
      ? `${p.city.name}: the model forecasts fairly steady PM2.5 (${range(best.pm25, worst.pm25)}) over the next 24 hours, so routes and home habits matter more than timing.`
      : `${p.city.name}: the model forecasts the cleanest air around ${when(best)} (${ug(best.pm25)}) and the most polluted around ${when(worst)} (${ug(worst.pm25)}) in the next 24 hours.`;

  return {
    headline,
    routine: routine.sort((a, b) => (a.time ?? '99').localeCompare(b.time ?? '99')),
    indoor, tradeoffs, impact,
    caveats: [
      'General guidance, not medical advice. It cannot promise any health outcome.',
      f ? 'Forecast values come from a global model on a coarse grid (tens of kilometres). A busy junction, construction or waste burning near you can be much worse.' : 'No forecast could be fetched, so timings are general guidance, not data-driven.',
      'No ground-station readings are used and no official air-quality index is calculated; the evidence panel explains why.',
    ],
  };
}

/* ───────── Optional GenAI refinement (server-side only) ───────── */
export const SYSTEM_PROMPT = `You write one-day clean-air plans for families in Indian cities.
You receive JSON: a coarse, non-identifying household summary, their routine, public evidence (a CAMS model forecast via Open-Meteo: model estimates, not measurements), and a draft plan from a rule engine.
Rewrite the draft so it is clearer and more specific to this household, in the same JSON structure. Keep every useful action from the draft.
Rules:
- Use only numbers that appear in the evidence or the household routine. Never invent pollutant values, station readings, prices or durations of benefit.
- Never express a reduction in exposure or a health benefit as a number or percentage; describe it in words.
- Do not mention AQI or any index value. Call forecast values "model forecast", never measurements or observations.
- No diagnoses, cures or guarantees. For health conditions, defer to the person's doctor.
- Plain, warm language for a busy parent: short sentences, no jargon, Indian context (LPG, PNG, autos, metro).
- Each routine item's time must come from the routine or the evidence hours (HH:MM), or be null for all-day advice.`;

/**
 * What the model sees: counts, times, modes and yes/no flags. No names, addresses, coordinates or free text.
 * @param {PlanInput} p @param {Evidence} ev @param {Plan} draft
 */
export function promptContext(p, ev, draft) {
  const f = ev.forecast.status === 'ok' ? ev.forecast : null;
  return {
    city: p.city.name,
    household: { adults: p.household.adults, children: p.household.children, olderAdults: p.household.elderly, healthSensitiveMember: p.household.sensitive },
    routine: { commute: p.commute, schoolRun: p.school, outdoorExercise: p.exercise },
    home: p.home, budget: p.budget,
    evidence: f
      ? { kind: 'model forecast, not a measurement', source: f.source, validAt: f.validAt, currentPm25: f.current.pm25, currentPm10: f.current.pm10, mean24hPm25: f.mean24, next24hPm25: f.hours.map((x) => [x.time, x.pm25]) }
      : { kind: 'unavailable' },
    stationObservations: 'unavailable',
    draft,
  };
}

const LIMITS = [5, 15, 40, 45, 60, 100]; // WHO 2021 and India NAAQS PM limits a plan may cite (µg/m³)
/**
 * Grounding and safety checks a model-written plan must pass. Returns the problems found (empty = OK).
 * @param {Plan} plan @param {Evidence} ev @param {Plan} [draft] @returns {string[]}
 */
export function checkPlan(plan, ev, draft) {
  const text = JSON.stringify(plan);
  /** @type {string[]} */
  const issues = [];
  if (/\d\s*(%|per ?cent)/i.test(text)) issues.push('it quantified a reduction');
  if (/guarantee|\bcures?\b|\bprevents? (asthma|disease|illness|attacks?)|completely safe|100% safe/i.test(text)) issues.push('it made a medical promise');
  if (/\bAQI\b/i.test(text)) issues.push('it mentioned an AQI');
  const f = ev.forecast.status === 'ok' ? ev.forecast : null;
  const known = f ? [f.mean24, ...Object.values(f.current), ...f.hours.flatMap((h) => [h.pm25, h.pm10])].filter((v) => v !== null) : [];
  const concentration = /(\d+(?:\.\d+)?)(?:\s*[–-]\s*(\d+(?:\.\d+)?))?\s*[µμu]g\s*\/\s*m(?:³|3)/g;
  const draftValues = new Set();
  if (draft) for (const match of JSON.stringify(draft).matchAll(concentration)) {
    for (const number of match.slice(1)) if (number !== undefined) draftValues.add(Number(number));
  }
  for (const m of text.matchAll(concentration)) {
    const bad = [m[1], m[2]].filter((s) => s !== undefined).map(Number).find((v) => !draftValues.has(v) && !LIMITS.includes(v) && !known.some((k) => Math.abs(k - v) <= 1));
    if (bad !== undefined) { issues.push(`it cited ${bad} µg/m³, which is not in the evidence`); break; }
  }
  return issues;
}

/** @typedef {Pick<Anthropic['messages'], 'parse'>} Messages */
/**
 * @param {PlanInput} p @param {Evidence} ev @param {Plan} draft @param {Messages} messages @param {string} model
 * @returns {Promise<{ plan: Plan } | { error: string }>}
 */
export async function aiPlan(p, ev, draft, messages, model) {
  try {
    const res = await messages.parse({
      model,
      max_tokens: 16000,
      output_config: { effort: 'low', format: zodOutputFormat(PlanSchema) }, // low effort: a grounded rewrite, and the UI is waiting
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: JSON.stringify(promptContext(p, ev, draft)) }],
    });
    if (res.stop_reason === 'refusal') return { error: 'the model declined the request' };
    if (res.stop_reason === 'max_tokens') return { error: 'the reply was cut off' };
    if (!res.parsed_output) return { error: 'the reply did not match the plan schema' };
    const issues = checkPlan(res.parsed_output, ev, draft);
    return issues.length ? { error: `it failed a safety check (${issues[0]})` } : { plan: res.parsed_output };
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return { error: 'the AI key was rejected' };
    if (e instanceof Anthropic.RateLimitError) return { error: 'the AI service is rate-limiting requests' };
    if (e instanceof Anthropic.APIConnectionError) return { error: 'the AI service could not be reached in time' };
    if (e instanceof Anthropic.APIError) return { error: `the AI service returned an error (${e.status})` };
    return { error: 'the reply could not be read as a valid plan' };
  }
}

/* ───────── HTTP ───────── */
/** @param {string} k */
const env = (k) => process.env[k]?.trim() || undefined;
/** @param {unknown} body */
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

/**
 * Optional anonymous usage count (supabase/migrations). Off unless both env vars are set; never fails the request.
 * @param {{ city: string, engine: 'ai' | 'rules', forecast: 'ok' | 'unavailable', demo: boolean }} row
 */
async function logEvent(row) {
  const url = env('SUPABASE_URL'), key = env('SUPABASE_ANON_KEY');
  if (!url || !key) return;
  try {
    await fetch(`${url}/rest/v1/plan_events`, { method: 'POST', headers: { apikey: key, 'content-type': 'application/json', prefer: 'return=minimal' }, body: JSON.stringify(row), signal: AbortSignal.timeout(1500) });
  } catch { /* usage counts are best-effort */ }
}

/** @param {Request} request @returns {Promise<Response>} */
export async function POST(request) {
  /** @type {PlanInput} */
  let input;
  try {
    const raw = await request.text();
    if (raw.length > 4000) return json({ error: 'That request is too large.' }, 413);
    const parsed = PlanInputSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return json({ error: `Please check the form (${parsed.error.issues[0]?.path.join(' › ') || 'input'}).` }, 400);
    input = parsed.data;
  } catch {
    return json({ error: 'The request was not valid JSON.' }, 400);
  }

  const evidence = await getEvidence(input.city);
  const draft = rulesPlan(input, evidence);
  const key = env('ANTHROPIC_API_KEY'), model = env('ANTHROPIC_MODEL') ?? 'claude-opus-5-5';
  /** @type {Pick<PlanResponse, 'engine' | 'engineNote' | 'model' | 'plan'>} */
  let res = { engine: 'rules', engineNote: 'Rule-based planner: no AI key is configured on the server.', model: null, plan: draft };
  if (key) {
    const ai = await aiPlan(input, evidence, draft, new Anthropic({ apiKey: key, timeout: 20_000, maxRetries: 1 }).messages, model);
    if ('plan' in ai) res = { engine: 'ai', engineNote: `Written by Claude (${model}) from the evidence below, then checked against the plan schema and safety rules.`, model, plan: ai.plan };
    else {
      console.warn(`plan: AI draft not used: ${ai.error}`); // no household data or secrets in logs
      res.engineNote = `Rule-based planner: the AI draft was not used because ${ai.error}.`;
    }
  }
  await logEvent({ city: input.city.name, engine: res.engine, forecast: evidence.forecast.status, demo: input.demo });
  /** @type {PlanResponse} */
  const body = { ...res, demoInput: input.demo, city: input.city.name, generatedAt: new Date().toISOString(), evidence };
  return json(body);
}
