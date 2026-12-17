// VidRift – vložené video na cizí stránce (jako YouTube).
// Přehrát jde i bez přihlášení; rychlost, kvalita, titulky a další nastavení až po přihlášení na VidRiftu.
(function () {
  'use strict';
  var SB = 'https://okcnditfcurqegbeshqc.supabase.co';
  var KEY = 'sb_publishable_0eDwvgDTjx5k1V3c31M05A_UhwDZ-Xx';
  var $ = function (id) { return document.getElementById(id); };
  var em = $('em'), v = $('v'), title = $('em-t'), seek = $('em-seek');
  var id = new URLSearchParams(location.search).get('v') || '';
  if (!/^[0-9a-f-]{36}$/.test(id)) { title.textContent = 'Video nenalezeno'; $('em-play').hidden = true; return; }
  var page = 'https://vidriftvideo.netlify.app/#/v/' + id;
  ['em-link', 'em-vr', 'gate-go'].forEach(function (k) { $(k).href = page; });
  var dur = function (s) { s = Math.floor(s || 0); var h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60; return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (x < 10 ? '0' : '') + x; };

  fetch(SB + '/rest/v1/videos?select=title,thumb_path,duration_s&id=eq.' + id, { headers: { apikey: KEY } })
    .then(function (r) { return r.ok ? r.json() : []; })
    .then(function (rows) {
      var x = rows && rows[0];
      if (!x) { title.textContent = 'Video není dostupné'; $('em-play').hidden = true; return; }
      title.textContent = x.title || 'Video';
      document.title = (x.title || 'Video') + ' – VidRift';
      if (x.duration_s) $('em-time').textContent = '0:00 / ' + dur(x.duration_s);
      if (x.thumb_path) { var img = $('em-img'); img.src = SB + '/storage/v1/object/public/thumbs/' + x.thumb_path.split('/').map(encodeURIComponent).join('/'); img.hidden = false; }
    })
    .catch(function () { title.textContent = 'Video se nepodařilo načíst'; });

  var loaded = false;
  function start() {
    if (loaded) { v.play(); return; }
    $('em-load').hidden = false; $('em-play').hidden = true;
    fetch(SB + '/functions/v1/b2', { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'embed', id: id }) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok || !j.url) throw new Error(j.error || 'x'); return j; }); })
      .then(function (j) {
        loaded = true; v.src = j.url; em.classList.add('on'); $('em-ctl').hidden = false;
        v.play().catch(function () {});
      })
      .catch(function () { $('em-load').hidden = true; $('em-play').hidden = false; title.textContent = 'Video teď nejde přehrát – otevři ho na VidRiftu'; });
  }
  $('em-play').addEventListener('click', start);
  var toggle = function () { if (!loaded) return start(); if (v.paused) v.play(); else v.pause(); };
  $('b-play').addEventListener('click', toggle);
  v.addEventListener('click', toggle);
  v.addEventListener('waiting', function () { $('em-load').hidden = false; });
  v.addEventListener('playing', function () { $('em-load').hidden = true; });
  var paintPlay = function () {
    $('p-ico').setAttribute('d', v.paused ? 'M8 5v14l11-7z' : 'M7 5h4v14H7zM13 5h4v14h-4z');
    $('b-play').setAttribute('aria-label', v.paused ? 'Přehrát' : 'Pauza');
  };
  v.addEventListener('play', paintPlay); v.addEventListener('pause', paintPlay);
  var seeking = false;
  v.addEventListener('timeupdate', function () {
    if (!seeking && v.duration) seek.value = String(Math.round(v.currentTime / v.duration * 1000));
    $('em-time').textContent = dur(v.currentTime) + ' / ' + dur(v.duration);
  });
  seek.addEventListener('input', function () { seeking = true; });
  seek.addEventListener('change', function () { if (v.duration) v.currentTime = seek.value / 1000 * v.duration; seeking = false; });
  $('b-mute').addEventListener('click', function () { v.muted = !v.muted; $('m-wave').style.display = v.muted ? 'none' : ''; $('b-mute').setAttribute('aria-label', v.muted ? 'Zapnout zvuk' : 'Ztlumit'); });
  $('b-full').addEventListener('click', function () {
    var d = document;
    if (d.fullscreenElement || d.webkitFullscreenElement) (d.exitFullscreen || d.webkitExitFullscreen).call(d);
    else (em.requestFullscreen || em.webkitRequestFullscreen || function () {}).call(em);
  });
  // nastavení jen po přihlášení na VidRiftu
  var gate = $('em-gate');
  Array.prototype.forEach.call(document.querySelectorAll('.lock'), function (b) {
    b.addEventListener('click', function () {
      $('gate-p').textContent = 'Abys mohl změnit ' + b.dataset.what + ', přihlas se na VidRiftu. Video se otevře v nové kartě.';
      if (!v.paused) v.pause();
      gate.hidden = false; $('gate-go').focus();
    });
  });
  $('gate-x').addEventListener('click', function () { gate.hidden = true; });
  $('gate-go').addEventListener('click', function () { gate.hidden = true; });
  // ovládání se schová, když se nehýbe myš
  var t;
  var wake = function () { em.classList.remove('idle'); clearTimeout(t); t = setTimeout(function () { if (!v.paused) em.classList.add('idle'); }, 2500); };
  ['mousemove', 'touchstart', 'keydown'].forEach(function (e) { em.addEventListener(e, wake, { passive: true }); });
  document.addEventListener('keydown', function (e) {
    if (e.key === ' ' || e.key === 'k') { e.preventDefault(); toggle(); }
    else if (e.key === 'ArrowRight' && loaded) v.currentTime += 5;
    else if (e.key === 'ArrowLeft' && loaded) v.currentTime -= 5;
    else if (e.key === 'f') $('b-full').click();
  });
})();
