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

function run({ hiddenEver, answers }) {
  const asked = [];
  let launched = 0, now = 0;
  const timers = [];
  const win = {
    tizen: {
      application: {
        getCurrentApplication: () => ({ appInfo: { id: 'FreeFrm001.FreeFrame' } }),
        launch: (id, ok) => { if (id === 'FreeFrm001.FreeFrame') launched++; if (ok) setImmediate(ok); },
        launchAppControl: (c, id, ok) => { if (id === 'FreeFrm001.FreeFrame') launched++; if (ok) setImmediate(ok); },
        getAppInfo: () => ({ id: 'FreeFrm001.FreeFrame' })
      },
      ApplicationControl: function () {},
      ApplicationControlData: function () {}
    },
    CONFIG: { homeButton: true }
  };
  const doc = { hidden: false, addEventListener() {}, documentElement: { style: {} }, body: { style: {}, classList: { add() {}, remove() {} } }, createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, appendChild() {} }), querySelector: () => null, getElementById: () => null };
  const sandbox = {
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
        const verdict = answers.shift();
        this.readyState = 4; this.status = 200;
        this.responseText = JSON.stringify({ running: true, visible: verdict });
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
      now += 400;
      for (const t of timers.slice()) {
        if (t.dead || t.at > now) continue;
        if (t.every) t.at = now + t.every; else t.dead = true;
        t.fn();
      }
      await new Promise(r => setImmediate(r));
      if (hiddenEver && step === 2) doc.hidden = true;
    }
    return { launched, asks: asked.length, why: TV.homeWatch() };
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

console.log('\nPASS: Home returns to FreeFrame whether or not the TV sets document.hidden');
