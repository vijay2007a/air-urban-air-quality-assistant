// Smoke test of the family planner journey through the real UI, desktop + mobile (Edge via playwright-core).
// Run: npm i --no-save playwright-core && node e2e/smoke.mjs http://localhost:5173 dev   (needs Microsoft Edge)
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const BASE = process.argv[2] ?? 'http://localhost:5173';
const TAG = process.argv[3] ?? 'dev';
mkdirSync(new URL('./shots/', import.meta.url), { recursive: true });
const out = (n) => fileURLToPath(new URL(`./shots/${TAG}-${n}.png`, import.meta.url));
const results = [];
const check = (name, ok, extra = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  — ${extra}` : ''}`);
const browser = await chromium.launch({ channel: 'msedge', headless: true });

async function open(viewport, mobile) {
  const ctx = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text().slice(0, 160)}`));
  return { ctx, page, errors };
}
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

/* ── Desktop: Home CTA → /plan → one-click demo ── */
{
  const { ctx, page, errors } = await open({ width: 1440, height: 900 }, false);
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
  const cta = page.getByRole('link', { name: /Plan my family's day/ });
  await cta.waitFor({ timeout: 30000 });
  await page.waitForTimeout(3000);
  await page.screenshot({ path: out('desktop-1-home') });
  await cta.click();
  await page.waitForURL('**/plan');
  await page.getByText('Your plan will appear here').waitFor();
  check('desktop: Home CTA opens the planner with an empty state', true);
  await page.screenshot({ path: out('desktop-2-empty') });

  // the server caches the forecast, so slow the reply a little to observe the loading state deterministically
  await page.route('**/api/plan', async (r) => { await new Promise((res) => setTimeout(res, 1500)); await r.continue(); });
  await page.getByRole('button', { name: 'Try the Chennai example' }).first().click();
  const sawLoading = await page.getByText(/Fetching the public forecast for Chennai/).waitFor({ timeout: 4000 }).then(() => true, () => false);
  check('desktop: loading state appears', sawLoading);
  await page.getByTestId('engine').waitFor({ timeout: 30000 });
  await page.unroute('**/api/plan');
  const engine = await page.getByTestId('engine').innerText();
  check('desktop: result labels which engine generated it', /Rule-based plan|AI plan/.test(engine), engine.trim());
  check('desktop: demo input is labelled', await page.getByTestId('demo').isVisible());
  check('desktop: form shows the Chennai example', (await page.getByLabel('City').inputValue()) === 'chennai');
  const ev = await page.getByTestId('evidence').innerText();
  check('desktop: evidence separates model forecast / station / Indian AQI',
    /Model forecast/.test(ev) && /Station observation\s*Unavailable/.test(ev) && /Indian AQI \(CPCB\)\s*Not computed/.test(ev), ev.split('\n')[1]?.trim());
  check('desktop: evidence carries a timestamp', /Valid for .* IST · fetched .* IST|Checked .* IST/.test(ev));
  for (const h of ['Your low-emission day', 'Indoor air steps', 'Tradeoffs, in plain words', 'What changes'])
    check(`desktop: section "${h}"`, await page.getByRole('heading', { name: h }).isVisible());
  const text = await page.locator('main').innerText();
  check('desktop: no percentages or AQI numbers in the plan', !/\d\s*%/.test(text.split('Evidence behind this plan')[1] ?? text) && !/AQI\s*\d/.test(text));
  check('desktop: no horizontal overflow', (await overflow(page)) <= 0);
  await page.screenshot({ path: out('desktop-3-result'), fullPage: true });

  // entry points: assistant dock + account menu
  await page.goto(`${BASE}/analytics`);
  await page.getByRole('button', { name: 'Open AI assistant' }).click();
  await page.getByRole('link', { name: /Plan my family's clean-air day/ }).click();
  await page.waitForURL('**/plan');
  check('desktop: assistant dock links to the planner', true);
  await page.getByRole('button', { name: 'Account menu' }).click();
  check('desktop: account menu links to the planner', await page.getByRole('link', { name: 'Family clean-air plan' }).isVisible());
  check('desktop: no page/console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await ctx.close();
}

/* ── Mobile: own household (not demo), loading, error, retry, offline ── */
{
  const { ctx, page, errors } = await open({ width: 390, height: 844 }, true);
  await page.goto(`${BASE}/plan`, { waitUntil: 'domcontentloaded' });
  await page.getByText('Your plan will appear here').waitFor({ timeout: 30000 });
  check('mobile: no horizontal overflow (empty)', (await overflow(page)) <= 0);
  await page.screenshot({ path: out('mobile-1-form') });

  await page.getByLabel('City').selectOption('delhi');
  await page.getByRole('button', { name: 'Add one: Children' }).click();
  await page.getByLabel('Travel by').selectOption('car');
  await page.getByLabel('Km each way').fill('10');
  await page.getByLabel('Leave home').fill('08:00');
  await page.getByRole('radio', { name: '1 hour' }).click();
  await page.getByRole('switch', { name: /Outdoor walk or exercise/ }).click();
  await page.getByLabel('Usually at').fill('19:00');
  await page.getByRole('switch', { name: /Kitchen chimney/ }).click();

  // error state
  await page.route('**/api/plan', (r) => r.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'Upstream test failure.' }) }));
  await page.getByRole('button', { name: 'Get my plan' }).click();
  await page.getByRole('alert').waitFor({ timeout: 10000 });
  check('mobile: server error shows a readable message', (await page.getByRole('alert').innerText()).includes('Upstream test failure.'));
  await page.screenshot({ path: out('mobile-2-error') });
  await page.unroute('**/api/plan');

  // offline
  await page.route('**/api/plan', (r) => r.abort('internetdisconnected'));
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.getByText(/Could not reach the planner/).waitFor({ timeout: 10000 });
  check('mobile: network failure is explained', true);
  await page.unroute('**/api/plan');

  // slow server → loading state, then real result
  await page.route('**/api/plan', async (r) => { await new Promise((res) => setTimeout(res, 2000)); await r.continue(); });
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.getByText(/Fetching the public forecast for Delhi/).waitFor({ timeout: 5000 });
  await page.screenshot({ path: out('mobile-3-loading') });
  check('mobile: loading state with skeletons', (await page.locator('.skeleton').count()) >= 3);
  await page.getByTestId('engine').waitFor({ timeout: 40000 });
  await page.unroute('**/api/plan');
  check('mobile: own input is NOT labelled as demo', (await page.getByTestId('demo').count()) === 0);
  const plan = await page.locator('main').innerText();
  check('mobile: plan reflects the car commute', /car/i.test(plan) && /20 km/.test(plan), (plan.match(/[^\n]*20 km[^\n]*/) ?? [''])[0].slice(0, 120));
  check('mobile: no horizontal overflow (result)', (await overflow(page)) <= 0);
  await page.screenshot({ path: out('mobile-4-result'), fullPage: true });
  check('mobile: no page/console errors', errors.filter((e) => !/502|ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(e)).length === 0, errors.slice(0, 3).join(' | '));
  await ctx.close();
}

await browser.close();
console.log(results.join('\n'));
console.log(`\n${results.filter((r) => r.startsWith('PASS')).length}/${results.length} passed`);
process.exitCode = results.some((r) => r.startsWith('FAIL')) ? 1 : 0;
