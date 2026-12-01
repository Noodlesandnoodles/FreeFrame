// FreeFrame check: Free My TV's engine inside CleanFrame's home, against faked TMDB and Open-Meteo answers.
// Needs `npm run dev:public` running (port 4795) and a config.js with a TMDB key (any text: the APIs are faked).
// CHROME=/path/to/chrome to use an installed Chrome instead of Playwright's.
import { chromium } from 'playwright';
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const errors = []; page.on('pageerror', e => errors.push(e.message));
const providers = [{provider_id: 8, provider_name: 'Netflix'}, {provider_id: 337, provider_name: 'Disney Plus'}, {provider_id: 9, provider_name: 'Amazon Prime Video'}];
const titles = ['Silver Tide','Paper Moon','Eastbound','The Long Field','Night Market','Orchard','Blue Hour','Crosswind'];
const tmdbHits = [];
await page.route('https://api.tmdb.org/**', route => {
  const u = new URL(route.request().url()); tmdbHits.push(u.pathname);
  let body;
  if (u.pathname.includes('/watch/providers/')) body = { results: providers };
  else if (/trending|discover/.test(u.pathname)) {
    const kind = /\/tv/.test(u.pathname) ? 'tv' : 'movie', base = kind === 'tv' ? 100 : 200;
    body = { results: titles.map((t, i) => ({ id: base + i, [kind === 'tv' ? 'name' : 'title']: t + (kind === 'tv' ? ' (Series)' : ''), backdrop_path: '/b' + i + '.jpg', genre_ids: [18] })) };
  } else {
    const kind = u.pathname.split('/')[2], i = +u.pathname.split('/')[3] % 100;
    const p = providers[i % 3];
    body = { genres: [{ name: 'Drama' }], runtime: 104, number_of_seasons: 2, images: { backdrops: [] }, original_language: 'en',
      [kind === 'tv' ? 'name' : 'title']: titles[i] + (kind === 'tv' ? ' (Series)' : ''),
      'watch/providers': { results: { US: { flatrate: [p] } } } };
  }
  route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
});
await page.route('https://image.tmdb.org/**', route => route.fulfill({ status: 200, contentType: 'image/svg+xml',
  body: '<svg xmlns="http://www.w3.org/2000/svg" width="780" height="439"><defs><linearGradient id="g" x2="1" y2="1"><stop offset="0" stop-color="#7a5c3c"/><stop offset="1" stop-color="#1b2a33"/></linearGradient></defs><rect width="780" height="439" fill="url(#g)"/></svg>' }));
await page.route('**/api.open-meteo.com/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
  utc_offset_seconds: -21600, current: { temperature_2m: 11.4, weather_code: 3, is_day: 1 },
  daily: { time: ['2026-11-30'], temperature_2m_max: [14.2], temperature_2m_min: [3.1], sunrise: ['2026-11-30T07:15'], sunset: ['2026-11-30T17:22'], weather_code: [3], uv_index_max: [3] } }) }));
await page.route('**/air-quality-api.open-meteo.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
await page.addInitScript(() => { try { localStorage.clear(); } catch (e) {} });
await page.goto('http://localhost:4795/home/');
await page.waitForFunction(() => window.ShoreQA && window.ShoreQA.ready());
await page.waitForFunction(() => window.FreeFrame.count() > 0, null, { timeout: 15000 }).catch(() => errors.push('no picks'));
await page.waitForTimeout(800);
for (const k of ['up', 'right']) await page.evaluate(k => window.ShoreQA.nav(k), k);
await page.waitForTimeout(400);
const info = await page.evaluate(() => ({ count: FreeFrame.count(), weather: FreeFrame.weather(), picks: Data.showcase().filter(p => p.app).map(p => p.title + ' [' + p.app + ']') }));
console.log(JSON.stringify(info, null, 1));
// OK on the focused pick: the browser stand-in "launches" and reports success.
await page.evaluate(() => window.ShoreQA.nav('ok'));
const where = await page.evaluate(() => window.ShoreQA.where());
const fail = [];
if (info.count < 1) fail.push('no picks in the row');
if (!info.weather || !/°/.test(info.weather.temp)) fail.push('no weather in the caption');
if (where.zone !== 'picks') fail.push('focus left the picks row: ' + where.zone);
if (errors.length) fail.push('page errors: ' + errors.join(' | '));
if (fail.length) { console.error('FAIL\n- ' + fail.join('\n- ')); process.exit(1); }
console.log('FreeFrame engine, weather, picks and focus: ok (' + tmdbHits.length + ' TMDB requests).');
await browser.close();
