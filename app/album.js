/*
 * FreeFrame: photos from an iCloud Shared Album, so pictures can be added from the iPhone with no laptop.
 *
 * Apple publishes no documented API for this. The calls below are the ones the iCloud web viewer itself makes:
 *   POST https://p<NN>-sharedstreams.icloud.com/<token>/sharedstreams/webstream   -> the photo list
 *   POST .../sharedstreams/webasseturls                                           -> short-lived real image URLs
 * A first call to any partition answers 330 with the right host when we guessed wrong.
 * Because it is undocumented it can break without warning, so every failure is reported in Settings rather than
 * swallowed, and the frame always falls back to the local photos and paintings.
 *
 * Asset URLs expire after roughly an hour, so the list is refetched periodically; nothing is cached to disk
 * except the album token itself.
 */
(function () {
  'use strict';

  var HOSTS = ['p23', 'p01', 'p52', 'p43', 'p63', 'p71', 'p97'];
  var REFRESH = 25 * 60000, RETRY = 5 * 60000, WANT = 1500, MAX = 60;
  var LS = 'freeframe.album.v1';

  var token = '', host = '', photos = [], state = 'off', message = '', at = 0, busy = false, listeners = [];

  function changed() { for (var i = 0; i < listeners.length; i++) listeners[i](); }
  function save() { try { localStorage.setItem(LS, JSON.stringify({ token: token })); } catch (e) {} }

  /** The album token out of whatever the person pasted: a full link, or the token on its own. */
  function parse(text) {
    var s = String(text || '').trim();
    if (!s) return '';
    var hash = s.indexOf('#');
    if (hash >= 0) s = s.slice(hash + 1);
    s = s.replace(/[?&].*$/, '').replace(/\/+$/, '');
    var bits = s.split('/');
    s = bits[bits.length - 1];
    return /^[A-Za-z0-9_-]{8,64}$/.test(s) ? s : '';
  }

  /** The album to use: what was typed on the TV if anything was, else the link built in from config.properties. */
  function initial() {
    var stored = null;
    try { stored = JSON.parse(localStorage.getItem(LS)); } catch (e) { stored = null; }
    if (stored && stored.token) return stored.token;        // a link typed on the TV wins
    return parse((window.CONFIG || {}).icloudAlbum || '');  // else the one built in from config.properties
  }
  token = initial();
  if (token) state = 'loading';

  function post(url, body, done) {
    var x = new XMLHttpRequest(), over = false;
    function end(status, json, raw) { if (!over) { over = true; done(status, json, raw); } }
    try { x.open('POST', url, true); } catch (e) { end(0, null, ''); return; }
    x.timeout = 20000;
    x.setRequestHeader('Content-Type', 'text/plain');
    x.onreadystatechange = function () {
      if (x.readyState !== 4) return;
      var json = null;
      try { json = JSON.parse(x.responseText); } catch (e) {}
      end(x.status, json, x.responseText || '');
    };
    x.ontimeout = x.onerror = function () { end(0, null, ''); };
    try { x.send(JSON.stringify(body)); } catch (e) { end(0, null, ''); }
  }

  function base(h) { return 'https://' + h + '-sharedstreams.icloud.com/' + token + '/sharedstreams/'; }

  /** Finds the partition that serves this album, then hands back its photo list. */
  function stream(tries, done) {
    var h = host || HOSTS[tries] || '';
    if (!h) { done('No answer from any of the ' + HOSTS.length + ' iCloud servers (step 1): no internet, or blocked.', null); return; }
    post(base(h) + 'webstream', { streamCtag: null }, function (status, json, raw) {
      if (status === 330 && json && json['X-Apple-MMe-Host']) {
        host = String(json['X-Apple-MMe-Host']).split('-')[0];
        stream(tries, done);
        return;
      }
      if (status === 200 && json && json.photos) { host = h; done(null, json); return; }
      if (status === 400 || status === 403 || status === 404) {
        done('iCloud refused the album (step 1, ' + status + ' from ' + h + '). Link may be wrong, or Public Website off.', null);
        return;
      }
      if (status === 0 && !host && tries + 1 < HOSTS.length) { stream(tries + 1, done); return; }
      done(status === 0 ? 'No answer from ' + h + ' (step 1): reached nothing at all, so no internet or blocked.'
        : 'iCloud answered ' + status + ' at step 1 (' + h + ').', null);
    });
  }

  /** Every derivative of a photo, as checksum -> width. Which one we end up with depends on what iCloud returns. */
  function derivatives(photo) {
    var d = photo.derivatives || {}, keys = Object.keys(d), out = [];
    for (var i = 0; i < keys.length; i++) {
      var item = d[keys[i]], w = +(item.width || keys[i]) || 0;
      if (item.checksum && w) out.push({ checksum: item.checksum, width: w });
    }
    return out;
  }
  /** Nearest WANT pixels wide, preferring a little too big over too small. */
  function nearest(list) {
    var best = null, bestGap = Infinity;
    for (var i = 0; i < list.length; i++) {
      var w = list[i].width, gap = w >= WANT ? w - WANT : (WANT - w) * 3;
      if (gap < bestGap) { bestGap = gap; best = list[i]; }
    }
    return best;
  }
  function year(photo) {
    var d = photo.dateCreated || photo.batchDateCreated || '';
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d));
    if (!m) return '';
    return ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
      'November', 'December'][+m[2] - 1] + ' ' + m[1];
  }

  function build(list, done) {
    var wanted = [], owner = {}, meta = {}, i, j;
    for (i = 0; i < list.length && wanted.length < MAX; i++) {
      var parts = derivatives(list[i]), guid = list[i].photoGuid;
      if (!parts.length || !guid) continue;
      wanted.push(guid);
      meta[guid] = { title: String(list[i].caption || '').slice(0, 120), artist: '', year: year(list[i]) };
      for (j = 0; j < parts.length; j++) owner[parts[j].checksum] = { guid: guid, width: parts[j].width };
    }
    if (!wanted.length) { done('iCloud answered, but listed no usable photos (' + list.length + ' entries seen).', []); return; }
    post(base(host) + 'webasseturls', { photoGuids: wanted }, function (status, json) {
      if (status !== 200 || !json || !json.items) {
        done(status === 0 ? 'Album found (' + wanted.length + ' photos) but step 2 got no answer from iCloud.'
          : 'Album found (' + wanted.length + ' photos) but iCloud answered ' + status + ' at step 2.', []);
        return;
      }
      // Keep whatever sizes iCloud actually returned, then take the best one per photo: asking for a size it
      // decides not to send must never lose the photo.
      var got = {}, keys = Object.keys(json.items), k;
      for (k = 0; k < keys.length; k++) {
        var item = json.items[keys[k]], who = owner[keys[k]];
        if (!item || !who || !item.url_location || !item.url_path) continue;
        (got[who.guid] = got[who.guid] || []).push({ width: who.width, src: 'https://' + item.url_location + item.url_path });
      }
      var out = [];
      for (k = 0; k < wanted.length; k++) {
        var pickFor = got[wanted[k]] && nearest(got[wanted[k]]);
        if (pickFor) out.push({ src: pickFor.src, title: meta[wanted[k]].title, artist: '', year: meta[wanted[k]].year, album: true });
      }
      done(out.length ? null : 'Step 2 answered but gave no image addresses (' + keys.length + ' items for ' + wanted.length + ' photos).', out);
    });
  }

  function refresh(force) {
    if (busy || !token) return;
    if (!force && at && Date.now() - at < (state === 'error' ? RETRY : REFRESH)) return;
    busy = true;
    if (state !== 'ok') { state = 'loading'; message = ''; changed(); }
    stream(0, function (err, body) {
      if (err) { busy = false; at = Date.now(); state = 'error'; message = err; changed(); return; }
      build(body.photos || [], function (err2, list) {
        busy = false; at = Date.now();
        if (err2 && !list.length) { state = 'error'; message = err2; }
        else { photos = list; state = 'ok'; message = ''; }
        changed();
      });
    });
  }

  window.Album = {
    /** '' clears the album. Returns false when the text isn't a shared-album link. */
    set: function (text) {
      var next = parse(text);
      if (text && !next) return false;
      token = next; host = ''; photos = []; at = 0;
      state = token ? 'loading' : 'off'; message = '';
      save(); changed();
      if (token) refresh(true);
      return true;
    },
    has: function () { return !!token; },
    token: function () { return token; },
    photos: function () { return photos; },
    status: function () { return { state: state, message: message, count: photos.length }; },
    refresh: refresh,
    onChange: function (fn) { listeners.push(fn); },
    start: function () {
      if (token) refresh(true);
      setInterval(function () { if (!document.hidden) refresh(false); }, 60000);
      document.addEventListener('visibilitychange', function () { if (!document.hidden) refresh(false); });
    }
  };
}());
