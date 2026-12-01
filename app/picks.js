/*
 * FreeFrame bridge: Free My TV's engine (fmtv/: Data, TV, Prefs) inside CleanFrame's home.
 *  - weather for the caption next to the clock (Open-Meteo, every 30 min, no key);
 *  - "Trending on your apps": this hour's picks from TMDB, only titles on streaming apps this TV has (needs a free
 *    TMDB key in config.properties), drawn as a row of glass cards above the dock.
 * main.js owns focus and rendering order; this file only draws #picks and answers what it has.
 * Plain ES5, like the rest of the TV runtime.
 */
(function () {
  'use strict';

  var MAX = 10, CARD = 288, PITCH = 304, VISIBLE = 5;
  var CONFIG = window.CONFIG || {};
  var hasEngine = typeof window.Data !== 'undefined' && typeof window.TV !== 'undefined';
  var listeners = [], el = null, track = null, label = null, toastEl = null, toastTimer = 0;
  var first = 0, lastSig = '', opening = '';

  /* Preview only (a desktop browser with ?demo): sample picks, so the row can be seen without a key or network. */
  var DEMO = !window.tizen && /[?&]demo\b/.test(location.search) ? [
    {id: 1, kind: 'tv', title: 'The Quiet Coast', meta: 'Series · Drama · Netflix', app: 'netflix', tint: '#38566b'},
    {id: 2, kind: 'movie', title: 'Northern Lights', meta: 'Documentary · 1h 42m · Prime Video', app: 'prime', tint: '#4a3d63'},
    {id: 3, kind: 'tv', title: 'Harbour Street', meta: 'Series · Crime · Disney+', app: 'disney', tint: '#6b4a38'},
    {id: 4, kind: 'movie', title: 'Paper Planes', meta: 'Comedy · 1h 36m · Apple TV', app: 'appletv', tint: '#2f5d4e'},
    {id: 5, kind: 'movie', title: 'Glass Mountain', meta: 'Thriller · 2h 4m · Netflix', app: 'netflix', tint: '#5e5a36'},
    {id: 6, kind: 'tv', title: 'Long Weekend', meta: 'Series · Comedy · Max', app: 'max', tint: '#5b3346'}
  ] : null;
  var DEMO_WEATHER = DEMO ? {temp: '21°', text: 'Partly Cloudy', range: 'H 24°  L 15°'} : null;

  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function changed() { for (var i = 0; i < listeners.length; i++) listeners[i](); }

  /** The picks the row shows: detailed, on an app this TV has. */
  function picks() {
    if (DEMO) return DEMO;
    if (!hasEngine || CONFIG.showPicks === false || !Data.hasKey()) return [];
    var all = Data.showcase(), out = [];
    for (var i = 0; i < all.length && out.length < MAX; i++) {
      var p = all[i];
      if (p.detailed && p.app && Data.appFor(p.app) && p.backdrop) out.push(p);
    }
    return out;
  }

  function weather() {
    if (DEMO_WEATHER) return DEMO_WEATHER;
    if (!hasEngine || CONFIG.showWeather === false) return null;
    var w = Data.weather;
    if (!w || w.temp === undefined || w.temp === null) return null;
    return {temp: Data.degrees(w.temp), text: Data.condition(w.code, w.isDay),
      range: 'H ' + Data.degrees(w.max) + '  L ' + Data.degrees(w.min)};
  }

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
      if (!ok) toast('Couldn’t open ' + (app.title || p.service || 'the app') + '.');
    });
  }

  /** Opens a pick in its app, on its own page where the TV's app takes one (as Free My TV's openTarget). */
  function open(i) {
    var p = picks()[i];
    if (!p) return;
    if (DEMO) { toast('Preview: this would open ' + p.title + '.'); return; }
    var app = Data.appFor(p.app);
    if (!app) { toast('That app is no longer on this TV.'); return; }
    if (!TV.takesTitle(p.app)) { launch(p, app); return; }
    var mine = p.kind + ':' + p.id;
    if (opening === mine) return;
    opening = mine;
    Data.titleLink(p, function (link) {
      if (opening !== mine) return;
      launch(p, app, link ? {link: link, service: p.app} : null);
    });
  }

  function cardHtml(p, i) {
    var img = DEMO ? '<div class="pk-img" style="background:linear-gradient(135deg,' + p.tint + ',#0d1418)"></div>'
      : '<img class="pk-img" alt="" src="' + esc(Data.image(p.backdrop, 'w780')) + '">';
    return '<div class="pk-card" data-z="pick" data-i="' + i + '" data-action="pick.' + i + '">' + img
      + '<div class="pk-scrim"></div><div class="pk-text"><div class="pk-title">' + esc(p.title) + '</div>'
      + (p.meta ? '<div class="pk-meta">' + esc(p.meta) + '</div>' : '') + '</div></div>';
  }

  /** Draws the row. focus: the focused card's index, or -1. visible: false hides it (list layout, sheets). */
  function render(focus, visible) {
    if (!el) return;
    var list = picks(), show = visible && list.length > 0;
    el.className = 'picks' + (show ? ' is-on' : '') + (focus >= 0 ? ' is-awake' : '');
    if (!show) return;
    var sig = list.map(function (p) { return p.kind + p.id + (p.backdrop || '') + p.title; }).join('|');
    if (sig !== lastSig) {
      lastSig = sig;
      var html = '';
      for (var i = 0; i < list.length; i++) html += cardHtml(list[i], i);
      track.innerHTML = html;
      first = 0;
    }
    if (focus >= 0) {
      if (focus < first) first = focus;
      else if (focus >= first + VISIBLE) first = focus - VISIBLE + 1;
    }
    first = Math.max(0, Math.min(first, Math.max(0, list.length - VISIBLE)));
    track.style.transform = 'translateX(' + (-first * PITCH) + 'px)';
    var cards = track.children;
    for (var c = 0; c < cards.length; c++) cards[c].className = 'pk-card' + (c === focus ? ' is-focus' : '') + (c < first || c >= first + VISIBLE ? ' is-off' : '');
    label.textContent = 'Trending on your apps';
  }

  function refresh() { if (hasEngine) Data.refresh(); }

  function start() {
    el = document.getElementById('picks');
    track = document.getElementById('picksTrack');
    label = document.getElementById('picksLabel');
    toastEl = document.getElementById('pkToast');
    if (!hasEngine || DEMO) { setTimeout(changed, 0); return; }
    Data.onChange(changed);
    TV.apps(function (list) { Data.setApps(list || []); refresh(); changed(); });
    setInterval(refresh, 15 * 60000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) refresh(); });
  }

  window.FreeFrame = {
    start: start,
    count: function () { return picks().length; },
    weather: weather,
    render: render,
    open: open,
    toast: toast,
    onChange: function (fn) { listeners.push(fn); },
    CARD: CARD
  };
}());
