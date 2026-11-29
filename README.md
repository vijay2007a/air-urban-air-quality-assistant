# Air — Urban Air Quality Assistant

PromptWars Main Challenge 06. Air turns a family's daily routine and the current public air-quality forecast into a low-emission day plan for Indian cities: when to travel, exercise and air out the home, which indoor steps fit the budget, and what each choice trades off.

## The journey (2 minutes)

1. `npm install && npm run dev`, then open <http://localhost:5173/plan> (or Home → **Plan my family's day**).
2. Click **Try the Chennai example**. The result is labelled *Demo input*. Or pick any of 54 cities and enter your own household, commute, school run, exercise time, cooking fuel and budget.
3. You get a timed low-emission routine, indoor-air steps tagged by cost, tradeoffs in plain words, and what changes, with the public evidence and its timestamps shown alongside.

## Architecture

```
Browser: React 19 + Vite (src/pages/Plan.tsx)     Server: api/plan.js (Vercel Function, Node)
  form ── POST /api/plan ───────────────────────▶ 1. validate (zod, ≤ 4 KB, India bounding box)
                                                 2. evidence: Open-Meteo CAMS forecast (keyless, 6 s timeout,
                                                    15 min cache, coordinates rounded to 0.1°)
                                                 3. deterministic rule engine → draft plan
                                                 4. if ANTHROPIC_API_KEY: Claude rewrites the draft →
                                                    schema + safety checks pass? use it : keep the draft
                                                 5. optional anonymous count → Supabase (insert-only)
  ◀── plan + evidence + engine label ────────────
```

- `api/plan.js` holds the whole server path. It is plain JavaScript with JSDoc types (`// @ts-check`, type-checked by `npm run build`), so Vercel can run it without compiling TypeScript. This project uses TypeScript 7, which no longer exposes the compiler API that Vercel's Node builder has relied on.
- `vite.config.ts` mounts the same handler under `vite dev` and `vite preview`, so local runs use the real server path, not a mock.
- The existing map, analytics, forecast and alerts pages are unchanged.

## Data and its limits

| Shown as | Source | What it means |
|---|---|---|
| **Model forecast** | CAMS global model (Copernicus) via Open-Meteo, CC BY 4.0 | PM2.5 and PM10 for the next 24 hours, shown with "valid for" and "fetched" times in IST. These are model estimates on a coarse grid, so they can miss local hotspots such as a busy junction or waste burning. |
| **Station observation** | Not connected | Always shown as *Unavailable*. No CPCB or OpenAQ feed is connected (both need keys), and the slot is never filled with model or sample values. |
| **Indian AQI (CPCB)** | Not computed | CPCB's AQI needs 24-hour station averages for at least three pollutants, including PM2.5 or PM10. The app doesn't compute it from a model or relabel a US or EU AQI as Indian AQI. |

- If the forecast can't be fetched, the plan says so and gives general guidance. No sample numbers are substituted.
- Impacts are either derived from your inputs ("about 24 km less two-wheeler travel each day you switch") or qualitative. There are no exposure-reduction percentages and no medical claims.
- Other pages still show the original illustrative sample data, labelled *Sample* in the UI.

## GenAI: prompt, validation and fallback

- **Enable:** set `ANTHROPIC_API_KEY` on the server. `ANTHROPIC_MODEL` is optional (default `claude-opus-5-5`). Requests use the official SDK's `messages.parse` with `zodOutputFormat(PlanSchema)` structured output, effort `low`, a 20 s timeout and 1 retry.
- **What the model sees:** city name, member counts, a yes/no health-sensitivity flag, commute, school and exercise times and modes, cooking fuel, yes/no home flags, budget, the forecast numbers, and the rule engine's draft. It never sees names, addresses, coordinates, IPs or free text.
- **Validation:** the reply must parse against the same Zod schema the rule engine uses. `checkPlan` then rejects percentages, medical promises, any mention of AQI, and any µg/m³ figure that isn't in the evidence or a WHO/NAAQS limit.
- **Fallback:** if there is no key, or the call hits a timeout, API error, refusal or cut-off, or the reply fails a check, the rule-based plan is used and the UI shows why. Every result is labelled *AI plan · validated* or *Rule-based plan*.
- **Status:** the AI path is unit-tested with a mocked client. **Live generation has not been verified**, because no key was available.

<details><summary>System prompt (<code>SYSTEM_PROMPT</code> in api/plan.js)</summary>

```
You write one-day clean-air plans for families in Indian cities.
You receive JSON: a coarse, non-identifying household summary, their routine, public evidence (a CAMS model forecast via Open-Meteo: model estimates, not measurements), and a draft plan from a rule engine.
Rewrite the draft so it is clearer and more specific to this household, in the same JSON structure. Keep every useful action from the draft.
Rules:
- Use only numbers that appear in the evidence or the household routine. Never invent pollutant values, station readings, prices or durations of benefit.
- Never express a reduction in exposure or a health benefit as a number or percentage; describe it in words.
- Do not mention AQI or any index value. Call forecast values "model forecast", never measurements or observations.
- No diagnoses, cures or guarantees. For health conditions, defer to the person's doctor.
- Plain, warm language for a busy parent: short sentences, no jargon, Indian context (LPG, PNG, autos, metro).
- Each routine item's time must come from the routine or the evidence hours (HH:MM), or be null for all-day advice.
```
</details>

## Privacy and security

- **Nothing is stored by default.** Inputs are used once and discarded. The page doesn't write them to browser storage, and logs contain no household data or secrets.
- **Secrets stay on the server.** They are never prefixed with `VITE_`. The production bundle was checked: it contains no SDK, key name or prompt text.
- **Optional Supabase counts.** `supabase/migrations/20261128230000_plan_events.sql` stores anonymous counts only: city name, engine, forecast status, a demo flag, and the hour of the request. RLS is on, `anon` may insert just those four columns, and nothing can be read, updated or deleted through the API. `supabase/rls-check.mjs` checks this on a real Postgres (PGlite): 9/9 pass.
- **Before enabling the AI key publicly,** add a rate limit on `/api/plan` (Vercel Firewall) and a spend limit on the Anthropic account.

## Setup

```bash
npm install
npm run dev                        # http://localhost:5173, API at /api/plan
npm test                           # 17 unit tests: rules, evidence parsing, validation, AI path (mocked), HTTP handler
npm run build && npm run preview   # production bundle with the same API
node e2e/smoke.mjs http://localhost:5173   # UI smoke test, desktop + mobile (needs Edge; npm i --no-save playwright-core)
```

All environment variables are optional. Copy `.env.example` to `.env.local` for local runs.

| Variable | Where | Purpose |
|---|---|---|
| `ANTHROPIC_API_KEY` | server | Turns on the GenAI planner |
| `ANTHROPIC_MODEL` | server | Overrides the model (default `claude-opus-5-5`) |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | server | Anonymous usage counts. Use the anon/publishable key, never the service-role key |
| `VITE_CESIUM_ION_TOKEN`, `VITE_GOOGLE_MAPS_API_KEY` | browser | Optional photoreal 3D tiles (existing feature) |

## Deploy (prepared, not done)

- **Vercel:** `vercel.json` sets the Vite build, SPA rewrites that leave `/api/*` alone, and `maxDuration: 60` for `api/plan.js`. Create a dedicated project, add the server variables for Preview and Production, deploy a preview, then run `e2e/smoke.mjs` against its URL.
- **Supabase:** in a dedicated project, apply the migration (SQL editor or `supabase db push`), then set `SUPABASE_URL` and `SUPABASE_ANON_KEY`.

## Verified so far

- **Passing:** 17/17 unit tests. Type-checked build. The UI smoke test passed 24/24 against both the dev server and the production preview, in Edge at 1440×900 and 390×844. It covered the demo journey, an own-household journey, loading, error, offline and retry states, engine and demo labels, all three evidence states, no horizontal overflow, and no console errors.
- **Not yet verified:** live Claude generation, a Vercel deployment, and a real Supabase project.
