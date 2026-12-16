/*
 * The Home watch: FreeFrame comes back to the front when an app it opened leaves the screen.
 *
 * It cannot be tried in the browser suite, which has no Tizen APIs and no TV server on port 8001, so tv.js runs here
 * against a fake TV. The case that matters is a TV that never sets document.hidden on a backgrounded app: the watch
 * used to be gated on that flag and gave up after 20 seconds while the app was plainly in front, so Home went to
 * Samsung's home screen and stayed there.
 *
 *     node scripts/check-home.mjs
 */
import fs from 'node:fs';
import vm from 'node:vm';

function run({ hiddenEver, answers, knows = () => true, appsList = false, sharedStore = null, freezeAt = -1 }) {
  const asked = [];
  let launched = 0, now = 0;
  const timers = [];
  const win = {
    tizen: {
      application: {
        getCurrentApplication: () => ({ appInfo: { id: 'FreeFrm001.FreeFrame' } }),
        launch: (id, ok) => { if (id === 'FreeFrm001.FreeFrame') launched++; if (ok) setImmediate(ok); },
        launchAppControl: (c, id, ok) => { if (id === 'FreeFrm001.FreeFrame') launched++; if (ok) setImmediate(ok); },
        getAppInfo: () => ({ id: 'FreeFrm001.FreeFrame' }),
        getAppsContext: (ok, err) => {
          asked.push('appsContext');
          if (!appsList) { setImmediate(() => err && err(new Error('not supported'))); return; }
          const verdict = answers.shift();
          setImmediate(() => ok(verdict
            ? [{ appId: 'FreeFrm001.FreeFrame' }, { appId: '9Ur5IzDKqV.TizenYouTube' }]
            : [{ appId: 'FreeFrm001.FreeFrame' }]));
        }
      },
      ApplicationControl: function () {},
      ApplicationControlData: function () {}
    },
    CONFIG: { homeButton: true }
  };
  const doc = { hidden: false, addEventListener() {}, documentElement: { style: {} }, body: { style: {}, classList: { add() {}, remove() {} } }, createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, appendChild() {} }), querySelector: () => null, getElementById: () => null };
  const store = sharedStore || {};
  // tv.js reads Date.now(); the fake clock has to drive it or a simulated freeze is invisible.
  const RealDate = Date;
  const base = RealDate.now();
  const FakeDate = new Proxy(RealDate, {
    get: (t, p) => (p === 'now' ? () => base + now : Reflect.get(t, p))
  });
  const sandbox = {
    localStorage: {
      getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: k => { delete store[k]; }
    },
    Date: FakeDate,
    window: win, document: doc, navigator: { userAgent: 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 9.0) Chrome/85', deviceMemory: 4 },
    setTimeout: (fn, ms) => { timers.push({ at: now + (ms || 0), fn, every: 0 }); return timers.length; },
    setInterval: (fn, ms) => { timers.push({ at: now + ms, fn, every: ms }); return timers.length; },
    clearInterval: (h) => { const t = timers[h - 1]; if (t) t.dead = true; },
    clearTimeout: (h) => { const t = timers[h - 1]; if (t) t.dead = true; },
    console,
    XMLHttpRequest: function () {
      this.open = (m, url) => { this.url = url; };
      this.send = () => {
        asked.push(this.url);
        const known = knows(this.url);
        if (!known) { this.readyState = 4; this.status = 404; this.responseText = ''; }
        else if (this.url.indexOf(':8000/') > 0) {
          const verdict = answers.shift();
          this.readyState = 4; this.status = 200;
          this.responseText = '<service><name>YouTube</name><state>' + (verdict ? 'running' : 'stopped') + '</state></service>';
        } else {
          const verdict = answers.shift();
          this.readyState = 4; this.status = 200;
          this.responseText = JSON.stringify({ running: true, visible: verdict });
        }
        setImmediate(() => this.onreadystatechange && this.onreadystatechange());
      };
    }
  };
  sandbox.window.document = doc;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync('app/fmtv/tv.js', 'utf8'), sandbox);
  const TV = sandbox.TV || sandbox.window.TV;
  if (!TV) throw new Error('tv.js did not publish window.TV');
  if (!TV.canReturnHome) throw new Error('canReturnHome false: the fake TV was not accepted');
  TV.returnHome(true);
  TV.launch('9Ur5IzDKqV.TizenYouTube', { name: 'YouTube' }, () => {});
  // Advance the fake clock 60 s, letting the XHR callbacks settle between ticks.
  return (async () => {
    for (let step = 0; step < 150; step++) {
      now += (step === freezeAt ? 40000 : 400);   // a suspended page's timer does not fire for that stretch
      for (const t of timers.slice()) {
        if (t.dead || t.at > now) continue;
        if (t.every) t.at = now + t.every; else t.dead = true;
        t.fn();
      }
      await new Promise(r => setImmediate(r));
      if (hiddenEver && step === 2) doc.hidden = true;
    }
    return { launched, asks: asked.length, why: TV.homeWatch(), urls: asked, store };
  })();
}

// YouTube visible for a while, then gone (Home pressed), on a TV that never sets document.hidden.
const never = await run({ hiddenEver: false, answers: [...Array(10).fill(true), false, false, ...Array(50).fill(false)] });
console.log('document.hidden never set :', JSON.stringify(never));
if (never.launched < 1) throw new Error('FAIL: FreeFrame was not brought back');

// The same, on a TV that does set it: must still work.
const sets = await run({ hiddenEver: true, answers: [...Array(10).fill(true), false, false, ...Array(50).fill(false)] });
console.log('document.hidden set       :', JSON.stringify(sets));
if (sets.launched < 1) throw new Error('FAIL: regression on a well-behaved TV');

// The app never appears: the watch should give up and not relaunch anything.
const absent = await run({ hiddenEver: false, answers: Array(200).fill(false) });
console.log('app never appeared       :', JSON.stringify(absent));
if (absent.launched !== 0) throw new Error('FAIL: relaunched despite never seeing the app');

// The reported failure: this TV's REST API does not know the Smart Hub number, only the app's own id.
const noNumber = await run({
  hiddenEver: false,
  knows: url => url.indexOf('111299001912') < 0,
  answers: [...Array(10).fill(true), false, false, ...Array(50).fill(false)]
});
console.log('REST knows only the app id:', JSON.stringify(noNumber));
if (noNumber.launched < 1) throw new Error('FAIL: gave up when the Smart Hub number was unknown');

// The Q60C: /api/v2/applications/<id> refuses and port 8000 is closed, so only Tizen's own list can answer.
const viaList = await run({
  hiddenEver: false,
  knows: () => false,
  appsList: true,
  answers: [...Array(10).fill(true), false, false, ...Array(50).fill(false)]
});
console.log('only the TV app list answers:', JSON.stringify({ ...viaList, urls: undefined }));
if (viaList.launched < 1) throw new Error('FAIL: did not fall back to the TV\'s own app list');
if (!viaList.urls.includes('appsContext')) throw new Error('FAIL: never asked the app list');

// Neither id known: it should fall through to the cast server on port 8000 rather than giving up.
const dialOnly = await run({
  hiddenEver: false,
  knows: url => url.indexOf(':8000/') > 0,
  answers: [...Array(10).fill(true), false, false, ...Array(50).fill(false)]
});
console.log('only the cast server knows  :', JSON.stringify(dialOnly));
if (dialOnly.launched < 1) throw new Error('FAIL: did not fall back to the cast server');
if (!/8000/.test(dialOnly.urls.join(' '))) throw new Error('FAIL: never asked the cast server');

// Nothing at all knows it: give up quietly, without relaunching anything.
const nobody = await run({ hiddenEver: false, knows: () => false, answers: Array(200).fill(false) });
console.log('nothing knows the app       :', JSON.stringify(nobody));
if (nobody.launched !== 0) throw new Error('FAIL: relaunched with no usable signal');

// The three fates the row must tell apart, because each means something different for the feature.
const frozen = await run({
  hiddenEver: false, freezeAt: 4,
  answers: [...Array(10).fill(true), false, false, ...Array(60).fill(false)]
});
console.log('TV froze the page         :', JSON.stringify({ why: frozen.why, launched: frozen.launched }));
if (!/froze it \d+s/.test(frozen.why)) throw new Error('FAIL: a frozen page was not reported: ' + frozen.why);

// A marker that stopped being refreshed, then a new page: the TV stopped the page that was watching.
const killedStore = {};
await run({ hiddenEver: false, sharedStore: killedStore, answers: Array(200).fill(true) });  // leaves the marker set
if (!killedStore['freeframe.trip']) throw new Error('FAIL: no trip marker was left while an app was in front');
// The page died here and the TV sat on YouTube for half a minute before FreeFrame was opened again.
killedStore['freeframe.trip'] = String(Date.now() - 30000);
const afterKill = await run({ hiddenEver: false, sharedStore: killedStore, answers: Array(200).fill(true) });
console.log('TV stopped the page       :', JSON.stringify({ why: afterKill.why }));
if (afterKill.why !== 'TV restarted this app') throw new Error('FAIL: a restart was not reported: ' + afterKill.why);

// The mirror case: the page was alive to the last tick, so the next one must not accuse the TV.
const aliveStore = {};
await run({ hiddenEver: false, sharedStore: aliveStore, answers: Array(200).fill(true) });
aliveStore['freeframe.trip'] = String(Date.now() - 1000);   // ticking right up to the end
const afterAlive = await run({ hiddenEver: false, sharedStore: aliveStore, answers: Array(200).fill(true) });
console.log('page was alive at the end :', JSON.stringify({ why: afterAlive.why }));
if (/restarted/.test(afterAlive.why)) throw new Error('FAIL: a living page was reported as stopped');

// A trip seen through to the end must leave nothing behind to accuse the next page.
const clean = await run({
  hiddenEver: false,
  answers: [...Array(10).fill(true), false, false, ...Array(50).fill(false)]
});
if (clean.store['freeframe.trip']) throw new Error('FAIL: a completed trip left its marker behind');
console.log('completed trip leaves clean:', JSON.stringify({ why: clean.why }));

console.log('\nPASS: Home returns to FreeFrame whether or not the TV sets document.hidden,');
console.log('      and whether it answers by number, by app id, by the TV\u2019s app list, or only to the cast server.');
