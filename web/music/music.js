/* Starší prohlížeče (Android 9, TV krabičky): doplnění chybějících funkcí */
(function () {
  if (!Object.fromEntries) Object.fromEntries = function (it) { var o = {}; Array.from(it).forEach(function (p) { o[p[0]] = p[1]; }); return o; };
  if (!Array.prototype.flat) Object.defineProperty(Array.prototype, 'flat', { configurable: true, writable: true, value: function (d) { d = d === undefined ? 1 : Number(d); return d < 1 ? Array.prototype.slice.call(this) : Array.prototype.reduce.call(this, function (a, x) { return a.concat(Array.isArray(x) ? x.flat(d - 1) : x); }, []); } });
  if (typeof globalThis === 'undefined') window.globalThis = window;
})();
/* VidRift Music – samostatná hudební aplikace (PWA). Hudba = videa v kategorii „hudba“ ze Supabase VidRiftu. */
(() => {
  'use strict';

  const SB_URL = 'https://okcnditfcurqegbeshqc.supabase.co';
  const SB_KEY = 'sb_publishable_0eDwvgDTjx5k1V3c31M05A_UhwDZ-Xx';
  const PERSON_COLS = 'id,username,display_name,avatar_path,is_verified';
  const TRACK_COLS = 'id,title,storage,storage_path,thumb_path,mime,duration_s,views,created_at,owner,profiles!videos_owner_fkey(' + PERSON_COLS + ')';
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const LS = { saved: 'vrm.saved', disliked: 'vrm.disliked', prefs: 'vrm.prefs' };

  /* ---------- pomocné funkce ---------- */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const el = (tag, opts = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(opts)) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k === 'vars') for (const [p, x] of Object.entries(v)) n.style.setProperty(p, x);
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) if (c != null && c !== false) n.append(c);
    return n;
  };
  const icon = (id, size = 22) => {
    const s = document.createElementNS(SVG_NS, 'svg');
    s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('aria-hidden', 'true');
    const u = document.createElementNS(SVG_NS, 'use');
    u.setAttribute('href', '#i-' + id);
    s.append(u);
    return s;
  };
  const setIcon = (btn, id) => { const u = btn.querySelector('use'); if (u) u.setAttribute('href', '#i-' + id); };
  const put = (node, ...kids) => node.replaceChildren(...kids.flat().filter((k) => k != null && k !== false));
  const PALETTE = [
    ['#1a0b3d', '#ff2bd6', '#00f0ff'], ['#06223d', '#00b4ff', '#f7e600'], ['#2b0a3a', '#7a2bff', '#ff2bd6'],
    ['#0b2a2a', '#00d9a0', '#00f0ff'], ['#3a0a22', '#ff4d6d', '#f7e600'], ['#101042', '#3d5bff', '#2dff9a'],
    ['#2a1200', '#ff8a00', '#ff2bd6'], ['#07123a', '#ff2bd6', '#00b4ff']
  ];
  const hash = (s) => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) | 0; return Math.abs(h); };
  const pal = (seed) => PALETTE[hash(seed) % PALETTE.length];
  const colors = (seed) => { const c = pal(seed); return { '--c1': c[0], '--c2': c[1], '--c3': c[2] }; };
  const ini = (name) => (name || '?').replace(/[^A-Za-zÀ-ž0-9]/g, '').slice(0, 2).toUpperCase() || '?';
  const nf = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 1 });
  const count = (n) => n >= 1e6 ? nf.format(n / 1e6) + ' mil.' : n >= 1e3 ? nf.format(n / 1e3) + ' tis.' : String(n || 0);
  const dur = (s) => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = String(s % 60).padStart(2, '0'); return h ? h + ':' + String(m).padStart(2, '0') + ':' + x : m + ':' + x; };
  const ago = (iso) => {
    const s = (Date.now() - new Date(iso).getTime()) / 1000;
    const u = [[31536000, 'rokem', 'lety'], [2592000, 'měsícem', 'měsíci'], [604800, 'týdnem', 'týdny'], [86400, 'dnem', 'dny'], [3600, 'hodinou', 'hodinami'], [60, 'minutou', 'minutami']];
    for (const [sec, one, more] of u) { const n = Math.floor(s / sec); if (n >= 1) return 'před ' + (n === 1 ? one : n + ' ' + more); }
    return 'právě teď';
  };
  const fold = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (_) { return d; } };
  const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* soukromý režim */ } };
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const toastEl = $('#toast');
  let toastT = 0;
  function toast(text, bad) {
    toastEl.textContent = text;
    toastEl.className = 'toast' + (bad ? ' err' : '');
    toastEl.hidden = false;
    clearTimeout(toastT);
    toastT = setTimeout(() => { toastEl.hidden = true; }, 3800);
  }
  const ERR = {
    'Invalid login credentials': 'Špatný e-mail nebo heslo.',
    'Email not confirmed': 'E-mail ještě není potvrzený. Klikni na odkaz v e-mailu.',
    slow_mode: 'Zpomal trochu, další můžeš poslat za pár sekund.',
    newbie_links: 'Nové účty (prvních 24 hodin) nesmí posílat odkazy ani telefonní čísla.',
    not_authenticated: 'Nejdřív se přihlas.'
  };
  const errText = (e) => {
    const m = (e && (e.message || e.error_description || e.msg)) || '';
    for (const [k, v] of Object.entries(ERR)) if (m.includes(k)) return v;
    if (e && e.code === '23505') return 'Tohle už je uložené.';
    if (/rate limit/i.test(m)) return 'Moc pokusů za sebou. Zkus to za chvíli.';
    if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Nepodařilo se spojit se serverem. Zkontroluj internet.';
    return 'Něco se pokazilo' + (m ? ': ' + m : '.');
  };

  if (!window.supabase || !window.supabase.createClient) {
    put($('#list'), el('li', { class: 'empty' }, el('b', { text: 'Aplikace se nenačetla' }), el('span', { class: 'mu', text: 'Zkontroluj internet a obnov stránku.' })));
    return;
  }
  // Stejná doména jako VidRift, takže přihlášení je sdílené s hlavní aplikací.
  const sb = window.supabase.createClient(SB_URL, SB_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
  const pubUrl = (bucket, path) => sb.storage.from(bucket).getPublicUrl(path).data.publicUrl;
  // Skladby v Backblaze B2 mají dočasné podepsané odkazy (platí 6 hodin), proto je držíme jen 5 hodin.
  const b2Urls = new Map();
  async function srcOf(t) {
    if (t.storage !== 'b2') return pubUrl('videos', t.storage_path);
    const hit = b2Urls.get(t.id);
    if (hit && hit.until > Date.now()) return hit.url;
    const { data, error } = await sb.functions.invoke('b2', { body: { action: 'play', id: t.id } });
    if (error || !data) throw error || new Error('play');
    b2Urls.set(t.id, { url: data.orig, until: Date.now() + 5 * 3600 * 1000 });
    return data.orig;
  }
  const artUrl = (t) => (t.thumb_path ? pubUrl('thumbs', t.thumb_path) : '');
  const artist = (t) => t.profiles || { username: '?', display_name: 'Neznámý kanál' };

  function cover(t, cls) {
    const n = el('span', { class: 'cover ' + cls, vars: colors(t.id), 'aria-hidden': 'true' });
    if (t.thumb_path) n.append(el('img', { src: artUrl(t), alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' }));
    else n.append(el('span', { class: 'ini', text: ini(t.title) }));
    return n;
  }
  function avatar(p) {
    const n = el('span', { class: 'av', vars: colors(p.username), 'aria-hidden': 'true' });
    if (p.avatar_path) n.append(el('img', { src: pubUrl('brand', p.avatar_path), alt: '', loading: 'lazy', draggable: 'false' }));
    else n.textContent = ini(p.display_name);
    return n;
  }

  /* ---------- stav ---------- */
  const state = {
    me: null,
    tracks: [],
    likedIds: new Set(),
    tab: 'vse',
    q: '',
    queue: [], order: [], qi: -1,
    shuffle: false,
    repeat: 'off',
    mode: 'audio',
    counted: new Set()
  };
  const saved = new Set(load(LS.saved, []));
  const disliked = new Set(load(LS.disliked, []));
  const prefs = load(LS.prefs, {});
  if (prefs.repeat === 'all' || prefs.repeat === 'one') state.repeat = prefs.repeat;
  state.shuffle = !!prefs.shuffle;
  const savePrefs = () => store(LS.prefs, { repeat: state.repeat, shuffle: state.shuffle });
  const current = () => state.queue[state.qi] || null;
  const DESK = matchMedia('(min-width: 1000px)');
  let pTab = 'q';

  /* ---------- přehrávání: <audio> pro režim zvuk (běží i na pozadí), <video> pro režim video ---------- */
  const audio = new Audio();
  audio.preload = 'auto';
  const video = $('#vid');
  for (const m of [audio, video]) {
    m.setAttribute('controlslist', 'nodownload');
    m.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  const media = () => (state.mode === 'video' ? video : audio);
  const other = () => (state.mode === 'video' ? audio : video);
  let wantPlay = false;

  function setSrc(m, url) {
    if (m.dataset.src === url) return;
    m.dataset.src = url;
    m.src = url;
  }
  function unloadEl(m) {
    m.pause();
    if (!m.dataset.src) return;
    delete m.dataset.src;
    m.removeAttribute('src');
    m.load();
  }
  async function playMedia() {
    wantPlay = true;
    try { await media().play(); } catch (e) {
      if (e && e.name === 'NotAllowedError') { wantPlay = false; paintPlay(); }
      else if (e && e.name !== 'AbortError') toast('Skladbu se nepodařilo spustit.', true);
    }
  }
  function pauseMedia() { wantPlay = false; media().pause(); }
  const togglePlay = () => (media().paused ? playMedia() : pauseMedia());

  async function startTrack(autoplay = true) {
    const t = current();
    if (!t) return;
    unloadEl(other());
    const m = media();
    let src;
    try { src = await srcOf(t); } catch (_) { wantPlay = false; paintPlay(); toast('Skladbu se nepodařilo načíst.', true); return; }
    if (current() !== t || media() !== m) return; // mezitím se přeplo jinam
    setSrc(m, src);
    m.currentTime = 0;
    if (state.mode === 'video') video.poster = artUrl(t);
    paintTrack();
    if (autoplay) playMedia(); else { wantPlay = false; paintPlay(); }
  }

  async function switchMode(mode) {
    if (mode === state.mode) return;
    const from = media();
    const t = current();
    const time = from.currentTime || 0;
    const playing = !from.paused;
    state.mode = mode;
    $$('.seg button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.mode === mode)));
    $('#stage').classList.toggle('video', mode === 'video');
    video.hidden = mode !== 'video';
    if (!t) return;
    from.pause();
    const to = media();
    if (mode === 'video') video.poster = artUrl(t);
    try { setSrc(to, await srcOf(t)); } catch (_) { toast('Skladbu se nepodařilo načíst.', true); return; }
    const go = () => {
      try { to.currentTime = time; } catch (_) { /* ještě nejde */ }
      unloadEl(from);
      if (playing) playMedia(); else paintPlay();
    };
    if (to.readyState >= 1) go(); else to.addEventListener('loadedmetadata', go, { once: true });
  }

  function next(auto) {
    if (!state.queue.length) return;
    if (auto && state.repeat === 'one') { media().currentTime = 0; playMedia(); return; }
    if (state.qi < state.queue.length - 1) state.qi++;
    else if (state.repeat === 'all' || !auto) state.qi = 0;
    else { pauseMedia(); media().currentTime = 0; paintPlay(); return; }
    startTrack(true);
  }
  function prev() {
    if (!state.queue.length) return;
    if (media().currentTime > 3) { media().currentTime = 0; return; }
    if (state.qi > 0) state.qi--;
    else if (state.repeat === 'all') state.qi = state.queue.length - 1;
    else { media().currentTime = 0; return; }
    startTrack(true);
  }

  function shuffled(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  // Fronta: když je zapnuté náhodné pořadí, zbytek po aktuální skladbě se zamíchá.
  function setQueue(list, startIdx) {
    state.order = list.slice();
    const first = list[startIdx];
    if (state.shuffle) state.queue = [first, ...shuffled(list.filter((_, i) => i !== startIdx))];
    else state.queue = list.slice();
    state.qi = state.queue.indexOf(first);
  }
  function toggleShuffle() {
    state.shuffle = !state.shuffle;
    savePrefs();
    const t = current();
    if (t) {
      if (state.shuffle) state.queue = [...state.queue.slice(0, state.qi + 1), ...shuffled(state.queue.slice(state.qi + 1))];
      else { state.queue = state.order.slice(); state.qi = Math.max(0, state.queue.indexOf(t)); }
    }
    paintModes();
    paintUpNext();
    toast(state.shuffle ? 'Náhodné pořadí zapnuto' : 'Náhodné pořadí vypnuto');
  }
  function cycleRepeat() {
    state.repeat = state.repeat === 'off' ? 'all' : state.repeat === 'all' ? 'one' : 'off';
    savePrefs();
    paintModes();
    toast({ off: 'Opakování vypnuto', all: 'Opakovat celou frontu', one: 'Opakovat tuto skladbu' }[state.repeat]);
  }

  /* ---------- vykreslení přehrávače ---------- */
  const np = $('#np');
  const seek = $('#seek');
  let seeking = false;

  function paintTrack() {
    const t = current();
    if (!t) return;
    const p = artist(t);
    $('#mini').hidden = false;
    const mc = cover(t, 'sm');
    mc.id = 'mini-cover';
    $('#mini-cover').replaceWith(mc);
    $('#mini-title').textContent = t.title;
    $('#mini-artist').textContent = p.display_name;
    const big = cover(t, 'big');
    big.id = 'np-cover';
    $('#np-cover').replaceWith(big);
    const c = pal(t.id);
    np.style.setProperty('--g1', c[2]);
    np.style.setProperty('--g2', c[1]);
    $('#np-title').textContent = t.title;
    const a = $('#np-artist');
    put(a, el('span', { text: p.display_name }), p.is_verified ? el('span', { class: 'vb', role: 'img', 'aria-label': 'Ověřený kanál', title: 'Ověřený kanál' }, icon('check', 16)) : null);
    a.href = '/#/kanal/' + encodeURIComponent(p.username);
    document.title = t.title + ' · ' + p.display_name + ' – VidRift Music';
    seek.value = 0;
    seek.style.setProperty('--p', '0%');
    $('#t-cur').textContent = '0:00';
    $('#t-dur').textContent = dur(t.duration_s);
    paintSave();
    paintDislike();
    paintUpNext();
    requestAnimationFrame(fitTitle);
    if (pTab !== 'c') renderPanel();
    loadSocial(t);
    paintList();
    setMeta(t);
    if (location.hash !== '#/t/' + t.id) history.replaceState(history.state, '', '#/t/' + t.id);
  }
  function fitTitle() {
    const box = $('#np-marq');
    const span = box.firstElementChild;
    box.classList.remove('run');
    const over = span.scrollWidth - box.clientWidth;
    if (over > 4 && !reduceMotion.matches) {
      box.style.setProperty('--d', -(over + 24) + 'px');
      box.style.setProperty('--t', Math.max(6, over / 28) + 's');
      box.classList.add('run');
    }
  }
  function paintPlay() {
    const playing = !media().paused || (wantPlay && media().readyState < 3);
    for (const b of [$('#play'), $('#mini-play')]) {
      setIcon(b, playing ? 'pause' : 'play');
      b.setAttribute('aria-label', playing ? 'Pozastavit' : 'Přehrát');
    }
    np.classList.toggle('playing', playing);
    document.body.classList.toggle('paused', !playing);
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = current() ? (playing ? 'playing' : 'paused') : 'none';
    toWidget();
  }
  // Android aplikace: stav pro widget, oznámení a zamykací obrazovku (window.VidRiftNative přidává jen naše APK)
  var lastWidget = '';
  function toWidget() {
    const n = window.VidRiftNative;
    if (!n) return;
    const t = current();
    const m = media();
    const st = !t ? 'idle' : (wantPlay && (m.readyState < 3 || !$('#spin').hidden)) ? 'loading' : (!m.paused ? 'playing' : 'paused');
    const nx = state.queue[state.qi + 1];
    const args = [t ? t.title : '', t ? artist(t).display_name : '', st, t ? artUrl(t) : '', t ? t.id : '', nx ? nx.title : ''];
    const key = args.join('|');
    if (key === lastWidget) return;
    lastWidget = key;
    try {
      if (typeof n.state === 'function') n.state(...args);
      else if (typeof n.update === 'function') n.update(args[0], args[1], st === 'playing', args[3]);
    } catch (_) { /* starší aplikace */ }
  }
  window.__vrMusic = Object.freeze({
    toggle: () => { if (!current() && state.tracks.length) { setQueue(state.tracks, 0); startTrack(true); } else togglePlay(); toWidget(); },
    play: () => { if (media().paused) playMedia(); toWidget(); },
    pause: () => { pauseMedia(); toWidget(); },
    next: () => { next(); toWidget(); },
    prev: () => { prev(); toWidget(); },
    ping: () => { lastWidget = ''; toWidget(); },
  });
  function paintTime() {
    const m = media();
    const d = Number.isFinite(m.duration) && m.duration > 0 ? m.duration : (current() ? current().duration_s : 0);
    const p = d ? Math.min(1, m.currentTime / d) : 0;
    if (!seeking) {
      seek.value = Math.round(p * 1000);
      seek.style.setProperty('--p', (p * 100).toFixed(2) + '%');
      $('#t-cur').textContent = dur(m.currentTime);
    }
    $('#t-dur').textContent = dur(d);
    $('#mini-fill').style.setProperty('--p', p.toFixed(4));
    $('#mb-time').textContent = dur(m.currentTime) + ' / ' + dur(d);
  }
  function paintModes() {
    const s = $('#shuffle');
    s.setAttribute('aria-pressed', String(state.shuffle));
    const r = $('#repeat');
    r.dataset.rep = state.repeat;
    r.setAttribute('aria-label', 'Opakování: ' + { off: 'vypnuto', all: 'celá fronta', one: 'jedna skladba' }[state.repeat]);
    $('#mb-rep').dataset.rep = state.repeat; $('#mb-rep').setAttribute('aria-label', r.getAttribute('aria-label'));
    $('#mb-shuf').setAttribute('aria-pressed', String(state.shuffle));
    if (pTab === 'q') renderPanel();
  }
  function paintUpNext() {
    const n = state.queue[state.qi + 1] || (state.repeat === 'all' ? state.queue[0] : null);
    $('#upnext-t').textContent = n && n !== current() ? 'Další: ' + n.title : 'Fronta';
  }
  function paintSave() {
    const t = current();
    const on = !!t && saved.has(t.id);
    const b = $('#save');
    b.setAttribute('aria-pressed', String(on));
    setIcon(b, on ? 'saved' : 'save');
    b.lastElementChild.textContent = on ? 'Uloženo' : 'Uložit';
  }
  function paintDislike() {
    const t = current();
    const on = !!t && disliked.has(t.id);
    const b = $('#dislike');
    b.setAttribute('aria-pressed', String(on));
    setIcon(b, on ? 'dislike-on' : 'dislike');
    setIcon($('#mb-dislike'), on ? 'dislike-on' : 'dislike'); $('#mb-dislike').setAttribute('aria-pressed', String(on));
  }
  const bump = (n) => { n.classList.remove('pop'); void n.offsetWidth; n.classList.add('pop'); };

  /* ---------- To se mi líbí, komentáře (sdílené s VidRiftem) ---------- */
  let social = { id: null, liked: false, likes: 0, comments: 0 };
  function paintLike() {
    const b = $('#like');
    b.setAttribute('aria-pressed', String(social.liked));
    b.setAttribute('aria-label', (social.liked ? 'Odebrat To se mi líbí' : 'To se mi líbí') + ', ' + social.likes);
    setIcon(b, social.liked ? 'like-on' : 'like');
    setIcon($('#mb-like'), social.liked ? 'like-on' : 'like'); $('#mb-like').setAttribute('aria-pressed', String(social.liked));
    $('#like-n').textContent = count(social.likes);
    $('#cm-n').textContent = count(social.comments);
    $('#comments-btn').setAttribute('aria-label', 'Komentáře, ' + social.comments);
  }
  async function loadSocial(t) {
    social = { id: t.id, liked: state.likedIds.has(t.id), likes: 0, comments: 0 };
    paintLike();
    const [lc, cc] = await Promise.all([
      sb.from('likes').select('video_id', { count: 'exact', head: true }).eq('video_id', t.id),
      sb.from('comments').select('id', { count: 'exact', head: true }).eq('video_id', t.id)
    ]);
    if (social.id !== t.id) return;
    social.likes = lc.count || 0;
    social.comments = cc.count || 0;
    paintLike();
  }
  async function toggleLike() {
    const t = current();
    if (!t) return;
    if (!state.me) { needLogin('Pro „To se mi líbí“ se přihlas.'); return; }
    const was = social.liked;
    social.liked = !was; social.likes += was ? -1 : 1;
    paintLike(); bump($('#like'));
    const { error } = was
      ? await sb.from('likes').delete().eq('video_id', t.id).eq('user_id', state.me.id)
      : await sb.from('likes').insert({ video_id: t.id, user_id: state.me.id });
    if (error && error.code !== '23505') {
      social.liked = was; social.likes += was ? 1 : -1; paintLike();
      toast(errText(error), true);
      return;
    }
    if (social.liked) state.likedIds.add(t.id); else state.likedIds.delete(t.id);
    if (social.liked && disliked.delete(t.id)) { store(LS.disliked, [...disliked]); paintDislike(); }
    updateMediaActions();
    if (state.tab === 'libi') renderList();
  }
  // „Nelíbí se mi“ se ukládá jen v tomto zařízení: skladba se přeskočí a nepouští se v náhodném přehrávání.
  async function toggleDislike() {
    const t = current();
    if (!t) return;
    const on = !disliked.has(t.id);
    if (on) disliked.add(t.id); else disliked.delete(t.id);
    store(LS.disliked, [...disliked]);
    paintDislike(); bump($('#dislike'));
    if (on) {
      if (social.liked) await toggleLike();
      toast('Tuhle skladbu ti už nebudeme pouštět automaticky.');
      if (state.queue.length > 1) next(false);
    }
  }
  function toggleSave() {
    const t = current();
    if (!t) return;
    if (saved.has(t.id)) saved.delete(t.id); else saved.add(t.id);
    store(LS.saved, [...saved]);
    paintSave(); bump($('#save'));
    toast(saved.has(t.id) ? 'Uloženo do knihovny (v tomto zařízení)' : 'Odebráno z knihovny');
    if (state.tab === 'ulozene') renderList();
  }
  async function share() {
    const t = current();
    if (!t) return;
    const url = location.origin + '/music/#/t/' + t.id;
    try {
      if (navigator.share) { await navigator.share({ title: t.title, text: t.title + ' – ' + artist(t).display_name, url }); return; }
      await navigator.clipboard.writeText(url);
      toast('Odkaz zkopírován');
    } catch (e) { if (!e || e.name !== 'AbortError') toast('Odkaz: ' + url); }
  }

  /* ---------- spodní panel (fronta, komentáře, přihlášení, menu) ---------- */
  const sheet = $('#sheet');
  const scrim = $('#scrim');
  let sheetBack = null;
  function openSheet(...kids) {
    sheetBack = document.activeElement;
    put($('#sheet-in'), kids);
    sheet.hidden = false; scrim.hidden = false;
    const f = sheet.querySelector('input,textarea,button,a');
    if (f) f.focus({ preventScroll: true });
  }
  function closeSheet() {
    if (sheet.hidden) return;
    sheet.hidden = true; scrim.hidden = true;
    put($('#sheet-in'));
    if (sheetBack && sheetBack.isConnected) sheetBack.focus({ preventScroll: true });
  }
  scrim.addEventListener('click', closeSheet);

  function needLogin(why) { toast(why || 'Nejdřív se přihlas.'); openLogin(); }
  function openLogin() {
    const err = el('div', { class: 'err', role: 'alert' });
    const email = el('input', { type: 'email', required: true, autocomplete: 'email', maxlength: '254' });
    const pass = el('input', { type: 'password', required: true, autocomplete: 'current-password', maxlength: '72' });
    const submit = el('button', { class: 'btn pri', type: 'submit', text: 'Přihlásit se' });
    openSheet(
      el('h2', { id: 'sheet-title', class: 'disp', text: 'Přihlášení' }),
      el('p', { class: 'mu', text: 'Stejný účet jako na VidRiftu.' }),
      el('form', { onsubmit: async (e) => {
        e.preventDefault();
        submit.disabled = true; err.textContent = '';
        const { error } = await sb.auth.signInWithPassword({ email: email.value.trim(), password: pass.value });
        submit.disabled = false;
        if (error) { err.textContent = errText(error); return; }
        closeSheet();
        toast('Přihlášeno');
      } },
        el('label', { class: 'field' }, 'E-mail', email),
        el('label', { class: 'field' }, 'Heslo', pass),
        err,
        el('div', { class: 'row' }, submit, el('a', { class: 'btn', href: '/#/videa', text: 'Nový účet na VidRiftu' })))
    );
  }
  function openAccount() {
    if (!state.me) { openLogin(); return; }
    openSheet(
      el('h2', { id: 'sheet-title', class: 'disp' }, state.me.display_name),
      el('div', { class: 'menu' },
        el('a', { href: '/#/kanal/' + encodeURIComponent(state.me.username) }, icon('user'), 'Můj kanál na VidRiftu'),
        el('a', { href: '/#/studio' }, icon('install'), 'Nahrát hudbu (VidRift Studio)'),
        el('button', { type: 'button', onclick: async () => { await sb.auth.signOut(); closeSheet(); toast('Odhlášeno'); } }, icon('x'), 'Odhlásit se'))
    );
  }
  function openQueue() {
    const list = el('div', { role: 'list' });
    state.queue.forEach((t, i) => {
      const p = artist(t);
      list.append(el('button', { class: 'q-item', type: 'button', role: 'listitem', 'aria-current': i === state.qi ? 'true' : null, onclick: () => { state.qi = i; startTrack(true); closeSheet(); } },
        cover(t, 'sm'),
        el('span', { class: 'tr-t' }, el('b', { text: t.title }), el('span', { class: 'mu', text: p.display_name + ' · ' + dur(t.duration_s) }))));
    });
    openSheet(el('h2', { id: 'sheet-title', class: 'disp', text: 'Fronta (' + state.queue.length + ')' }), list);
    const cur = list.children[state.qi];
    if (cur) cur.scrollIntoView({ block: 'center' });
  }
  async function openComments() {
    const t = current();
    if (!t) return;
    const err = el('div', { class: 'err', role: 'alert' });
    const box = el('div', {}, el('div', { class: 'skel' }), el('div', { class: 'skel' }));
    const input = el('textarea', { maxlength: '1000', rows: '2', placeholder: state.me ? 'Napiš komentář…' : 'Pro komentování se přihlas', disabled: !state.me });
    const form = el('form', { class: 'row', onsubmit: async (e) => {
      e.preventDefault();
      if (!state.me) { needLogin(); return; }
      const body = input.value.trim();
      if (!body) return;
      const { data, error } = await sb.from('comments').insert({ video_id: t.id, author: state.me.id, body }).select('id,body,created_at,author').single();
      if (error) { err.textContent = errText(error); return; }
      err.textContent = ''; input.value = '';
      box.prepend(commentNode(data, state.me));
      social.comments++; paintLike();
    } },
      el('label', { class: 'field' }, el('span', { class: 'sr', text: 'Komentář' }), input),
      el('button', { class: 'btn pri sm', type: 'submit', text: 'Odeslat' }));
    (deskPanel() ? (...k) => put($('#nps-body'), k.slice(1)) : openSheet)(el('h2', { id: 'sheet-title', class: 'disp', text: 'Komentáře' }), state.me ? form : el('button', { class: 'btn', type: 'button', text: 'Přihlásit se a komentovat', onclick: openLogin }), err, box);
    const { data, error } = await sb.from('comments').select('id,body,created_at,author,profiles!comments_author_fkey(' + PERSON_COLS + ')').eq('video_id', t.id).order('created_at', { ascending: false }).limit(100);
    if (!box.isConnected) return;
    put(box);
    if (error) { err.textContent = errText(error); return; }
    if (!data.length) box.append(el('p', { class: 'mu', text: 'Zatím žádné komentáře. Buď první.' }));
    data.forEach((c) => box.append(commentNode(c, c.profiles || { username: '?', display_name: 'Neznámý' })));
  }
  function commentNode(c, p) {
    const mine = state.me && state.me.id === c.author;
    const node = el('div', { class: 'cm' },
      avatar(p),
      el('div', { class: 'body' },
        el('div', {}, el('b', { text: p.display_name }), el('span', { class: 'mu when', text: ago(c.created_at) })),
        el('div', { class: 'txt', text: c.body })),
      mine || (state.me && state.me.is_moderator) ? el('button', { class: 'ibtn', type: 'button', 'aria-label': 'Smazat komentář', onclick: async () => {
        const { error } = await sb.from('comments').delete().eq('id', c.id);
        if (error) toast(errText(error), true); else { node.remove(); social.comments = Math.max(0, social.comments - 1); paintLike(); }
      } }, icon('trash', 20)) : null);
    return node;
  }
  function openMore() {
    const t = current();
    if (!t) return;
    openSheet(
      el('h2', { id: 'sheet-title', class: 'disp', text: t.title }),
      el('div', { class: 'menu' },
        el('button', { type: 'button', onclick: () => { closeSheet(); openQueue(); } }, icon('queue'), 'Fronta'),
        el('a', { href: '/#/v/' + t.id, onclick: () => pauseMedia() }, icon('video'), 'Otevřít na VidRiftu'),
        el('a', { href: '/#/kanal/' + encodeURIComponent(artist(t).username) }, icon('user'), 'Přejít na kanál'),
        el('button', { type: 'button', onclick: () => { closeSheet(); share(); } }, icon('share'), 'Sdílet'))
    );
  }

  /* ---------- PC: panel vpravo jako YouTube Music (Další v pořadí / Komentáře / Související) ---------- */
  const deskPanel = () => DESK.matches && !np.hidden;
  function qRow(t, onPick, on) {
    const p = artist(t);
    return el('button', { class: 'q-item', type: 'button', role: 'listitem', 'aria-current': on ? 'true' : null, onclick: onPick },
      cover(t, 'sm'), el('span', { class: 'tr-t' }, el('b', {}, on ? eqz() : null, t.title), el('span', { class: 'mu', text: p.display_name })),
      el('span', { class: 'q-d mu', text: dur(t.duration_s) }));
  }
  function renderPanel() {
    const body = $('#nps-body');
    if (!body || !DESK.matches) return;
    $$('.nps-tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.pt === pTab)));
    if (pTab === 'c') { openComments(); return; }
    const list = el('div', { role: 'list' });
    if (pTab === 'q') state.queue.forEach((t, i) => list.append(qRow(t, () => { state.qi = i; startTrack(true); }, i === state.qi)));
    else {
      const c = current();
      const rel = state.tracks.filter((t) => !c || t.id !== c.id).sort((a, b) => { const u = c ? artist(c).username : null; return (artist(b).username === u) - (artist(a).username === u); });
      rel.slice(0, 40).forEach((t) => list.append(qRow(t, () => playFrom(rel, t), false)));
      if (!rel.length) list.append(el('p', { class: 'mu', text: 'Zatím tu nic dalšího není.' }));
    }
    put(body, list);
    const cur = list.querySelector('[aria-current="true"]');
    if (cur) cur.scrollIntoView({ block: 'nearest' });
  }
  $$('.nps-tabs button').forEach((b) => b.addEventListener('click', () => { pTab = b.dataset.pt; renderPanel(); }));

  /* ---------- otevření a zavření velkého přehrávače (tlačítko Zpět na Androidu ho zavře) ---------- */
  function openNP() {
    if (!current() || !np.hidden) return;
    np.classList.remove('closing');
    np.hidden = false;
    document.body.classList.add('np-open');
    history.pushState({ np: 1 }, '', location.hash);
    requestAnimationFrame(fitTitle);
    renderPanel();
    $('#mb-exp').setAttribute('aria-label', 'Zavřít přehrávač');
    $('#np-close').focus({ preventScroll: true });
  }
  function hideNP() {
    if (np.hidden) return;
    const done = () => { np.hidden = true; np.classList.remove('closing'); document.body.classList.remove('np-open'); $('#mini-open').focus({ preventScroll: true }); };
    if (reduceMotion.matches) done();
    else { np.classList.add('closing'); setTimeout(done, 300); }
  }
  const closeNP = () => { if (history.state && history.state.np) history.back(); else hideNP(); };
  window.addEventListener('popstate', () => { if (!sheet.hidden) closeSheet(); if (!np.hidden) hideNP(); });

  // Stažení prstem dolů zavře přehrávač.
  let dragY = null;
  np.addEventListener('touchstart', (e) => { if (e.target.closest('input,.acts,video,.ctl')) return; dragY = e.touches[0].clientY; }, { passive: true });
  np.addEventListener('touchmove', (e) => {
    if (dragY == null) return;
    const dy = Math.max(0, e.touches[0].clientY - dragY);
    np.style.transform = dy ? 'translateY(' + dy + 'px)' : '';
  }, { passive: true });
  np.addEventListener('touchend', (e) => {
    if (dragY == null) return;
    const dy = e.changedTouches[0].clientY - dragY;
    dragY = null;
    np.style.transform = '';
    if (dy > 120) closeNP();
  });

  /* ---------- seznam skladeb ---------- */
  function visibleTracks() {
    let list = state.tracks;
    if (state.tab === 'ulozene') list = list.filter((t) => saved.has(t.id));
    if (state.tab === 'libi') list = list.filter((t) => state.likedIds.has(t.id));
    if (state.q) {
      const q = fold(state.q);
      list = list.filter((t) => fold(t.title).includes(q) || fold(artist(t).display_name).includes(q) || fold(artist(t).username).includes(q));
    }
    return list;
  }
  function playFrom(list, t) {
    // Skladby označené „Nelíbí se mi“ se do fronty nepřidají (kromě té, na kterou uživatel klikl).
    const q = list.filter((x) => x === t || !disliked.has(x.id));
    setQueue(q, q.indexOf(t));
    startTrack(true);
  }
  function trackRow(t, i, list) {
    const p = artist(t);
    const cur = current() && current().id === t.id;
    return el('li', { class: 'tr', 'data-id': t.id, vars: { '--i': String(Math.min(i, 20)) }, 'aria-current': cur ? 'true' : null },
      el('button', { class: 'tr-main', type: 'button', onclick: () => { if (current() && current().id === t.id) openNP(); else playFrom(list, t); } },
        cover(t, ''),
        el('span', { class: 'tr-t' },
          el('b', {}, cur ? eqz() : null, t.title),
          el('span', { class: 'mu', text: p.display_name + ' · ' + count(t.views) + ' přehrání · ' + dur(t.duration_s) }))),
      el('button', { class: 'ibtn', type: 'button', 'aria-label': (saved.has(t.id) ? 'Odebrat z uložených: ' : 'Uložit: ') + t.title, onclick: (e) => {
        if (saved.has(t.id)) saved.delete(t.id); else saved.add(t.id);
        store(LS.saved, [...saved]);
        setIcon(e.currentTarget, saved.has(t.id) ? 'saved' : 'save');
        e.currentTarget.setAttribute('aria-label', (saved.has(t.id) ? 'Odebrat z uložených: ' : 'Uložit: ') + t.title);
        if (current() === t) paintSave();
        toast(saved.has(t.id) ? 'Uloženo do knihovny' : 'Odebráno z knihovny');
        if (state.tab === 'ulozene') renderList();
      } }, icon(saved.has(t.id) ? 'saved' : 'save')));
  }
  function emptyBox(title, text) {
    return el('li', { class: 'empty' }, el('b', { text: title }), el('span', { class: 'mu', text }));
  }
  function renderList() {
    const list = visibleTracks();
    const ol = $('#list');
    $('#playall').hidden = list.length < 2;
    $('#list-h').textContent = { vse: 'Skladby', ulozene: 'Uložené', libi: 'To se mi líbí' }[state.tab];
    if (!list.length) {
      if (state.q) put(ol, emptyBox('Nic nenalezeno', 'Zkus jiné slovo.'));
      else if (state.tab === 'ulozene') put(ol, emptyBox('Knihovna je prázdná', 'U skladby klepni na Uložit. Uložené skladby se drží v tomto zařízení.'));
      else if (state.tab === 'libi') put(ol, state.me ? emptyBox('Zatím nic', 'Skladby, u kterých dáš To se mi líbí, najdeš tady.') : emptyBox('Nejsi přihlášený', 'Přihlas se a uvidíš skladby, které se ti líbí.'));
      else put(ol, emptyBox('Zatím tu není žádná hudba', 'Nahraj video ve VidRift Studiu a vyber kategorii Hudba.'));
    } else put(ol, list.map((t, i) => trackRow(t, i, list)));
    renderHero();
  }
  function renderHero() {
    const hero = $('#hero');
    if (state.tab !== 'vse' || state.q || state.tracks.length < 3) { put(hero); return; }
    const list = state.tracks.slice(0, 10);
    put(hero, list.map((t, i) => el('button', { class: 'card', type: 'button', vars: { '--i': String(i) }, onclick: () => playFrom(list, t) },
      cover(t, ''), el('b', { text: t.title }), el('span', { class: 'mu', text: artist(t).display_name }))));
  }
  // Označí právě hranou skladbu v seznamu bez překreslení celého seznamu.
  function paintList() {
    const t = current();
    $$('#list .tr').forEach((li) => {
      const on = !!t && li.dataset.id === t.id;
      const b = li.querySelector('.tr-t b');
      const eq = b.querySelector('.eqz');
      if (on) { li.setAttribute('aria-current', 'true'); if (!eq) b.prepend(eqz()); }
      else { li.removeAttribute('aria-current'); if (eq) eq.remove(); }
    });
  }
  const eqz = () => el('span', { class: 'eqz', 'aria-hidden': 'true' }, el('i'), el('i'), el('i'));
  async function loadTracks() {
    put($('#list'), Array.from({ length: 6 }, () => el('li', { class: 'skel', 'aria-hidden': 'true' })));
    const { data, error } = await sb.from('videos').select(TRACK_COLS).eq('removed', false).eq('category', 'hudba').order('created_at', { ascending: false }).limit(200);
    if (error) { put($('#list'), emptyBox('Hudbu se nepodařilo načíst', errText(error))); return; }
    state.tracks = data || [];
    renderList();
  }
  async function loadLiked() {
    state.likedIds = new Set();
    if (!state.me) return;
    const { data } = await sb.from('likes').select('video_id').eq('user_id', state.me.id).limit(1000);
    state.likedIds = new Set((data || []).map((r) => r.video_id));
    if (current()) { social.liked = state.likedIds.has(current().id); paintLike(); }
  }

  /* ---------- ovládání z notifikace, zamykací obrazovky, sluchátek a hodinek (Media Session API) ---------- */
  function setMeta(t) {
    if (!('mediaSession' in navigator)) return;
    const art = t.thumb_path
      ? [{ src: artUrl(t), sizes: '512x512', type: 'image/jpeg' }]
      : [{ src: '/music/icons/icon-512.png', sizes: '512x512', type: 'image/png' }, { src: '/music/icons/icon-192.png', sizes: '192x192', type: 'image/png' }];
    try {
      navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: artist(t).display_name, album: 'VidRift Music', artwork: art });
    } catch (_) { /* starší prohlížeč */ }
  }
  function updateMediaActions() {
    if (!('mediaSession' in navigator)) return;
    const set = (a, fn) => { try { navigator.mediaSession.setActionHandler(a, fn); } catch (_) { /* akce není podporovaná */ } };
    set('play', () => playMedia());
    set('pause', () => pauseMedia());
    set('stop', () => { pauseMedia(); media().currentTime = 0; });
    set('previoustrack', () => prev());
    set('nexttrack', () => next(false));
    set('seekbackward', (d) => { media().currentTime = Math.max(0, media().currentTime - (d.seekOffset || 10)); });
    set('seekforward', (d) => { media().currentTime = Math.min(media().duration || 1e9, media().currentTime + (d.seekOffset || 10)); });
    set('seekto', (d) => { if (d.fastSeek && 'fastSeek' in media()) media().fastSeek(d.seekTime); else media().currentTime = d.seekTime; paintTime(); });
  }
  let posT = 0;
  function setPosition(force) {
    if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) return;
    const now = Date.now();
    if (!force && now - posT < 1000) return;
    posT = now;
    const m = media();
    if (!Number.isFinite(m.duration) || m.duration <= 0) return;
    try { navigator.mediaSession.setPositionState({ duration: m.duration, playbackRate: m.playbackRate || 1, position: Math.min(m.currentTime, m.duration) }); } catch (_) { /* neplatný stav */ }
  }

  for (const m of [audio, video]) {
    const mine = (fn) => (e) => { if (m === media()) fn(e); };
    m.addEventListener('play', mine(() => {
      paintPlay();
      const t = current();
      if (t && !state.counted.has(t.id)) { state.counted.add(t.id); sb.rpc('add_view', { vid: t.id }); }
    }));
    m.addEventListener('pause', mine(() => { if (!m.ended) wantPlay = false; paintPlay(); setPosition(true); }));
    m.addEventListener('waiting', mine(() => { $('#spin').hidden = false; toWidget(); }));
    m.addEventListener('playing', mine(() => { $('#spin').hidden = true; paintPlay(); setPosition(true); }));
    m.addEventListener('canplay', mine(() => { $('#spin').hidden = true; toWidget(); }));
    m.addEventListener('timeupdate', mine(() => { paintTime(); setPosition(false); }));
    m.addEventListener('loadedmetadata', mine(() => { paintTime(); setPosition(true); }));
    m.addEventListener('seeked', mine(() => setPosition(true)));
    m.addEventListener('ended', mine(() => next(true)));
    m.addEventListener('error', mine(() => {
      if (!m.dataset.src) return;
      $('#spin').hidden = true;
      wantPlay = false; toWidget();
      toast('Skladbu se nepodařilo načíst. Přeskakuji.', true);
      if (state.queue.length > 1) setTimeout(() => next(true), 800);
    }));
  }

  // Video na Androidu po zhasnutí displeje zastaví, proto se při odchodu z aplikace přepne na zvuk.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && state.mode === 'video' && !video.paused && !document.pictureInPictureElement) switchMode('audio');
  });

  /* ---------- odeslání do televize / reproduktoru (Remote Playback API, AirPlay v Safari) ---------- */
  const castBtn = $('#cast');
  if ((video.remote && audio.remote) || window.WebKitPlaybackTargetAvailabilityEvent) castBtn.hidden = false;
  castBtn.addEventListener('click', async () => {
    const m = media();
    if (!current()) return;
    if (m.webkitShowPlaybackTargetPicker && !m.remote) { m.webkitShowPlaybackTargetPicker(); return; }
    try { await m.remote.prompt(); } catch (e) {
      if (e && e.name === 'NotFoundError') toast('Žádné zařízení v okolí. Televize nebo reproduktor musí být ve stejné Wi-Fi.', true);
      else if (e && e.name === 'NotSupportedError') toast('Tahle skladba se odeslat nedá.', true);
      else if (e && e.name !== 'AbortError' && e.name !== 'NotAllowedError') toast('Odeslání se nepodařilo.', true);
    }
  });
  for (const m of [audio, video]) {
    if (!m.remote) continue;
    m.remote.addEventListener('connect', () => { castBtn.classList.add('on'); toast('Přehrává se na zařízení'); });
    m.remote.addEventListener('disconnect', () => castBtn.classList.remove('on'));
  }

  /* ---------- ovládací prvky ---------- */
  $('#play').addEventListener('click', togglePlay);
  $('#mini-play').addEventListener('click', togglePlay);
  $('#mini-next').addEventListener('click', () => next(false));
  $('#mini-open').addEventListener('click', () => (DESK.matches && !np.hidden ? closeNP() : openNP()));
  $('#mb-exp').addEventListener('click', () => { if (np.hidden) openNP(); else { closeNP(); $('#mb-exp').setAttribute('aria-label', 'Otevřít přehrávač'); } });
  $('#mb-prev').addEventListener('click', prev);
  $('#mb-like').addEventListener('click', toggleLike);
  $('#mb-dislike').addEventListener('click', toggleDislike);
  $('#mb-more').addEventListener('click', openMore);
  $('#mb-rep').addEventListener('click', cycleRepeat);
  $('#mb-shuf').addEventListener('click', toggleShuffle);
  const vol = $('#mb-vol');
  vol.value = String(Math.round((prefs.vol != null ? prefs.vol : 1) * 100));
  const setVol = () => { const v = vol.value / 100; audio.volume = v; video.volume = v; vol.style.setProperty('--p', vol.value + '%'); try { localStorage.setItem('vr-music-vol', String(v)); } catch (e) {} };
  try { const sv = localStorage.getItem('vr-music-vol'); if (sv != null) vol.value = String(Math.round(Number(sv) * 100)); } catch (e) {}
  vol.addEventListener('input', setVol); setVol();
  $$('.yside [data-go]').forEach((b) => b.addEventListener('click', () => {
    if (!np.hidden) closeNP();
    const c = document.querySelector('.chip[data-tab="' + b.dataset.go + '"]'); if (c) c.click();
    $$('.yside [data-go]').forEach((x) => x.toggleAttribute('aria-current', x === b));
  }));
  $('#next').addEventListener('click', () => next(false));
  $('#prev').addEventListener('click', prev);
  $('#shuffle').addEventListener('click', toggleShuffle);
  $('#repeat').addEventListener('click', cycleRepeat);
  $('#np-close').addEventListener('click', closeNP);
  $('#np-more').addEventListener('click', openMore);
  $('#like').addEventListener('click', toggleLike);
  $('#dislike').addEventListener('click', toggleDislike);
  $('#save').addEventListener('click', toggleSave);
  $('#share').addEventListener('click', share);
  $('#comments-btn').addEventListener('click', openComments);
  $('#upnext').addEventListener('click', openQueue);
  $('#me').addEventListener('click', openAccount);
  $$('.seg button').forEach((b) => b.addEventListener('click', () => switchMode(b.dataset.mode)));
  $('#playall').addEventListener('click', () => {
    const list = visibleTracks().filter((t) => !disliked.has(t.id));
    if (!list.length) return;
    if (!state.shuffle) { state.shuffle = true; savePrefs(); paintModes(); }
    setQueue(list, Math.floor(Math.random() * list.length));
    startTrack(true);
    openNP();
  });
  seek.addEventListener('input', () => {
    seeking = true;
    const m = media();
    const d = Number.isFinite(m.duration) ? m.duration : (current() ? current().duration_s : 0);
    seek.style.setProperty('--p', seek.value / 10 + '%');
    $('#t-cur').textContent = dur(d * seek.value / 1000);
  });
  seek.addEventListener('change', () => {
    const m = media();
    const d = Number.isFinite(m.duration) ? m.duration : 0;
    if (d) m.currentTime = d * seek.value / 1000;
    seeking = false;
    paintTime();
  });
  $$('.chip').forEach((c) => c.addEventListener('click', () => {
    state.tab = c.dataset.tab;
    $$('.chip').forEach((x) => x.setAttribute('aria-selected', String(x === c)));
    renderList();
  }));
  let qT = 0;
  $('#q').addEventListener('input', (e) => { clearTimeout(qT); qT = setTimeout(() => { state.q = e.target.value.trim(); renderList(); }, 150); });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { if (!sheet.hidden) closeSheet(); else if (!np.hidden) closeNP(); return; }
    if (e.target.closest('input,textarea,select') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!current()) return;
    if (e.key === ' ' || e.key === 'k') { e.preventDefault(); togglePlay(); }
    else if (e.key === 'ArrowRight' && e.shiftKey) next(false);
    else if (e.key === 'ArrowLeft' && e.shiftKey) prev();
    else if (e.key === 'ArrowRight') media().currentTime += 5;
    else if (e.key === 'ArrowLeft') media().currentTime = Math.max(0, media().currentTime - 5);
  });
  window.addEventListener('resize', () => { if (!np.hidden) fitTitle(); });

  /* ---------- instalace jako aplikace ---------- */
  let installEvt = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; $('#install').hidden = false; });
  $('#install').addEventListener('click', async () => {
    if (!installEvt) return;
    installEvt.prompt();
    await installEvt.userChoice.catch(() => null);
    installEvt = null;
    $('#install').hidden = true;
  });
  window.addEventListener('appinstalled', () => { $('#install').hidden = true; toast('Music je nainstalovaná na ploše'); });
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('/music/sw.js', { scope: '/music/' }).catch(() => null));
  }

  /* ---------- účet a start ---------- */
  async function setUser(user) {
    if (!user) { state.me = null; paintMe(); await loadLiked(); if (state.tab === 'libi') renderList(); return; }
    const { data } = await sb.from('profiles').select(PERSON_COLS + ',is_moderator').eq('id', user.id).maybeSingle();
    state.me = data || null;
    paintMe();
    await loadLiked();
    if (state.tab === 'libi') renderList();
  }
  function paintMe() {
    const b = $('#me');
    b.setAttribute('aria-label', state.me ? 'Účet: ' + state.me.display_name : 'Přihlásit se');
    put(b, state.me ? avatar(state.me) : icon('user'));
  }
  let lastUid;
  sb.auth.onAuthStateChange((event, session) => {
    const uid = session && session.user ? session.user.id : null;
    if (uid === lastUid) return;
    lastUid = uid;
    // Volání Supabase uvnitř této události se odkládá (doporučení knihovny).
    setTimeout(() => setUser(session && session.user), 0);
  });

  paintModes();
  updateMediaActions();
  const startTab = new URLSearchParams(location.search).get('tab');
  if (startTab === 'ulozene' || startTab === 'libi') { const c = $('.chip[data-tab="' + startTab + '"]'); if (c) c.click(); }
  (async () => {
    await loadTracks();
    const autoPlay = new URLSearchParams(location.search).get('play') === '1';
    const m = /^#\/t\/([0-9a-f-]{36})$/i.exec(location.hash);
    if (!m) { if (autoPlay && state.tracks.length) { setQueue(state.tracks, 0); startTrack(true); } return; }
    let t = state.tracks.find((x) => x.id === m[1]);
    if (!t) {
      const { data } = await sb.from('videos').select(TRACK_COLS).eq('id', m[1]).eq('removed', false).maybeSingle();
      t = data;
    }
    if (!t) { toast('Tahle skladba už není dostupná.', true); history.replaceState(null, '', '/music/'); return; }
    const list = state.tracks.includes(t) ? state.tracks : [t, ...state.tracks];
    setQueue(list, list.indexOf(t));
    startTrack(autoPlay);
    if (!autoPlay) openNP();
  })();
})();
