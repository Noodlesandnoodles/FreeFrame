// FreeFrame check: Free My TV's engine inside CleanFrame's home, against faked TMDB and Open-Meteo answers.
// Starts its own preview server. CHROME=/path/to/chrome uses an installed Chrome instead of Playwright's.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 4797, URL_ = 'http://localhost:' + PORT + '/home/';
const server = spawn(process.platform === 'win32' ? 'py' : 'python3', ['scripts/preview.py', '--public-fonts', '--port', String(PORT)], { cwd: root, stdio: 'ignore' });
const fail = [];
const check = (name, ok, detail) => { if (!ok) fail.push(name + (detail ? ': ' + detail : '')); };
let browser;
try {
  await new Promise(r => setTimeout(r, 1500));
  browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME, args: ['--no-sandbox'] } : {});
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const providers = [{ provider_id: 8, provider_name: 'Netflix' }, { provider_id: 337, provider_name: 'Disney Plus' }, { provider_id: 9, provider_name: 'Amazon Prime Video' }];
  const titles = ['Silver Tide', 'Paper Moon', 'Eastbound', 'The Long Field', 'Night Market', 'Orchard', 'Blue Hour', 'Crosswind'];
  const recent = new Date(Date.now() - 20 * 86400000).toISOString().slice(0, 10);
  let tmdb = 0, keyOk = true;
  await page.route('https://api.tmdb.org/**', route => {
    const u = new URL(route.request().url()); tmdb++;
    if (u.searchParams.get('api_key') === 'badkey') { route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }); return; }
    let body;
    if (u.pathname.endsWith('/configuration')) body = { images: {} };
    else if (u.pathname.includes('/watch/providers/')) body = { results: providers };
    else if (/trending|discover/.test(u.pathname)) {
      const kind = /\/tv/.test(u.pathname) ? 'tv' : 'movie', base = kind === 'tv' ? 100 : 200;
      body = { results: titles.map((t, i) => ({ id: base + i, [kind === 'tv' ? 'name' : 'title']: t + (kind === 'tv' ? ' (Series)' : ''), backdrop_path: '/b' + (base + i) + '.jpg', genre_ids: [18] })) };
    } else {
      const kind = u.pathname.split('/')[2], i = +u.pathname.split('/')[3] % 100, p = providers[i % 3];
      body = { genres: [{ name: 'Drama' }], runtime: 104, number_of_seasons: 2, images: { backdrops: [] }, original_language: 'en',
        overview: 'Overview for ' + titles[i] + '.', vote_average: 7.4, [kind === 'tv' ? 'first_air_date' : 'release_date']: i < 4 ? recent : '2019-05-01',
        [kind === 'tv' ? 'name' : 'title']: titles[i] + (kind === 'tv' ? ' (Series)' : ''), 'watch/providers': { results: { US: { flatrate: [p] } } } };
    }
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  // Series posters fail on purpose: those cards must fall back to plain glass.
  await page.route('https://image.tmdb.org/**', route => /b10\d\.jpg/.test(route.request().url()) ? route.fulfill({ status: 404, body: '' })
    : route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="780" height="439"><rect width="780" height="439" fill="#5a4a3c"/></svg>' }));
  const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
  const HOURS = [...Array(40)].map((_, i) => i);
  await page.route('**/api.open-meteo.com/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
    utc_offset_seconds: 0, current: { temperature_2m: 11.4, weather_code: 3, is_day: 1 },
    hourly: { time: HOURS.map(i => new Date(midnight.getTime() + i * 3600000).toISOString().slice(0, 13) + ':00'),
      temperature_2m: HOURS.map(i => 5 + (i % 12)), weather_code: HOURS.map(i => [0, 2, 61, 71][i % 4]),
      is_day: HOURS.map(i => (i % 24) >= 7 && (i % 24) <= 18 ? 1 : 0) },
    daily: { time: [0, 1, 2, 3].map(d => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10)), temperature_2m_max: [14, 15, 16, 17], temperature_2m_min: [3, 4, 5, 6],
      sunrise: [0, 1, 2, 3].map(() => new Date().toISOString().slice(0, 11) + '07:15'), sunset: [0, 1, 2, 3].map(() => new Date().toISOString().slice(0, 11) + '17:22'), weather_code: [3, 1, 2, 61], uv_index_max: [3, 3, 3, 3] } }) }));
  await page.route('**/air-quality-api.open-meteo.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('**/geocoding-api.open-meteo.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ results: [
    { name: 'Plano', admin1: 'Texas', country: 'United States', latitude: 33.0198, longitude: -96.6989 }, { name: 'Plano', admin1: 'Illinois', country: 'United States', latitude: 41.66, longitude: -88.54 }] }) }));
  await page.addInitScript(() => { try { if (!sessionStorage.seen) { localStorage.clear(); sessionStorage.seen = '1'; } } catch (e) {} });

  const nav = async (...keys) => { for (const k of keys) await page.evaluate(k => window.ShoreQA.nav(k), k); await page.waitForTimeout(120); };
  const state = () => page.evaluate(() => window.FreeFrame.state());
  const zone = () => page.evaluate(() => window.ShoreQA.where().zone);
  const toast = () => page.evaluate(() => { const t = document.getElementById('pkToast'); return /is-on/.test(t.className) ? t.textContent : ''; });
  /** Focus a Settings row by its label. Counting arrow presses breaks every time a setting is added. */
  const goSetting = async label => {
    if (!await goTab('settings')) return false;
    let s = await state();
    for (let i = 0; i < 6 && s.level !== 'cards'; i++) { await nav('down'); s = await state(); }
    if (s.level !== 'cards') return false;
    const focused = () => page.evaluate(() => {
      const c = document.querySelector('#picksTrack .pk-card.is-focus .pk-k');
      return c ? c.textContent : null;
    });
    for (let i = 0; i < 30; i++) await nav('left');
    for (let i = 0; i < 30; i++) {
      if (await focused() === label) return true;
      await nav('right');
    }
    return false;
  };
  const goTab = async id => { let s = await state(); while (s.level !== 'tabs') { await nav('up'); s = await state(); }
    for (let i = 0; i < 12 && s.tab !== id; i++) { await nav(s.tabs.indexOf(id) > s.tabs.indexOf(s.tab) ? 'right' : 'left'); s = await state(); } return s.tab === id; };

  await page.goto(URL_);
  await page.waitForFunction(() => window.ShoreQA && window.ShoreQA.ready());

  // 1. No key in this build: only Settings; type one on the TV.
  let s = await state();
  check('without a key there are no pick tabs', !s.tabs.includes('trending'), s.tabs.join(','));
  await nav('up'); check('Up from the dock enters the shelf', await zone() === 'picks');
  check('Settings tab is reachable', await goTab('settings'));
  await nav('down', 'ok'); s = await state(); check('TMDB key card opens text entry', s.modal === 'input', s.modal);
  await page.waitForTimeout(150); await page.fill('#ffInput', 'badkey'); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
  check('a rejected key is refused', (await state()).modal === 'input' && /didn.t accept/.test(await page.textContent('#ffStatus')));
  await nav('ok'); await page.waitForTimeout(100); await page.fill('#ffInput', 'goodkey'); await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.FreeFrame.state().tabs.includes('trending'), null, { timeout: 15000 }).catch(() => {});
  s = await state(); check('a typed key brings the picks', s.tabs.includes('trending') && s.modal === '', s.tabs.join(','));

  // 2. City search and units.
  await goTab('settings'); await nav('down', 'right', 'ok'); await page.waitForTimeout(150);
  await page.fill('#ffInput', 'Plano'); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
  check('city search lists matches', (await state()).modal === 'choose');
  await nav('ok'); await page.waitForTimeout(300);
  check('city is saved', /Plano/.test(await page.evaluate(() => window.Prefs.city())) && /Plano, Texas/.test(await toast()));
  const before = await page.evaluate(() => window.FreeFrame.weather().temp);
  await nav('right', 'ok', 'ok'); const after = await page.evaluate(() => window.FreeFrame.weather().temp);
  check('temperature unit changes on the TV', before !== after, before + ' → ' + after);

  // 3. Tabs, the detail card, My List, Recent.
  await page.waitForFunction(() => window.FreeFrame.state().tabs.includes('new'), null, { timeout: 15000 }).catch(() => {});
  s = await state();
  for (const t of ['trending', 'movies', 'series', 'new', 'weather', 'settings']) check('tab ' + t, s.tabs.includes(t), s.tabs.join(','));
  check('a tab per service', s.tabs.filter(t => t.startsWith('svc-')).length >= 2, s.tabs.join(','));
  await goTab('trending'); await nav('down', 'ok'); s = await state(); check('OK on a pick opens its detail card', s.modal === 'detail');
  check('detail card shows the overview', /Overview for/.test(await page.textContent('.ff-over')));
  await nav('right', 'ok'); check('Add to My List', (await state()).list === 1);
  await nav('left', 'ok'); s = await state(); check('Open closes the card and records Recent', s.modal === '' && s.recent === 1, JSON.stringify(s));
  check('My List and Recent tabs appear', s.tabs.includes('list') && s.tabs.includes('recent'));
  await goTab('series'); await page.waitForTimeout(400);
  check('a failed poster falls back', await page.evaluate(() => document.querySelectorAll('#picksTrack .no-img').length) >= 1);
  await goTab('weather'); await nav('down');
  check('weather tab has hours, sun and days', await page.evaluate(() => document.querySelectorAll('#picksTrack .pk-info').length) >= 4);

  // 4. Leaving: Back from the shelf goes to the dock without counting; Back x5 on the dock opens Samsung Home.
  await nav('back'); check('Back from the shelf returns to the dock', await zone() === 'apps' && !(await toast()));
  await nav('back', 'back', 'back'); check('countdown after 3', /2 more times/.test(await toast()), await toast());
  await nav('right'); await nav('back'); check('another key restarts the count', /4 more times/.test(await toast()), await toast());
  await nav('back', 'back', 'back', 'back');
  check('fifth Back asks for Samsung Home', await page.evaluate(() => window.ShoreQA.where().view) === 'message');
  await nav('back');

  // 5. Screensaver and dimming.
  await page.evaluate(() => window.FreeFrame.idle()); check('screensaver shows', (await state()).saver);
  const z = await zone(); await nav('up'); check('first key only wakes it', !(await state()).saver && await zone() === z);
  check('the dimming row is reachable by name', await goSetting('Night dimming'));
  const dim = async () => { await nav('ok'); return (await state()).dim; };
  const seen = [await dim(), await dim(), await dim()];
  check('night dimming switches on and off', seen.includes(true) && seen.includes(false), seen.join(','));

  // 6. Picture frame: the Art Mode button, mats, next picture, and as the screensaver. AirPlay help.
  await nav('back'); await nav('up', 'up', 'up'); check('controls reached', await zone() === 'util', await zone());
  await nav('left', 'left', 'ok'); await page.waitForTimeout(500);
  s = await state(); check('Art Mode opens the picture frame', !!s.frame && !s.frame.saver && s.frame.count > 0, JSON.stringify(s.frame));
  check('white border is 2 inches on an 85-inch TV (52px of 1920)', s.frame.mat === 'white' && s.frame.border === 52, JSON.stringify(s.frame));
  check('the border is pure white and the picture fills the rest', await page.evaluate(() => { const f = document.querySelector('.ff-frame'), i = document.querySelector('.ff-pic.is-on') || document.querySelector('.ff-pic');
    return getComputedStyle(f).backgroundColor === 'rgb(255, 255, 255)' && i.style.left === '52px' && i.style.top === '52px' && i.style.width === '1816px' && i.style.height === '976px'; }));
  check('a picture is showing', await page.evaluate(() => { const i = document.querySelector('.ff-pic.is-on'); return !!i && i.naturalWidth > 0; }));
  const at = s.frame.i; await nav('right'); await page.waitForTimeout(400); check('Right shows the next picture', (await state()).frame.i !== at || s.frame.count === 1);
  const mat = s.frame.mat; await nav('up'); check('Up changes the mat', (await state()).frame.mat !== mat);
  await nav('back'); s = await state(); check('Back closes the frame', !s.frame && await zone() === 'util');
  await page.evaluate(() => window.FreeFrame.idle()); await page.waitForTimeout(300);
  s = await state(); check('idle shows the frame as screensaver', s.saver && !!s.frame && s.frame.saver, JSON.stringify(s.frame));
  await nav('ok'); s = await state(); check('a key wakes it', !s.saver && !s.frame);
  await nav('down');
  check('the AirPlay row is reachable by name', await goSetting('iPhone / AirPlay'));
  await nav('ok'); s = await state(); check('AirPlay help opens', s.modal === 'help' && /AirPlay/.test(await page.textContent('.ff-help')), s.modal);
  await nav('back');

  // 7. iCloud shared album: the 330 partition redirect, resilient size matching, and clear errors.
  const CORS = { 'access-control-allow-origin': '*' };
  const ALBUM = 'B0GWxxxTESTxx';
  const STREAM = { photos: [
    { photoGuid: 'G1', caption: 'Beach day', dateCreated: '2025-07-14T10:00:00Z', derivatives: {
      342: { checksum: 'c1a', width: '342' }, 1366: { checksum: 'c1b', width: '1366' }, 2048: { checksum: 'c1c', width: '2048' } } },
    { photoGuid: 'G2', caption: '', dateCreated: '2024-12-25T09:30:00Z', derivatives: { 1366: { checksum: 'c2b', width: '1366' } } },
    { photoGuid: 'G3', caption: 'no derivatives', derivatives: {} } ], streamCtag: 'ctag1' };
  // Deliberately NOT the sizes the code would have picked: a photo must survive iCloud returning another size.
  const ASSETS = { items: {
    c1c: { url_location: 'cvws.icloud-content.com', url_path: '/B/one.jpg' },
    c2b: { url_location: 'cvws.icloud-content.com', url_path: '/B/two.jpg' } } };
  const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  let partitionsTried = 0;
  await page.route('https://*-sharedstreams.icloud.com/**', async r => {
    const u = new URL(r.request().url());
    const json = (status, body) => r.fulfill({ status, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!u.hostname.startsWith('p52')) { partitionsTried++; return json(330, { 'X-Apple-MMe-Host': 'p52-sharedstreams.icloud.com' }); }
    if (!u.pathname.startsWith('/' + ALBUM + '/')) return json(400, { error: 'bad token' });
    return json(200, u.pathname.endsWith('/webstream') ? STREAM : ASSETS);
  });
  await page.route('https://cvws.icloud-content.com/**', r => r.fulfill({ status: 200, headers: CORS, contentType: 'image/png', body: PIXEL }));

  check('a link that is not an album is refused', await page.evaluate(() => window.Album.set('hello there')) === false);
  await page.evaluate(() => window.Album.set('https://www.icloud.com/sharedalbum/#B0GWxxxTESTxx'));
  await page.waitForFunction(() => window.Album.status().state !== 'loading', null, { timeout: 15000 }).catch(() => {});
  const album = await page.evaluate(() => ({ status: window.Album.status(), photos: window.Album.photos() }));
  check('the 330 partition redirect is followed', partitionsTried > 0, partitionsTried);
  check('both usable photos arrive, whatever size iCloud returns', album.status.state === 'ok' && album.photos.length === 2, JSON.stringify(album.status));
  check('captions and dates are read', album.photos[0] && album.photos[0].title === 'Beach day' && album.photos[0].year === 'July 2025', JSON.stringify(album.photos[0]));
  check('album photos join the frame', (await page.evaluate(() => { const s = window.FreeFrame.state(); return s.frame ? s.frame.count : (window.FreeFrame.frame(), window.FreeFrame.state().frame.count); })) >= 2);
  const clock = await page.evaluate(() => {
    const f = document.querySelector('.ff-face'), r = f.getBoundingClientRect();
    return { on: /is-on/.test(f.className), left: Math.round(r.left), top: Math.round(r.top),
      digital: document.querySelector('.ff-digital').textContent, under: document.querySelector('.ff-under').textContent,
      hour: document.querySelector('.ff-hour').getAttribute('transform') };
  });
  check('a big analog clock sits in the top-left of the frame', clock.on && clock.left < 300 && clock.top < 300, JSON.stringify(clock));
  check('its hands are set', /rotate\([\d.]+ 100 100\)/.test(clock.hour || ''), clock.hour);
  check('the time reads under the clock face', /\d/.test(clock.digital || ''), clock.digital);
  check('the weather reads under the time', /\u00b0/.test(clock.under || ''), clock.under);
  const ticked = await page.evaluate(async () => {
    const was = document.querySelector('.ff-sec').getAttribute('transform');
    await new Promise(r => setTimeout(r, 2100));
    return was !== document.querySelector('.ff-sec').getAttribute('transform');
  });
  check('the second hand moves', ticked);
  await nav('back');
  const bad = await page.evaluate(async () => { window.Album.set('https://www.icloud.com/sharedalbum/#B0WRONGTOKENX'); await new Promise(r => setTimeout(r, 2500)); return window.Album.status(); });
  check('a rejected album explains itself, naming the step and status',
    bad.state === 'error' && /step 1/.test(bad.message) && /\b(400|403|404)\b/.test(bad.message), JSON.stringify(bad));
  await page.evaluate(() => window.Album.set(''));

  // 8. Forecast panel: today's three parts, then the next three days, bottom-right of the frame.
  await page.evaluate(() => { const s = window.FreeFrame.state(); if (!s.frame) window.FreeFrame.frame(); });
  await page.waitForTimeout(600);
  const wx = await page.evaluate(() => {
    const n = document.querySelector('.ff-wx'), r = n.getBoundingClientRect();
    const cells = [...n.querySelectorAll('.wx-cell')].map(c => ({
      when: c.querySelector('.wx-when').textContent,
      icon: c.querySelector('.wx-ico') ? c.querySelector('.wx-ico').innerHTML.slice(0, 40) : '',
      temp: (c.querySelector('.wx-temp') || {}).textContent || '' }));
    return { on: /is-on/.test(n.className), right: Math.round(window.innerWidth - r.right), bottom: Math.round(window.innerHeight - r.bottom), cells };
  });
  check('the forecast sits bottom-right of the frame', wx.on && wx.right < 320 && wx.bottom < 320, JSON.stringify({ r: wx.right, b: wx.bottom }));
  check('six cells: three today, three days ahead', wx.cells.length === 6, wx.cells.length);
  check('today is labelled morning, afternoon and evening',
    wx.cells.slice(0, 3).map(c => c.when).join(',') === 'Morning,Afternoon,Evening', wx.cells.slice(0, 3).map(c => c.when).join(','));
  check('each of today\u2019s parts has an icon and a temperature',
    wx.cells.slice(0, 3).every(c => c.icon && /\u00b0/.test(c.temp)), JSON.stringify(wx.cells.slice(0, 3)));
  check('the next three days are named by weekday', wx.cells.slice(3).every(c => /^(SU|MO|TU|WE|TH|FR|SA)$/.test(c.when)), wx.cells.slice(3).map(c => c.when).join(','));
  check('each day shows a high and a low', wx.cells.slice(3).every(c => (c.temp.match(/\u00b0/g) || []).length === 2), JSON.stringify(wx.cells.slice(3)));
  check('icons differ with the conditions', new Set(wx.cells.map(c => c.icon)).size > 1, new Set(wx.cells.map(c => c.icon)).size);

  // 9. Typing on the TV: the on-screen keyboard shrinks the viewport, so the box must grow and move up.
  // The picture frame takes every key while it is open, so close it before driving the menus.
  if ((await state()).frame) { await nav('back'); await page.waitForTimeout(250); }
  check('the album row opens a typing box', await goSetting('iPhone album'));
  await nav('ok'); await page.waitForTimeout(250);
  const typing = async () => page.evaluate(() => {
    const n = document.getElementById('ffInput');
    if (!n) return { missing: true };
    const r = n.getBoundingClientRect();
    return { font: parseFloat(getComputedStyle(n).fontSize), onScreen: Math.round(r.height), top: Math.round(r.top),
      ime: /ime/.test(document.querySelector('.ff-modal').className) };
  });
  const normal = await typing();
  check('the typing box is legible at full size', !normal.missing && normal.font >= 30, JSON.stringify(normal));
  await page.setViewportSize({ width: 1920, height: 420 });
  await page.waitForTimeout(400);
  const squashed = await typing();
  check('the box grows when the keyboard shrinks the screen', squashed.ime && squashed.font > normal.font, JSON.stringify(squashed));
  check('and moves to the top, clear of the keyboard', squashed.top < normal.top, JSON.stringify({ was: normal.top, now: squashed.top }));
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.waitForTimeout(400);
  check('it goes back to normal when the keyboard closes', !(await typing()).ime);
  await nav('back');

  // 10. Settings stored by an older version must still resolve to a working mode. The module reads its settings
  // once at load, so each value needs a reload to be exercised the way a real TV would.
  const clockAfterReload = async stored => {
    await page.evaluate(v => {
      const all = JSON.parse(localStorage.getItem('freeframe.v1') || '{}');
      all.frameClock = v;
      localStorage.setItem('freeframe.v1', JSON.stringify(all));
    }, stored);
    await page.reload();
    await page.waitForFunction(() => window.ShoreQA && window.ShoreQA.ready());
    await page.evaluate(() => window.FreeFrame.frame());
    await page.waitForTimeout(400);
    return page.evaluate(() => /is-on/.test(document.querySelector('.ff-face').className) ? 'analog'
      : /is-on/.test(document.querySelector('.ff-clock').className) ? 'border' : 'none');
  };
  check('a clock setting stored by 1.6 still shows a clock', await clockAfterReload('time') === 'analog');
  check('a deliberate border choice is kept', await clockAfterReload('border') === 'border');
  check('an unrecognised clock setting falls back rather than hiding it', await clockAfterReload('nonsense') === 'analog');

  // 11. Shuffle: every picture once per pass, a fresh order each pass, no repeat across the join.
  await page.evaluate(() => { if (!window.FreeFrame.state().frame) window.FreeFrame.frame(); });
  await page.waitForTimeout(300);
  const play = await page.evaluate(async () => {
    const n = window.FreeFrame.state().frame.count, seen = [];
    for (let i = 0; i < n * 2; i++) { seen.push(window.FreeFrame.state().frame.i); window.ShoreQA.nav('right'); await new Promise(r => setTimeout(r, 40)); }
    return { n, seen };
  });
  const pass1 = play.seen.slice(0, play.n), pass2 = play.seen.slice(play.n);
  check('every picture shows once before any repeats', new Set(pass1).size === play.n && new Set(pass2).size === play.n, JSON.stringify(play.seen));
  check('the same picture never follows itself', pass1[pass1.length - 1] !== pass2[0], JSON.stringify([pass1[pass1.length - 1], pass2[0]]));
  await nav('back');
  check('the interval row is reachable', await goSetting('Change picture'));
  const every = await page.evaluate(() => {
    const c = document.querySelector('#picksTrack .pk-card.is-focus');
    return c.querySelector('.pk-big').textContent;
  });
  check('pictures change every 45 seconds by default', every === '45 sec', every);
  check('there is an order setting', await goSetting('Picture order'));

  // 12. The screensaver can flip at its own speed, independent of the hand-opened frame.
  check('there is a screensaver speed row', await goSetting('Screensaver speed'));
  const defaultLabel = await page.evaluate(() => document.querySelector('#picksTrack .pk-card.is-focus .pk-big').textContent);
  check('it follows the frame until changed', defaultLabel === 'Same as frame', defaultLabel);
  await nav('ok');
  const changed2 = await page.evaluate(() => document.querySelector('#picksTrack .pk-card.is-focus .pk-big').textContent);
  check('pressing OK gives it a speed of its own', /sec|min/.test(changed2), changed2);
  const intervals = await page.evaluate(() => {
    const seen = {}, real = window.setInterval;
    window.setInterval = function (fn, ms) { seen.ms = ms; return real(fn, ms); };
    if (window.FreeFrame.state().frame) window.FreeFrame.key('back');
    window.FreeFrame.idle(); const saver = seen.ms;
    window.FreeFrame.key('ok');
    window.FreeFrame.frame(); const manual = seen.ms;
    window.setInterval = real;
    window.FreeFrame.key('back');
    return { saver, manual };
  });
  check('the screensaver and the frame run at different speeds', intervals.saver !== intervals.manual, JSON.stringify(intervals));

  // 13. Picture sources: home-screen wallpapers and your own photos by default, paintings only on request.
  check('there is a wallpapers row', await goSetting('Wallpapers in frame'));
  const wallOn = await page.evaluate(() => document.querySelector('#picksTrack .pk-card.is-focus .pk-big').textContent);
  check('wallpapers are used by default', /on/i.test(wallOn), wallOn);
  check('there is a paintings row', await goSetting('Paintings in frame'));
  const paintOff = await page.evaluate(() => document.querySelector('#picksTrack .pk-card.is-focus .pk-big').textContent);
  check('paintings are left out by default', /off/i.test(paintOff), paintOff);
  const withWallpapers = await page.evaluate(() => {
    if (!window.FreeFrame.state().frame) window.FreeFrame.frame();
    const n = window.FreeFrame.state().frame.count; window.FreeFrame.key('back'); return n;
  });
  check('the frame still has pictures without any paintings', withWallpapers > 0, withWallpapers);

  // 14. Photo fit: a portrait photo is shown whole rather than cut down to the landscape window.
  const svg = (w, h) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '"><rect width="100%" height="100%" fill="#888"/></svg>');
  const shapes = [svg(600, 800), svg(1920, 1080), svg(1200, 900)];
  // Only the test shapes: the wallpapers would otherwise outnumber them in the frame.
  check('the wallpapers row toggles off', await goSetting('Wallpapers in frame'));
  await nav('ok');
  const onlyMine = await page.evaluate(sh => {
    window.FREEFRAME_ART = sh.map((src, i) => ({ src: src, title: 'shape' + i, artist: '', year: '', kind: 'photo' }));
    if (window.FreeFrame.state().frame) window.FreeFrame.key('back');
    window.FreeFrame.frame();
    const n = window.FreeFrame.state().frame.count; window.FreeFrame.key('back'); return n;
  }, shapes);
  check('only the three test shapes are loaded', onlyMine === 3, onlyMine);

  // Earlier sections cycle the mat; the dark ink only applies over a white one, so put it back.
  check('the mat row is reachable', await goSetting('Frame mat'));
  let matWhite = false;
  for (let i = 0; i < 3 && !matWhite; i++) {
    matWhite = /white/i.test(await page.evaluate(() => document.querySelector('#picksTrack .pk-card.is-focus .pk-big').textContent));
    if (!matWhite) await nav('ok');
  }
  check('the mat can be set back to white', matWhite);

  // Shuffled order would land each read on a different shape, so walk them in order.
  check('the order row is reachable', await goSetting('Picture order'));
  let ordered = false;
  for (let i = 0; i < 3 && !ordered; i++) {
    ordered = /in order/i.test(await page.evaluate(() => document.querySelector('#picksTrack .pk-card.is-focus .pk-big').textContent));
    if (!ordered) await nav('ok');
  }
  check('the frame can be put in order', ordered);
  const look = await page.evaluate(async n => {
    const wait = () => new Promise(r => setTimeout(r, 130));
    if (window.FreeFrame.state().frame) window.FreeFrame.key('back');
    const read = () => {
      const on = document.querySelector('.ff-pic.is-on'), f = document.querySelector('.ff-frame');
      return { w: on && on.naturalWidth, h: on && on.naturalHeight, mat: window.FreeFrame.state().frame.mat,
        fit: on && getComputedStyle(on).objectFit, white: /on-white/.test(f.className) };
    };
    const out = [];
    window.FreeFrame.frame();
    for (let i = 0; i < n; i++) { await wait(); await wait(); out.push(read()); window.FreeFrame.key('right'); }
    const fit = window.FreeFrame.state().frame.fit;
    window.FreeFrame.key('back');
    return { out, fit };
  }, shapes.length);
  const byShape = {};
  for (const r of look.out) byShape[r.w + 'x' + r.h] = r;
  check('smart fit is the default', look.fit === 'smart', look.fit);
  check('a portrait photo is shown whole, not cut', byShape['600x800'] && byShape['600x800'].fit === 'contain', JSON.stringify(look.out));
  check('a 16:9 photo still fills the frame', byShape['1920x1080'] && byShape['1920x1080'].fit === 'cover', JSON.stringify(look.out));
  check('a 4:3 photo is shown whole too', byShape['1200x900'] && byShape['1200x900'].fit === 'contain', JSON.stringify(look.out));
  check('the clock turns dark where the mat shows', byShape['600x800'] && byShape['600x800'].white === true, JSON.stringify(look.out));
  check('the clock stays white over a full-bleed photo', byShape['1920x1080'] && byShape['1920x1080'].white === false, JSON.stringify(look.out));

  check('there is a photo fit row', await goSetting('Photo fit'));
  const fitRow = await page.evaluate(() => document.querySelector('#picksTrack .pk-card.is-focus .pk-big').textContent);
  check('the fit row reads Smart', /smart/i.test(fitRow), fitRow);
  await nav('ok');
  const fitFill = await page.evaluate(() => document.querySelector('#picksTrack .pk-card.is-focus .pk-big').textContent);
  check('pressing OK moves the fit on to Fill the frame', /fill/i.test(fitFill), fitFill);
  const filled = await page.evaluate(async () => {
    const wait = () => new Promise(r => setTimeout(r, 130));
    if (window.FreeFrame.state().frame) window.FreeFrame.key('back');
    window.FreeFrame.frame(); await wait(); await wait();
    const on = document.querySelector('.ff-pic.is-on');
    const out = { fit: on && getComputedStyle(on).objectFit, white: /on-white/.test(document.querySelector('.ff-frame').className) };
    window.FreeFrame.key('back'); return out;
  });
  check('Fill the frame cuts the portrait photo as before', filled.fit === 'cover', JSON.stringify(filled));
  check('a full-bleed picture leaves the clock white', filled.white === false, JSON.stringify(filled));
  await nav('ok');
  const fitWhole = await page.evaluate(() => document.querySelector('#picksTrack .pk-card.is-focus .pk-big').textContent);
  check('pressing OK again reaches Never cut', /never/i.test(fitWhole), fitWhole);
  const whole = await page.evaluate(async () => {
    const wait = () => new Promise(r => setTimeout(r, 130));
    if (window.FreeFrame.state().frame) window.FreeFrame.key('back');
    window.FreeFrame.frame(); await wait(); await wait();
    window.FreeFrame.key('right'); await wait(); await wait();   // the 16:9 shape
    const on = document.querySelector('.ff-pic.is-on'), fit = on && getComputedStyle(on).objectFit;
    window.FreeFrame.key('back'); return fit;
  });
  check('Never cut shows even a 16:9 photo whole', whole === 'contain', whole);
  await nav('ok');   // back to Smart, and the wallpapers back on
  check('the fit cycles back to Smart', /smart/i.test(await page.evaluate(() => document.querySelector('#picksTrack .pk-card.is-focus .pk-big').textContent)));
  check('the wallpapers row is still there', await goSetting('Wallpapers in frame'));
  await nav('ok');

  check('no page errors', !errors.length, errors.join(' | '));
  console.log(fail.length ? 'FAIL\n- ' + fail.join('\n- ') : 'FreeFrame: settings, tabs, detail card, My List, weather, Back x5, screensaver, dimming, picture frame, forecast panel, iCloud album, on-TV typing, settings migration, shuffle, screensaver speed, picture sources and photo fit ok (' + tmdb + ' TMDB requests).');
} catch (e) {
  fail.push('check crashed: ' + e.message);
  console.error(e);
} finally {
  if (browser) await browser.close();
  server.kill();
}
process.exit(fail.length ? 1 : 0);
