/*
 * FreeFrame bridge: Free My TV's engine (fmtv/: Data, TV, Prefs) inside CleanFrame's home.
 * A "shelf" above the dock with tabs:
 *   Trending / Movies / Series / New / one per streaming service  (TMDB picks on apps this TV has)
 *   My List / Recent                                              (kept on this TV)
 *   Weather                                                       (now, next hours, sun, 5 days: Open-Meteo)
 *   Settings                                                      (TMDB key, city, units, services, dimming...)
 * plus: a detail card for a pick, night dimming, a screensaver, and the weather line next to the clock.
 * main.js owns the home's zones; this file owns everything inside the shelf and its own overlays.
 * Plain ES5, like the rest of the TV runtime.
 */
(function () {
  'use strict';

  var VERSION = '2.5';
  if (window.FREEFRAME_OFF === true) { window.FreeFrame = {off: true, render: function () {}, toast: function () {}}; return; }
  var PITCH = 304, VISIBLE = 5, MAX = 12, NEW_DAYS = 120;
  var CONFIG = window.CONFIG || {};
  var hasEngine = typeof window.Data !== 'undefined' && typeof window.TV !== 'undefined' && typeof window.Prefs !== 'undefined';
  var DEMO_MODE = !window.tizen && /[?&]demo\b/.test(location.search);
  function T(s) { return typeof window.tr === 'function' ? window.tr(s) : s; }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  // MARK: - What FreeFrame itself keeps on the TV

  var LS = 'freeframe.v1', local = {};
  try { local = JSON.parse(localStorage.getItem(LS)) || {}; } catch (e) { local = {}; }
  function save() { try { localStorage.setItem(LS, JSON.stringify(local)); } catch (e) {} }
  function pref(name, fallback) { return local[name] === undefined ? fallback : local[name]; }
  function setPref(name, value) { local[name] = value; save(); }
  if (!(local.list instanceof Array)) local.list = [];
  if (!(local.recent instanceof Array)) local.recent = [];
  if (!local.info || typeof local.info !== 'object') local.info = {};

  var listeners = [];
  function changed() { for (var i = 0; i < listeners.length; i++) listeners[i](); }

  // MARK: - Picks

  var DEMO = DEMO_MODE ? [
    {id: 1, kind: 'tv', title: 'The Quiet Coast', meta: 'Series · Drama · Netflix', app: 'netflix', tint: '#38566b'},
    {id: 2, kind: 'movie', title: 'Northern Lights', meta: 'Documentary · 1h 42m · Prime Video', app: 'prime', tint: '#4a3d63'},
    {id: 3, kind: 'tv', title: 'Harbour Street', meta: 'Series · Crime · Disney+', app: 'disney', tint: '#6b4a38'},
    {id: 4, kind: 'movie', title: 'Paper Planes', meta: 'Comedy · 1h 36m · Netflix', app: 'netflix', tint: '#2f5d4e'},
    {id: 5, kind: 'movie', title: 'Glass Mountain', meta: 'Thriller · 2h 4m · Netflix', app: 'netflix', tint: '#5e5a36'},
    {id: 6, kind: 'tv', title: 'Long Weekend', meta: 'Series · Comedy · Disney+', app: 'disney', tint: '#5b3346'},
    {id: 7, kind: 'movie', title: 'Salt Road', meta: 'Adventure · 1h 58m · Prime Video', app: 'prime', tint: '#3d4f63'},
    {id: 8, kind: 'tv', title: 'Night Shift', meta: 'Series · Drama · Prime Video', app: 'prime', tint: '#4f3a2f'},
    {id: 9, kind: 'movie', title: 'Open Water', meta: 'Drama · 1h 49m · Disney+', app: 'disney', tint: '#2d5560'}
  ] : null;
  var DEMO_NAMES = {netflix: 'Netflix', prime: 'Prime Video', disney: 'Disney+'};
  if (DEMO) {
    for (var d = 0; d < DEMO.length; d++) {
      local.info[DEMO[d].kind + ':' + DEMO[d].id] = {o: 'A sample title, shown only in the browser preview so the detail card has something to say.',
        d: new Date(Date.now() - (d * 40 + 5) * 86400000).toISOString().slice(0, 10), r: 7.1 + d / 10};
    }
  }

  function keyOf(p) { return p.kind + ':' + p.id; }
  function showPicks() { return pref('showPicks', CONFIG.showPicks !== false); }
  function showWeather() { return pref('showWeather', CONFIG.showWeather !== false); }

  /** Every pick the engine has ready: detailed, with a backdrop, on an app this TV has. */
  function pool() {
    if (DEMO) return DEMO;
    if (!hasEngine || !showPicks() || !Data.hasKey()) return [];
    var all = Data.showcase(), out = [];
    for (var i = 0; i < all.length; i++) {
      var p = all[i];
      if (p.detailed && p.app && Data.appFor(p.app) && p.backdrop) out.push(p);
    }
    return out;
  }

  function serviceName(key) {
    if (DEMO) return DEMO_NAMES[key] || key;
    var s = Data.services();
    for (var i = 0; i < s.length; i++) if (s[i].key === key) return s[i].name;
    return key;
  }

  /** A pick as My List and Recent keep it: enough to draw and open it later. */
  function snapshot(p) {
    return {id: p.id, kind: p.kind, title: p.title, meta: p.meta || '', app: p.app, backdrop: p.backdrop || '', tint: p.tint || ''};
  }
  function inList(p) {
    for (var i = 0; i < local.list.length; i++) if (keyOf(local.list[i]) === keyOf(p)) return i;
    return -1;
  }
  function toggleList(p) {
    var at = inList(p);
    if (at >= 0) local.list.splice(at, 1); else local.list.unshift(snapshot(p));
    local.list = local.list.slice(0, 40);
    save();
  }
  function remember(p) {
    local.recent = [snapshot(p)].concat(local.recent.filter(function (q) { return keyOf(q) !== keyOf(p); })).slice(0, 12);
    save();
  }

  // MARK: - More about a title (overview, date, rating): TMDB, kept on the TV

  var infoQueue = [], infoBusy = false;
  function info(p) { return local.info[keyOf(p)] || null; }
  function tmdbGet(path, done) {
    var key = hasEngine ? Prefs.tmdbKey() : '';
    if (!key) { done(null); return; }
    var bearer = key.length > 40, x = new XMLHttpRequest(), over = false;
    x.open('GET', 'https://api.tmdb.org/3' + path + (bearer ? '' : (path.indexOf('?') >= 0 ? '&' : '?') + 'api_key=' + encodeURIComponent(key)), true);
    x.timeout = 10000;
    if (bearer) x.setRequestHeader('Authorization', 'Bearer ' + key);
    x.setRequestHeader('Accept', 'application/json');
    function end(v) { if (!over) { over = true; done(v); } }
    x.onreadystatechange = function () {
      if (x.readyState !== 4) return;
      var json = null;
      if (x.status === 200) { try { json = JSON.parse(x.responseText); } catch (e) {} }
      end(json);
    };
    x.ontimeout = x.onerror = function () { end(null); };
    x.send();
  }
  function pumpInfo() {
    if (infoBusy || !infoQueue.length) return;
    var p = infoQueue.shift();
    if (info(p)) { pumpInfo(); return; }
    infoBusy = true;
    tmdbGet('/' + p.kind + '/' + p.id + '?language=en-US', function (r) {
      infoBusy = false;
      if (r) {
        local.info[keyOf(p)] = {o: String(r.overview || '').slice(0, 600), d: r.release_date || r.first_air_date || '', r: +r.vote_average || 0};
        var keys = Object.keys(local.info);
        for (var i = 0; i < keys.length - 80; i++) delete local.info[keys[i]];
        save();
        changed();
      }
      setTimeout(pumpInfo, r ? 150 : 60000);
    });
  }
  function wantInfo(list) {
    if (DEMO || !hasEngine) return;
    for (var i = 0; i < list.length; i++) if (!info(list[i])) infoQueue.push(list[i]);
    pumpInfo();
  }
  function isNew(p) {
    var i = info(p), t = i && i.d ? Date.parse(i.d) : NaN;
    return !isNaN(t) && Date.now() - t < NEW_DAYS * 86400000 && t <= Date.now() + 86400000;
  }

  // MARK: - Weather

  var DEMO_WEATHER = DEMO_MODE ? {temp: '21°', text: 'Partly Cloudy', range: 'H 24°  L 15°'} : null;
  function weather() {
    if (DEMO_WEATHER) return DEMO_WEATHER;
    if (!hasEngine || !showWeather()) return null;
    var w = Data.weather;
    if (!w || w.temp === undefined || w.temp === null) return null;
    return {temp: Data.degrees(w.temp), text: Data.condition(w.code, w.isDay),
      range: 'H ' + Data.degrees(w.max) + '  L ' + Data.degrees(w.min)};
  }
  function weatherCards() {
    if (DEMO_MODE) {
      return [{t: 'Now', big: '21°', sub: 'Partly Cloudy'}, {t: '3 PM', big: '22°', sub: 'Sunny'}, {t: '4 PM', big: '22°', sub: 'Sunny'},
        {t: 'Sun', big: '7:02 AM', sub: 'Sunset 5:24 PM'}, {t: 'Wed', big: '24° / 14°', sub: 'Sunny'}, {t: 'Thu', big: '19° / 11°', sub: 'Rain'},
        {t: 'Fri', big: '17° / 9°', sub: 'Cloudy'}].map(function (c) { c.type = 'info'; return c; });
    }
    var w = hasEngine && showWeather() ? Data.weather : null, out = [];
    if (!w || w.temp === undefined || w.temp === null) return out;
    var rain = Data.rainIn ? Data.rainIn(Date.now()) : null;
    out.push({type: 'info', t: T('Now') + ' · ' + (Prefs.city() || ''), big: Data.degrees(w.temp),
      sub: Data.condition(w.code, w.isDay) + (rain === 0 ? ' · raining' : rain > 0 ? ' · rain in ' + rain + ' min' : ''),
      note: 'H ' + Data.degrees(w.max) + '  L ' + Data.degrees(w.min)});
    var i;
    for (i = 0; i < (w.hours || []).length && i < 5; i++) {
      out.push({type: 'info', t: Data.hour(w.hours[i].at), big: Data.degrees(w.hours[i].temp), sub: Data.condition(w.hours[i].code, w.hours[i].day)});
    }
    if (w.sunrise && w.sunset) out.push({type: 'info', t: 'Sun', big: Data.time(w.sunrise), sub: 'Sunset ' + Data.time(w.sunset)});
    for (i = 0; i < (w.days || []).length; i++) {
      out.push({type: 'info', t: Data.weekday(w.days[i].at), big: Data.degrees(w.days[i].max) + ' / ' + Data.degrees(w.days[i].min),
        sub: Data.condition(w.days[i].code, true)});
    }
    return out;
  }

  // MARK: - Settings (on the TV)

  var CLOCKS = ['off', 'border', 'analog'], CLOCK_NAMES = {off: 'Off', border: 'Small, in the border', analog: 'Big analog clock'};
  /** The clock mode, mapping what older versions stored ('time'/'both') onto the current names. Without this a TV
      updated from 1.6 keeps a value that matches no mode, and no clock is drawn at all. */
  function clockMode() {
    var v = pref('frameClock', 'analog');
    // 'time' and 'both' were 1.6's names and only ever the old default, not a choice anyone made: treat them,
    // and anything unrecognised, as no choice at all and use the current default.
    return CLOCKS.indexOf(v) >= 0 ? v : 'analog';
  }
  function countKind(kind) {
    var all = window.FREEFRAME_ART instanceof Array ? window.FREEFRAME_ART : [], n = 0, i;
    for (i = 0; i < all.length; i++) if ((all[i].kind || 'photo') === kind) n++;
    return n;
  }
  function albumValue() {
    if (!window.Album || !Album.has()) return 'Not set';
    var st = Album.status();
    return st.state === 'ok' ? st.count + ' photo' + (st.count === 1 ? '' : 's') : st.state === 'loading' ? 'Loading\u2026' : 'Problem';
  }
  function albumSub() {
    if (!window.Album || !Album.has()) return 'Add photos from your phone';
    var st = Album.status();
    if (st.state === 'error') return st.message;
    if (st.state === 'loading') return 'Asking iCloud for album ' + Album.token();
    return 'From iCloud album ' + Album.token();
  }
  var MATS = ['white', 'none'], MAT_NAMES = {white: 'White, 2 inch', none: 'Full screen'}, EVERY = [45, 120, 300, 900, 3600], SAVER_EVERY = [0, 10, 20, 30, 45, 120, 300], ORDERS = ['shuffle', 'order'], SIZES = [43, 50, 55, 65, 75, 85];
  /** Seconds between pictures. Older builds stored whole minutes under frameEvery; carry that over once. */
  function everySec() {
    var secs = pref('frameEverySec', 0);
    if (!secs) {
      var mins = pref('frameEvery', 0);
      secs = mins ? mins * 60 : 45;
    }
    return EVERY.indexOf(secs) >= 0 ? secs : 45;
  }
  function everyLabel(secs) { return secs < 60 ? secs + ' sec' : secs < 3600 ? (secs / 60) + ' min' : '1 hour'; }
  /** Seconds between pictures while the screensaver runs. 0 means follow the frame's own speed. */
  function saverEverySec() {
    var secs = pref('saverEverySec', 0);
    return SAVER_EVERY.indexOf(secs) >= 0 ? secs : 0;
  }
  function saverEveryLabel() { return saverEverySec() ? everyLabel(saverEverySec()) : 'Same as frame'; }
  function shuffling() { return pref('frameOrder', 'shuffle') !== 'order'; }
  function mat() { return pref('frameMat', 'white') === 'none' ? 'none' : 'white'; }
  /** Two inches in the stage's pixels, for this TV's diagonal (a 16:9 screen is 0.8716 of its diagonal wide). */
  function borderPx() { return Math.round(2 * 1920 / (pref('tvSize', 85) * 0.8716)); }
  /** How a picture meets the frame's window. 'fill' cuts it to the edges, 'whole' never cuts,
      'smart' cuts only where little is lost: a wide photo fills, a portrait one is shown whole. */
  function picFit() { var v = pref('picFit', 'smart'); return FITS.indexOf(v) >= 0 ? v : 'smart'; }
  /** The fraction of a picture that filling the window would keep. 1 is a perfect match, 0.4 loses most of it. */
  function picKeep(img) {
    var b = mat() === 'white' ? borderPx() : 0, win = (1920 - 2 * b) / (1080 - 2 * b);
    var pic = img.naturalWidth / img.naturalHeight;
    return pic > win ? win / pic : pic / win;
  }
  /** Sets a picture's fit and where it is cut from, and tells the frame whether mat now shows in the corners. */
  function applyFit(img, on) {
    var how = picFit(), whole = how === 'whole', keep = 1;
    if (img.naturalWidth && img.naturalHeight) {
      keep = picKeep(img);
      if (how === 'smart') whole = keep < FIT_KEEP;
    } else if (how === 'smart') whole = false;
    img.className = 'ff-pic' + (on ? ' is-on' : '') + (whole ? ' fit-whole' : '');
    // What little is cut off a wide picture comes mostly off the bottom: heads sit nearer the top.
    img.style.objectPosition = whole ? '50% 50%' : '50% 40%';
    return whole && keep < 0.995;
  }
  var DIM = ['off', 'auto', 'on'], SAVER = [0, 5, 10, 30], TEMP = ['auto', 'F', 'C'];
  var FITS = ['smart', 'fill', 'whole'], FIT_KEEP = 0.78;
  var FIT_NAMES = {smart: 'Smart', fill: 'Fill the frame', whole: 'Never cut'};
  function next(list, v) { return list[(list.indexOf(v) + 1) % list.length]; }
  function onOff(v) { return v ? T('On') : T('Off'); }
  function settingsCards() {
    if (!hasEngine) return [{type: 'set', id: 'about', t: 'About', v: 'FreeFrame ' + VERSION, sub: 'CleanFrame + Free My TV'}];
    var key = Prefs.tmdbKey(), hidden = 0, s = Data.services(), dim = pref('dim', 'auto'), sv = pref('saver', 10), temp = Prefs.temperature();
    for (var i = 0; i < s.length; i++) if (Prefs.serviceOff(s[i].key)) hidden++;
    var out = [
      {type: 'set', id: 'key', t: T('TMDB key'), v: key ? (Data.recsError() ? 'Problem' : 'Set') : 'Not set',
        sub: key ? (Data.recsError() || (Prefs.tmdbKeyOnTV() ? 'Typed on this TV' : 'From your build')) : 'Needed for picks'},
      {type: 'set', id: 'city', t: T('City'), v: Prefs.city() || 'Auto', sub: 'For the weather'},
      {type: 'set', id: 'temp', t: T('Temperature'), v: temp === 'F' ? '°F' : temp === 'C' ? '°C' : 'Auto', sub: 'Press OK to change'},
      {type: 'set', id: 'services', t: 'Services', v: s.length ? (s.length - hidden) + ' of ' + s.length : 'None found', sub: 'Which apps feed the picks'},
      {type: 'set', id: 'picks', t: 'Picks', v: onOff(showPicks()), sub: 'Trending rows'},
      {type: 'set', id: 'weather', t: T('Weather'), v: onOff(showWeather()), sub: 'Next to the clock'},
      {type: 'set', id: 'anim', t: 'Animation', v: Prefs.hideAnimation() ? 'Hidden' : 'Shown', sub: 'Cartoons and anime in picks'},
      {type: 'set', id: 'dim', t: 'Night dimming', v: dim === 'auto' ? 'Auto' : onOff(dim === 'on'), sub: dim === 'auto' ? 'After sunset' : 'Darkens the screen'},
      {type: 'set', id: 'saver', t: 'Screensaver', v: sv ? sv + ' min' : T('Off'), sub: 'Idle time before it starts'},
      {type: 'set', id: 'saverEvery', t: 'Screensaver speed', v: saverEveryLabel(), sub: 'How fast its photos flip'}
    ];
    var every = everySec();
    out.push({type: 'set', id: 'saverStyle', t: 'Screensaver shows', v: pref('saverStyle', 'art') === 'art' ? 'Picture frame' : 'Clock', sub: 'When idle'});
    out.push({type: 'set', id: 'frameMat', t: 'Frame mat', v: MAT_NAMES[mat()], sub: 'Border around pictures'});
    out.push({type: 'set', id: 'picFit', t: 'Photo fit', v: FIT_NAMES[picFit()],
      sub: picFit() === 'fill' ? 'Fills the frame, cutting the edges' : picFit() === 'whole' ? 'Shows all of every photo' : 'Cuts wide photos, keeps tall ones whole'});
    out.push({type: 'set', id: 'tvSize', t: 'TV size', v: pref('tvSize', 85) + ' in', sub: 'Keeps the border at 2 inches'});
    out.push({type: 'set', id: 'frameEvery', t: 'Change picture', v: everyLabel(every), sub: artList().length + ' pictures'});
    out.push({type: 'set', id: 'frameOrder', t: 'Picture order', v: shuffling() ? 'Shuffled' : 'In order', sub: 'How the frame picks the next one'});
    out.push({type: 'set', id: 'artButton', t: 'Frame button', v: pref('artButton', 'frame') === 'frame' ? 'FreeFrame' : 'Samsung', sub: 'Which frame it opens'});
    out.push({type: 'set', id: 'useWallpapers', t: 'Wallpapers in frame', v: onOff(pref('useWallpapers', true)),
      sub: wallpaperPics().length + ' home screen backgrounds'});
    out.push({type: 'set', id: 'usePaintings', t: 'Paintings in frame', v: onOff(pref('usePaintings', false)),
      sub: countKind('painting') + ' downloaded paintings'});
    out.push({type: 'set', id: 'album', t: 'iPhone album', v: albumValue(), sub: albumSub()});
    out.push({type: 'set', id: 'frameWx', t: 'Forecast on frame', v: onOff(pref('frameWx', true)), sub: 'Bottom-right corner'});
    out.push({type: 'set', id: 'frameClock', t: 'Clock on frame', v: CLOCK_NAMES[clockMode()], sub: 'Shown on the picture'});
    out.push({type: 'set', id: 'airplay', t: 'iPhone / AirPlay', v: 'How to', sub: 'Show photos and videos'});
    // The sub-line is one line of about 28 characters, so while it's on the watch's own words take the whole of it:
    // appended to the sentence they were cut off by the ellipsis and never seen.
    if (TV.canReturnHome) out.push({type: 'set', id: 'home', t: 'Home button', v: onOff(Prefs.homeReturns()),
      sub: Prefs.homeReturns() && TV.homeWatch ? TV.homeWatch() : 'Home in an app returns here'});
    out.push({type: 'set', id: 'about', t: 'About', v: 'FreeFrame ' + VERSION, sub: 'CleanFrame + Free My TV'});
    return out;
  }
  function settingAction(id) {
    if (id === 'key' || id === 'city') { openInput(id); return; }
    if (id === 'services') { openServices(); return; }
    if (id === 'airplay') { openAirplay(); return; }
    if (id === 'album') { openInput('album'); return; }
    if (id === 'useWallpapers' || id === 'usePaintings') {
      setPref(id, !pref(id, id === 'useWallpapers'));
      reshuffle(); if (frame) framePic(step(0));
    }
    if (id === 'frameClock') { setPref('frameClock', next(CLOCKS, clockMode())); drawClock(); }
    else if (id === 'frameWx') { setPref('frameWx', !pref('frameWx', true)); drawForecast(); }
    if (id === 'saverStyle') setPref('saverStyle', pref('saverStyle', 'art') === 'art' ? 'clock' : 'art');
    else if (id === 'frameMat') setPref('frameMat', next(MATS, mat()));
    else if (id === 'picFit') { setPref('picFit', next(FITS, picFit())); frameMat(); }
    else if (id === 'tvSize') setPref('tvSize', next(SIZES, pref('tvSize', 85)));
    else if (id === 'frameEvery') { setPref('frameEverySec', next(EVERY, everySec())); restartFrameTimer(); }
    else if (id === 'frameOrder') { setPref('frameOrder', next(ORDERS, shuffling() ? 'shuffle' : 'order')); reshuffle(); }
    else if (id === 'artButton') setPref('artButton', pref('artButton', 'frame') === 'frame' ? 'samsung' : 'frame');
    else if (id === 'temp') { Prefs.set('temperature', next(TEMP, Prefs.temperature())); }
    else if (id === 'picks') setPref('showPicks', !showPicks());
    else if (id === 'weather') setPref('showWeather', !showWeather());
    else if (id === 'anim') { Prefs.set('hideAnimation', !Prefs.hideAnimation()); Data.keyChanged(); }
    else if (id === 'dim') { setPref('dim', next(DIM, pref('dim', 'auto'))); applyDim(); }
    else if (id === 'saver') { setPref('saver', next(SAVER, pref('saver', 10))); armSaver(); }
    else if (id === 'saverEvery') { setPref('saverEverySec', next(SAVER_EVERY, saverEverySec())); restartFrameTimer(); }
    else if (id === 'home' && TV.canReturnHome) { Prefs.set('homeReturns', !Prefs.homeReturns()); TV.returnHome(Prefs.homeReturns()); }
    lastSig = '';
    changed();
  }

  // MARK: - Tabs

  /** The shelf's tabs, each {id, name, cards}. Only tabs with something to show; Settings is always last. */
  function tabs() {
    var all = pool(), out = [], i;
    function picksTab(id, name, list, min) {
      if (list.length >= (min || 1)) out.push({id: id, name: name, cards: list.slice(0, MAX).map(function (p) { return {type: 'pick', p: p}; })});
    }
    picksTab('trending', T('Trending'), all, 1);
    picksTab('movies', T('Movies'), all.filter(function (p) { return p.kind === 'movie'; }), 3);
    picksTab('series', T('Series'), all.filter(function (p) { return p.kind === 'tv'; }), 3);
    picksTab('new', 'New', all.filter(isNew), 3);
    var by = {}, keys = [];
    for (i = 0; i < all.length; i++) { if (!by[all[i].app]) { by[all[i].app] = []; keys.push(all[i].app); } by[all[i].app].push(all[i]); }
    keys.sort(function (a, b) { return by[b].length - by[a].length; });
    for (i = 0; i < keys.length && i < 3; i++) picksTab('svc-' + keys[i], serviceName(keys[i]), by[keys[i]], 3);
    picksTab('list', 'My List', local.list, 1);
    picksTab('recent', 'Recent', local.recent, 1);
    var wc = weatherCards();
    if (wc.length) out.push({id: 'weather', name: T('Weather'), cards: wc});
    out.push({id: 'settings', name: T('Settings'), cards: settingsCards()});
    return out;
  }

  var tabId = '', level = 'cards', idx = 0, first = 0, lastSig = '', el = null, track = null, strip = null;
  function current(list) {
    list = list || tabs();
    for (var i = 0; i < list.length; i++) if (list[i].id === tabId) return i;
    tabId = list[0].id;
    idx = 0; first = 0;
    return 0;
  }

  // MARK: - Opening a pick

  var toastEl = null, toastTimer = 0, opening = '';
  /** A short line at the bottom of the screen; '' hides it. */
  function toast(text) {
    if (!toastEl) toastEl = document.getElementById('pkToast');
    if (!toastEl) return;
    clearTimeout(toastTimer);
    if (!text) { toastEl.className = 'pk-toast'; return; }
    toastEl.textContent = text;
    toastEl.className = 'pk-toast is-on';
    toastTimer = setTimeout(function () { toastEl.className = 'pk-toast'; }, 3200);
  }
  function launch(p, app, params) {
    opening = '';
    TV.launch(app.id, params || null, function (ok) {
      if (!ok) toast('Couldn’t open ' + (app.title || serviceName(p.app)) + '.');
    });
  }
  /** Opens a pick in its app, on its own page where the TV's app takes one (as Free My TV's openTarget). */
  function open(p) {
    if (!p) return;
    remember(p);
    if (DEMO) { toast('Preview: this would open ' + p.title + '.'); changed(); return; }
    var app = Data.appFor(p.app);
    if (!app) { toast('That app is no longer on this TV.'); return; }
    if (!TV.takesTitle(p.app)) { launch(p, app); return; }
    var mine = keyOf(p);
    if (opening === mine) return;
    opening = mine;
    Data.titleLink(p, function (link) {
      if (opening !== mine) return;
      launch(p, app, link ? {link: link, service: p.app} : null);
    });
  }

  // MARK: - Overlays: detail card, text entry, choices

  var modal = null, modalEl = null;
  function closeModal() { modal = null; drawModal(); changed(); }
  function openDetail(p) { modal = {type: 'detail', p: p, b: 0}; drawModal(); }
  function openAirplay() {
    modal = {type: 'help', title: 'Show your iPhone on this TV (AirPlay)', lines: [
      'AirPlay is built into this TV. It works while FreeFrame is open.',
      '1. Put the iPhone and the TV on the same Wi-Fi.',
      '2. First time only: TV Settings > All Settings > Connection > Apple AirPlay Settings > AirPlay On.',
      '3. Photos or videos: open one on the iPhone, tap Share, then AirPlay, then this TV.',
      '4. Whole screen: open Control Center, tap Screen Mirroring, then this TV.',
      'The TV shows a code the first time. Type it on the iPhone.'], button: 'Open TV Settings'};
    drawModal();
  }
  function openServices() { modal = {type: 'choose', title: 'Services in your picks', what: 'services', i: 0}; drawModal(); }
  function openInput(what) {
    modal = {type: 'input', what: what, status: what === 'key' ? 'Type your TMDB API key, then press Done. Leave it empty to remove a key typed here.'
      : what === 'album' ? 'Paste the iCloud shared album link, then press Done. Leave it empty to stop using the album.'
      : 'Type a city name, then press Done.'};
    drawModal();
    setTimeout(function () { var i = document.getElementById('ffInput'); if (i) { try { i.focus(); } catch (e) {} } }, 50);
  }
  function chooseRows() {
    if (!modal) return [];
    if (modal.what === 'services') {
      return Data.services().map(function (s) { return {label: s.name, value: onOff(!Prefs.serviceOff(s.key)), key: s.key}; });
    }
    return modal.rows || [];
  }
  function submitInput() {
    var input = document.getElementById('ffInput'), text = input ? String(input.value).trim() : '', m = modal;
    if (!m || m.type !== 'input') return;
    if (input) { try { input.blur(); } catch (e) {} }
    if (m.what === 'album') {
      if (!window.Album) { closeModal(); toast('This build has no album support.'); return; }
      if (!Album.set(text)) { m.status = 'That doesn\u2019t look like an iCloud shared album link (OK to edit).'; drawModal(true); return; }
      lastSig = '';
      closeModal();
      toast(text ? 'Looking for the album\u2026' : 'Album removed.');
      return;
    }
    if (m.what === 'key') {
      if (!text) { Prefs.set('tmdbKey', undefined); Data.keyChanged(); closeModal(); toast('Using the key from your build.'); return; }
      m.status = 'Checking the key…'; drawModal(true);
      Data.checkKey(text, function (err) {
        if (modal !== m) return;
        if (err && err.rejected) { m.status = 'TMDB didn’t accept that key. Check it and try again (OK to edit).'; drawModal(true); return; }
        Prefs.set('tmdbKey', text); Data.keyChanged(); lastSig = '';
        closeModal();
        toast(err ? 'Saved. Couldn’t reach TMDB to check it just now.' : 'Key saved. Picks are loading.');
      });
      return;
    }
    if (!text) { closeModal(); return; }
    m.status = 'Searching…'; drawModal(true);
    Data.findCity(text, function (err, list) {
      if (modal !== m) return;
      if (err || !list || !list.length) { m.status = err ? 'Couldn’t search just now. Try again (OK to edit).' : 'No city found by that name (OK to edit).'; drawModal(true); return; }
      modal = {type: 'choose', title: 'Which one?', what: 'city', i: 0,
        rows: list.slice(0, 7).map(function (c) { return {label: c.label, value: '', city: c}; })};
      drawModal();
    });
  }
  function modalKey(k) {
    var m = modal;
    if (m.type === 'detail') {
      if (k === 'back') closeModal();
      else if (k === 'left' || k === 'right') { m.b = m.b ? 0 : 1; drawModal(); }
      else if (k === 'ok') {
        if (m.b === 0) { closeModal(); open(m.p); }
        else { toggleList(m.p); lastSig = ''; drawModal(); changed(); }
      }
    } else if (m.type === 'choose') {
      var rows = chooseRows();
      if (k === 'back') closeModal();
      else if (k === 'up' && m.i > 0) { m.i--; drawModal(); }
      else if (k === 'down' && m.i < rows.length - 1) { m.i++; drawModal(); }
      else if (k === 'ok' && rows[m.i]) {
        if (m.what === 'services') { Prefs.setServiceOff(rows[m.i].key, !Prefs.serviceOff(rows[m.i].key)); lastSig = ''; drawModal(); changed(); }
        else if (m.what === 'city') {
          var c = rows[m.i].city;
          Prefs.setCity(c.city, c.lat, c.lon); Data.cityChanged(); lastSig = '';
          closeModal(); toast('Weather set to ' + c.label + '.');
        }
      }
    } else if (m.type === 'help') {
      if (k === 'back') closeModal();
      else if (k === 'ok') { closeModal(); if (window.FrameDevice && FrameDevice.settings) FrameDevice.settings(function (err) { if (err) toast('Open Settings with the remote’s Settings button.'); }); }
    } else if (m.type === 'input') {
      if (k === 'back') closeModal();
      else if (k === 'ok') { var i = document.getElementById('ffInput'); if (i) { try { i.focus(); } catch (e) {} } }
    }
  }
  /** The TV's on-screen keyboard shrinks the viewport; main.js then scales the stage down to fit. Below about
      85% the typing box moves to the top of the screen and grows, so what you type stays readable. */
  function imeFit() {
    if (!modalEl || !modal || modal.type !== 'input') return;
    var scale = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
    modalEl.className = 'ff-modal is-on' + (scale < 0.85 ? ' ime' : '');
  }
  function drawModal(keepInput) {
    if (!modalEl) return;
    var m = modal;
    if (!m) { modalEl.className = 'ff-modal'; modalEl.innerHTML = ''; return; }
    if (m.type === 'input' && keepInput) { var st = document.getElementById('ffStatus'); if (st) st.textContent = m.status; return; }
    var html = '';
    if (m.type === 'detail') {
      var p = m.p, i = info(p), year = i && i.d ? i.d.slice(0, 4) : '', bits = [];
      if (year) bits.push(year);
      if (i && i.r) bits.push('★ ' + i.r.toFixed(1));
      if (p.meta) bits.push(p.meta);
      var img = p.backdrop && !DEMO ? '<img class="ff-art" alt="" src="' + esc(Data.image(p.backdrop, 'w780')) + '" onerror="this.style.visibility=\'hidden\'">'
        : '<div class="ff-art" style="background:linear-gradient(135deg,' + esc(p.tint || '#3a4a55') + ',#0d1418)"></div>';
      html = '<div class="ff-sheet ff-detail">' + img + '<div class="ff-body"><div class="ff-title">' + esc(p.title) + '</div>'
        + '<div class="ff-bits">' + esc(bits.join('  ·  ')) + '</div>'
        + '<div class="ff-over">' + esc(i && i.o ? i.o : (i ? 'No description available.' : 'Loading details…')) + '</div>'
        + '<div class="ff-btns"><span class="ff-btn' + (m.b === 0 ? ' is-focus' : '') + '">Open in ' + esc(serviceName(p.app)) + '</span>'
        + '<span class="ff-btn' + (m.b === 1 ? ' is-focus' : '') + '">' + (inList(p) >= 0 ? 'Remove from My List' : 'Add to My List') + '</span></div></div></div>';
    } else if (m.type === 'help') {
      html = '<div class="ff-sheet ff-choose ff-help"><div class="ff-title">' + esc(m.title) + '</div>';
      for (var l = 0; l < m.lines.length; l++) html += '<div class="ff-line">' + esc(m.lines[l]) + '</div>';
      html += '<div class="ff-btns"><span class="ff-btn is-focus">' + esc(m.button) + '</span></div></div>';
    } else if (m.type === 'choose') {
      var rows = chooseRows();
      html = '<div class="ff-sheet ff-choose"><div class="ff-title">' + esc(m.title) + '</div>';
      for (var r = 0; r < rows.length; r++) {
        html += '<div class="ff-row' + (r === m.i ? ' is-focus' : '') + '"><span>' + esc(rows[r].label) + '</span><span class="ff-val">' + esc(rows[r].value) + '</span></div>';
      }
      if (!rows.length) html += '<div class="ff-over">No streaming apps were found on this TV.</div>';
      html += '</div>';
    } else {
      html = '<div class="ff-sheet ff-choose"><div class="ff-title">' + esc(m.what === 'key' ? T('TMDB key') : m.what === 'album' ? 'iPhone album' : T('City')) + '</div>'
        + '<input id="ffInput" class="ff-input" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="300">'
        + '<div class="ff-over" id="ffStatus">' + esc(m.status) + '</div></div>';
    }
    modalEl.innerHTML = html;
    modalEl.className = 'ff-modal is-on';
    imeFit();
  }

  // MARK: - Picture frame: paintings and photos behind a mat, changing every few minutes

  var frame = null, frameEl = null, frameTimer = 0, capTimer = 0, clockTimer = 0, seq = [], seqAt = 0;
  /** The order pictures play in: a shuffled bag, so each one shows once before any repeats, or plain 0..n-1.
      Reshuffling keeps the picture on screen out of the first slot, so you never see it twice in a row. */
  function reshuffle(keep) {
    var n = artList().length, i, j, t;
    seq = [];
    for (i = 0; i < n; i++) seq.push(i);
    if (shuffling()) {
      for (i = n - 1; i > 0; i--) {
        j = Math.floor(Math.random() * (i + 1));
        t = seq[i]; seq[i] = seq[j]; seq[j] = t;
      }
      if (n > 1 && keep !== undefined && seq[0] === keep) { t = seq[0]; seq[0] = seq[n - 1]; seq[n - 1] = t; }
    }
    seqAt = 0;
  }
  /** The next picture's index, `step` places on in the play order. */
  function step(by) {
    var n = artList().length;
    if (!n) return 0;
    if (seq.length !== n) reshuffle(frame && frame.i);
    seqAt += by;
    if (seqAt >= seq.length) { reshuffle(frame && frame.i); }
    else if (seqAt < 0) { seqAt = seq.length - 1; }
    return seq[seqAt];
  }
  function restartFrameTimer() {
    clearInterval(frameTimer);
    if (!frame) return;
    var secs = frame.saver && saverEverySec() ? saverEverySec() : everySec();
    frameTimer = setInterval(function () { if (frame && !document.hidden) framePic(step(1)); }, secs * 1000);
  }
  /** The pictures: what scripts/get_art.py put in app/art/, or else the bundled wallpapers. */
  /** The frame's pictures: the home screen's own wallpapers, your photos (from the photos folder and the iCloud
      album), and the downloaded paintings. Each source can be switched off in Settings. */
  function wallpaperPics() {
    return (window.CleanFrameWallpapers || []).filter(function (w) { return w && w.src; })
      .map(function (w) { return {src: w.src, title: w.name || '', artist: ''}; });
  }
  function artList() {
    var all = window.FREEFRAME_ART instanceof Array ? window.FREEFRAME_ART : [], a = [], i;
    if (pref('useWallpapers', true)) a = a.concat(wallpaperPics());
    for (i = 0; i < all.length; i++) {
      if (all[i].kind === 'painting' ? pref('usePaintings', false) : true) a.push(all[i]);
    }
    if (window.Album) a = a.concat(Album.photos());
    return a.length ? a : wallpaperPics();
  }
  function frameCaption(show) {
    var cap = frameEl && frameEl.querySelector('.ff-cap'), a = frame && artList()[frame.i];
    if (!cap || !a) return;
    clearTimeout(capTimer);
    cap.textContent = [a.title, a.artist, a.year].filter(function (x) { return !!x; }).join('  ·  ');
    cap.className = 'ff-cap' + (show && cap.textContent ? ' is-on' : '');
    if (show) capTimer = setTimeout(function () { cap.className = 'ff-cap'; }, 7000);
  }
  /** The clock and forecast are white over a photo; on bare white mat they have to turn dark to be readable. */
  function onWhiteNow(on) {
    if (!frameEl) return;
    frame && (frame.onWhite = !!on);
    var dark = on && mat() === 'white';
    frameEl.className = frameEl.className.replace(/ on-white/g, '') + (dark ? ' on-white' : '');
  }
  /** Shows picture i: loads it on the hidden layer, then fades the two layers over. A picture that won't load is skipped. */
  function framePic(i, tries) {
    var list = artList();
    if (!frame || !list.length) return;
    frame.i = (i % list.length + list.length) % list.length;
    var pics = frameEl.querySelectorAll('.ff-pic'), back = pics[frame.layer ? 0 : 1], front = pics[frame.layer ? 1 : 0], mine = frame;
    back.onload = function () {
      if (frame !== mine) return;
      var onWhite = applyFit(back, true);
      applyFit(front, false);
      onWhiteNow(onWhite);
      frame.layer = frame.layer ? 0 : 1;
      frameCaption(!frame.saver);
    };
    back.onerror = function () { if (frame === mine && (tries || 0) < list.length) framePic(step(1), (tries || 0) + 1); };
    back.src = list[frame.i].src;
  }
  /** White: a pure white border of two inches on every side, the picture filling the rest. None: the whole screen. */
  /** The clock on the frame. Settings tab > Clock on frame:
      'analog' a big face in the top-left corner with the time and weather beneath it, 'border' the old small line. */
  function drawClock() {
    if (!frameEl) return;
    var how = clockMode(), small = frameEl.querySelector('.ff-clock'), big = frameEl.querySelector('.ff-face');
    if (small) {
      small.className = 'ff-clock' + (how === 'border' ? ' is-on' : '');
      var w = how === 'border' && weather();
      small.textContent = how === 'border' ? clockNow() + (w ? '   ' + w.temp : '') : '';
    }
    if (!big) return;
    big.className = 'ff-face' + (how === 'analog' ? ' is-on' : '');
    if (how !== 'analog') return;
    var now = new Date(), hours = now.getHours() % 12, mins = now.getMinutes(), secs = now.getSeconds();
    hand(big, 'hour', hours * 30 + mins * 0.5);
    hand(big, 'min', mins * 6 + secs * 0.1);
    hand(big, 'sec', secs * 6);
    var wx = weather(), digital = big.querySelector('.ff-digital'), under = big.querySelector('.ff-under');
    if (digital) digital.textContent = clockNow();
    if (under) under.textContent = wx ? wx.temp + '   ' + wx.text : '';
  }
  // MARK: - Forecast panel, bottom-right of the frame

  var PARTS = [{label: 'Morning', hour: 9}, {label: 'Afternoon', hour: 15}, {label: 'Evening', hour: 20}];
  var DAY_NAMES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

  /** One of four shapes for a WMO weather code: sun, cloud, rain or snow. */
  function wxKind(code, isDay) {
    code = +code;
    if (code >= 71 && code <= 77) return 'snow';
    if (code === 85 || code === 86) return 'snow';
    if (code >= 51 && code <= 67) return 'rain';
    if (code >= 80 && code <= 82) return 'rain';
    if (code >= 95) return 'rain';
    if (code === 0 || code === 1) return isDay === false ? 'moon' : 'sun';
    return 'cloud';
  }
  function wxIcon(kind) {
    var cloud = '<path d="M17 31h20a7 7 0 0 0 .6-14 11 11 0 0 0-20.9 3A6 6 0 0 0 17 31z"/>';
    if (kind === 'sun') {
      var rays = '';
      for (var i = 0; i < 8; i++) rays += '<line x1="24" y1="4" x2="24" y2="9" transform="rotate(' + (i * 45) + ' 24 24)"/>';
      return '<g class="wx-sun"><circle cx="24" cy="24" r="8.5"/><g class="wx-ray" stroke-width="2.6" stroke-linecap="round">' + rays + '</g></g>';
    }
    if (kind === 'moon') return '<path d="M30 10a14 14 0 1 0 8 13 11 11 0 0 1-8-13z"/>';
    if (kind === 'cloud') return '<g class="wx-cloud">' + cloud + '</g>';
    if (kind === 'rain') {
      return '<g class="wx-cloud">' + cloud + '</g><g class="wx-drop" stroke-width="2.6" stroke-linecap="round">'
        + '<line x1="20" y1="35" x2="18" y2="41"/><line x1="27" y1="35" x2="25" y2="41"/><line x1="34" y1="35" x2="32" y2="41"/></g>';
    }
    return '<g class="wx-cloud">' + cloud + '</g><g class="wx-flake" stroke-width="2.6" stroke-linecap="round">'
      + '<line x1="19" y1="36" x2="19" y2="42"/><line x1="16.5" y1="37.5" x2="21.5" y2="40.5"/><line x1="21.5" y1="37.5" x2="16.5" y2="40.5"/>'
      + '<line x1="30" y1="36" x2="30" y2="42"/><line x1="27.5" y1="37.5" x2="32.5" y2="40.5"/><line x1="32.5" y1="37.5" x2="27.5" y2="40.5"/></g>';
  }
  function iconHtml(code, isDay) {
    return '<svg class="wx-ico" viewBox="0 0 48 48" aria-hidden="true">' + wxIcon(wxKind(code, isDay)) + '</svg>';
  }
  /** The hour nearest `hour` o'clock today, out of everything the forecast gave us. */
  function hourAt(hours, hour) {
    var want = new Date(); want.setHours(hour, 0, 0, 0);
    var target = want.getTime(), best = null, gap = Infinity;
    for (var i = 0; i < hours.length; i++) {
      var d = Math.abs(hours[i].at - target);
      if (d < gap) { gap = d; best = hours[i]; }
    }
    return gap <= 3 * 3600000 ? best : null;
  }
  function drawForecast() {
    var node = frameEl && frameEl.querySelector('.ff-wx');
    if (!node) return;
    var w = hasEngine && showWeather() && pref('frameWx', true) ? Data.weather : null;
    if (!w || w.temp === undefined || w.temp === null) { node.className = 'ff-wx'; node.innerHTML = ''; return; }
    var hours = w.allHours || w.hours || [], html = '<div class="wx-row">', i, cell;
    for (i = 0; i < PARTS.length; i++) {
      cell = hourAt(hours, PARTS[i].hour);
      html += '<div class="wx-cell"><div class="wx-when">' + PARTS[i].label + '</div>'
        + (cell ? iconHtml(cell.code, cell.day) + '<div class="wx-temp">' + esc(Data.degrees(cell.temp)) + '</div>'
                : '<div class="wx-none">\u2014</div>') + '</div>';
    }
    html += '</div><div class="wx-row wx-days">';
    var days = (w.days || []).slice(0, 3);
    for (i = 0; i < days.length; i++) {
      html += '<div class="wx-cell"><div class="wx-when">' + DAY_NAMES[new Date(days[i].at).getDay()] + '</div>'
        + iconHtml(days[i].code, true)
        + '<div class="wx-temp"><span class="wx-hi">' + esc(Data.degrees(days[i].max)) + '</span>'
        + '<span class="wx-lo">' + esc(Data.degrees(days[i].min)) + '</span></div></div>';
    }
    html += '</div>';
    node.innerHTML = html;
    node.className = 'ff-wx is-on';
  }

  function hand(root, name, degrees) {
    var node = root.querySelector('.ff-' + name);
    if (node) node.setAttribute('transform', 'rotate(' + degrees.toFixed(2) + ' 100 100)');
  }
  /** The clock: three hands and the pin they turn on, with no dial behind them. Drawn once when the frame opens. */
  function faceHtml() {
    return '<div class="ff-face"><svg class="ff-dial" viewBox="0 0 200 200" aria-hidden="true">'
      + '<g class="ff-hands">'
      + '<line class="ff-hand ff-hour" x1="100" y1="112" x2="100" y2="46" stroke-width="8" stroke-linecap="round"/>'
      + '<line class="ff-hand ff-min" x1="100" y1="118" x2="100" y2="22" stroke-width="6" stroke-linecap="round"/>'
      + '<line class="ff-hand ff-sec" x1="100" y1="124" x2="100" y2="16" stroke-width="2.5" stroke-linecap="round"/>'
      + '<circle class="ff-pin" cx="100" cy="100" r="5.5"/></g></svg>'
      + '<div class="ff-digital"></div><div class="ff-under"></div></div>';
  }

  function frameMat() {
    if (!frameEl) return;
    var b = mat() === 'white' ? borderPx() : 0, pics = frameEl.querySelectorAll('.ff-pic'), cap = frameEl.querySelector('.ff-cap');
    var clock = frameEl.querySelector('.ff-clock');
    if (clock) { clock.style.height = (b || 52) + 'px'; clock.style.lineHeight = (b || 52) + 'px'; clock.style.left = (b + 12) + 'px'; }
    var face = frameEl.querySelector('.ff-face');
    if (face) { face.style.left = (b + 46) + 'px'; face.style.top = (b + 46) + 'px'; }
    var wx = frameEl.querySelector('.ff-wx');
    if (wx) { wx.style.right = (b + 46) + 'px'; wx.style.bottom = (b + 40) + 'px'; }
    frameEl.className = 'ff-frame is-on mat-' + mat();
    var shown = null;
    for (var i = 0; i < pics.length; i++) {
      pics[i].style.left = b + 'px'; pics[i].style.top = b + 'px';
      pics[i].style.width = (1920 - 2 * b) + 'px'; pics[i].style.height = (1080 - 2 * b) + 'px';
      var on = /is-on/.test(pics[i].className), white = applyFit(pics[i], on);
      if (on) shown = white;
    }
    if (shown !== null) onWhiteNow(shown);
    if (cap) { cap.style.height = (b || 52) + 'px'; cap.style.lineHeight = (b || 52) + 'px'; cap.style.right = (b + 12) + 'px'; }
  }
  function openFrame(asSaver) {
    if (!frameEl || frame || !artList().length) return false;
    frame = {i: -1, layer: 0, saver: !!asSaver};
    reshuffle();
    frameEl.innerHTML = '<div class="ff-mat"><img class="ff-pic" alt=""><img class="ff-pic" alt=""></div>'
      + faceHtml() + '<div class="ff-wx"></div><div class="ff-clock"></div><div class="ff-cap"></div>';
    frameMat();
    drawClock();
    drawForecast();
    clockTimer = setInterval(drawClock, 1000);
    framePic(step(0));
    restartFrameTimer();
    return true;
  }
  function closeFrame() {
    if (!frame) return;
    frame = null;
    clearInterval(frameTimer);
    clearInterval(clockTimer);
    frameEl.className = 'ff-frame'; frameEl.innerHTML = '';
    armSaver();
  }
  function frameKey(k) {
    if (k === 'back') closeFrame();
    else if (k === 'left') framePic(step(-1));
    else if (k === 'right') framePic(step(1));
    else if (k === 'up' || k === 'down') { setPref('frameMat', next(MATS, mat())); frameMat(); lastSig = ''; }
    else if (k === 'ok') frameCaption(true);
  }

  // MARK: - Night dimming and screensaver

  var dimEl = null, saverEl = null, saverOn = false, saverTimer = 0, saverMove = 0;
  function night() { return hasEngine ? Data.isNight(Date.now()) : (new Date().getHours() >= 19 || new Date().getHours() < 6); }
  function applyDim() {
    if (!dimEl) return;
    var d = pref('dim', 'auto');
    dimEl.className = 'ff-dim' + (d === 'on' || (d === 'auto' && night()) ? ' is-on' : '');
  }
  function clockNow() {
    if (hasEngine) { try { return Data.time(Date.now()); } catch (e) {} }
    var n = new Date(), m = n.getMinutes();
    return n.getHours() + ':' + (m < 10 ? '0' : '') + m;
  }
  function drawSaver() {
    if (!saverEl || !saverOn) return;
    var w = weather();
    saverEl.innerHTML = '<div class="ff-saver-box" style="left:' + Math.round(120 + Math.random() * 1100) + 'px;top:' + Math.round(100 + Math.random() * 620) + 'px">'
      + '<div class="ff-saver-time">' + esc(clockNow()) + '</div>' + (w ? '<div class="ff-saver-sub">' + esc(w.temp + '  ' + w.text) + '</div>' : '') + '</div>';
  }
  function showSaver(on) {
    if (!saverEl || saverOn === on) return;
    saverOn = on;
    clearInterval(saverMove);
    saverEl.className = 'ff-saver' + (on ? ' is-on' : '');
    if (on) { drawSaver(); saverMove = setInterval(drawSaver, 60000); } else saverEl.innerHTML = '';
  }
  function armSaver() {
    clearTimeout(saverTimer);
    var mins = pref('saver', 10);
    if (!mins) return;
    saverTimer = setTimeout(function () { if (!document.hidden && !modal && !frame) startSaver(); else armSaver(); }, mins * 60000);
  }
  /** Idle: the picture frame, or the clock on black (Settings > Screensaver shows). */
  function startSaver() { if (pref('saverStyle', 'art') !== 'art' || !openFrame(true)) showSaver(true); }
  function sleeping() { return saverOn || (!!frame && frame.saver); }
  /** Any key: wakes the screensaver (and that key does nothing else), and starts the idle count again. */
  function wake() {
    armSaver();
    if (!sleeping()) return false;
    if (frame && frame.saver) closeFrame();
    showSaver(false);
    return true;
  }

  // MARK: - Drawing the shelf

  function cardHtml(c, i) {
    if (c.type === 'pick') {
      var p = c.p, img = p.backdrop && !DEMO ? '<img class="pk-img" alt="" src="' + esc(Data.image(p.backdrop, 'w780')) + '" onerror="this.parentNode.className+=\' no-img\'">'
        : '<div class="pk-img" style="background:linear-gradient(135deg,' + esc(p.tint || '#3a4a55') + ',#0d1418)"></div>';
      return '<div class="pk-card" data-z="pick" data-i="' + i + '">' + img + '<div class="pk-scrim"></div><div class="pk-text"><div class="pk-title">'
        + esc(p.title) + '</div>' + (p.meta ? '<div class="pk-meta">' + esc(p.meta) + '</div>' : '') + '</div></div>';
    }
    return '<div class="pk-card pk-info' + (c.type === 'set' ? ' pk-set' : '') + '" data-z="pick" data-i="' + i + '"><div class="pk-k">' + esc(c.t) + '</div><div class="pk-big">'
      + esc(c.type === 'set' ? c.v : c.big) + '</div><div class="pk-sub">' + esc(c.sub || '') + '</div>' + (c.note ? '<div class="pk-note">' + esc(c.note) + '</div>' : '') + '</div>';
  }

  /** Draws the shelf. active: the remote is in it. visible: false hides it (list layout, other screens). */
  function render(active, visible) {
    if (!el) return;
    var list = tabs(), at = current(list), tab = list[at], cards = tab.cards;
    el.className = 'picks' + (visible ? ' is-on' : '') + (active ? ' is-awake' : '');
    if (!visible) return;
    idx = Math.max(0, Math.min(idx, cards.length - 1));
    var s = '';
    for (var t = 0; t < list.length; t++) {
      s += '<span class="pk-tab' + (t === at ? ' is-on' : '') + (t === at && active && level === 'tabs' ? ' is-focus' : '') + '">' + esc(list[t].name) + '</span>';
    }
    if (strip.innerHTML !== s) strip.innerHTML = s;
    var sig = tab.id + '|' + cards.map(function (c) { return c.type === 'pick' ? keyOf(c.p) + (c.p.backdrop || '') + c.p.title : c.t + c.big + c.v + c.sub + (c.note || ''); }).join('|');
    if (sig !== lastSig) {
      lastSig = sig;
      var html = '';
      for (var i = 0; i < cards.length; i++) html += cardHtml(cards[i], i);
      track.innerHTML = html;
    }
    var focus = active && level === 'cards' ? idx : -1;
    if (idx < first) first = idx;
    else if (idx >= first + VISIBLE) first = idx - VISIBLE + 1;
    first = Math.max(0, Math.min(first, Math.max(0, cards.length - VISIBLE)));
    track.style.transform = 'translateX(' + (-first * PITCH) + 'px)';
    var nodes = track.children;
    for (var c = 0; c < nodes.length; c++) {
      var base = nodes[c].className.replace(/ is-focus| is-off/g, '');
      nodes[c].className = base + (c === focus ? ' is-focus' : '') + (c < first || c >= first + VISIBLE ? ' is-off' : '');
    }
  }

  // MARK: - Keys

  /** A key while the remote is in the shelf. Returns 'up' or 'down' when focus leaves it, else ''. */
  function shelfKey(k) {
    var list = tabs(), at = current(list), cards = list[at].cards;
    if (level === 'tabs') {
      if (k === 'left' && at > 0) { tabId = list[at - 1].id; idx = 0; first = 0; }
      else if (k === 'right' && at < list.length - 1) { tabId = list[at + 1].id; idx = 0; first = 0; }
      else if (k === 'up') return 'up';
      else if ((k === 'down' || k === 'ok') && cards.length) level = 'cards';
      else if (k === 'down') return 'down';
      return '';
    }
    if (k === 'left' && idx > 0) idx--;
    else if (k === 'right' && idx < cards.length - 1) idx++;
    else if (k === 'up') level = 'tabs';
    else if (k === 'down') return 'down';
    else if (k === 'ok' && cards[idx]) {
      if (cards[idx].type === 'pick') openDetail(cards[idx].p);
      else if (cards[idx].type === 'set') settingAction(cards[idx].id);
    }
    return '';
  }
  /** Every key goes through here first (main.js press). True when an overlay or the screensaver took it. */
  function key(k) {
    if (wake()) return true;
    if (frame) { frameKey(k); return true; }
    if (modal) { modalKey(k); return true; }
    return false;
  }

  // MARK: - Start

  function refresh() { if (hasEngine) Data.refresh(); }
  function readApps() { TV.apps(function (list) { Data.setApps(list || []); refresh(); changed(); }); }
  function make(cls) { var n = document.createElement('div'); n.className = cls; (document.getElementById('pkToast') || document.body).parentNode.appendChild(n); return n; }

  function start() {
    el = document.getElementById('picks');
    track = document.getElementById('picksTrack');
    strip = document.getElementById('picksLabel');
    toastEl = document.getElementById('pkToast');
    frameEl = make('ff-frame'); dimEl = make('ff-dim'); modalEl = make('ff-modal'); saverEl = make('ff-saver');
    applyDim(); armSaver();
    setInterval(function () { applyDim(); }, 60000);
    // Before main.js sees a key: wake the screensaver, and leave typing to the text box.
    window.addEventListener('resize', imeFit);
    window.addEventListener('keydown', function (ev) {
      var typing = modal && modal.type === 'input' && document.activeElement && document.activeElement.id === 'ffInput';
      if (sleeping()) { wake(); ev.preventDefault(); ev.stopImmediatePropagation(); return; }
      armSaver();
      if (!typing) return;
      ev.stopImmediatePropagation();
      var c = ev.keyCode;
      if (c === 13 || c === 65376) { ev.preventDefault(); submitInput(); }          // Enter, or the TV keyboard's Done
      else if (c === 27 || c === 10009 || c === 65385) { ev.preventDefault(); closeModal(); }   // Esc, Back, the keyboard's Cancel
    }, true);
    if (window.Album) {
      Album.onChange(function () { lastSig = ''; if (frame) framePic(frame.i); changed(); });
      Album.start();
    }
    if (!hasEngine || DEMO) { setTimeout(changed, 0); return; }
    if (Prefs.cards() < 6) Prefs.set('cards', 6);   // the engine's widest choice: more titles for the tabs
    if (TV.canReturnHome) TV.returnHome(Prefs.homeReturns());
    Data.onChange(function () { wantInfo(pool()); drawForecast(); changed(); });
    readApps();
    setInterval(refresh, 15 * 60000);
    // Back from an app: the weather and picks may be stale, and apps may have been installed or removed.
    document.addEventListener('visibilitychange', function () { if (!document.hidden) { armSaver(); applyDim(); readApps(); } else { showSaver(false); if (frame && frame.saver) closeFrame(); } });
  }

  window.FreeFrame = {
    start: start,
    hasShelf: function () { return hasEngine || DEMO_MODE; },
    weather: weather,
    render: render,
    key: key,
    shelfKey: shelfKey,
    enter: function (from) { var t = tabs(), c = t[current(t)].cards; level = from === 'top' || !c.length ? 'tabs' : 'cards'; },
    focusCard: function (i) { level = 'cards'; idx = i; },
    toast: toast,
    onChange: function (fn) { listeners.push(fn); },
    // For checks and the preview.
    state: function () { var t = tabs(); return {tab: tabId, level: level, index: idx, tabs: t.map(function (x) { return x.id; }), modal: modal ? modal.type : '', saver: sleeping(), frame: frame ? {i: frame.i, saver: frame.saver, mat: mat(), border: borderPx(), count: artList().length, fit: picFit(), onWhite: !!frame.onWhite} : null, dim: !!dimEl && /is-on/.test(dimEl.className), list: local.list.length, recent: local.recent.length}; },
    idle: function () { startSaver(); },
    /** The Picture frame button: true when FreeFrame's own frame opened (else main.js asks Samsung's Art Mode). */
    frame: function () { return pref('artButton', 'frame') === 'frame' && openFrame(false); }
  };
}());
