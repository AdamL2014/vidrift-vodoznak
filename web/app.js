/* VidRift – skutečná aplikace: účty, nahrávání videí, komentáře, odběry a veřejný chat (Supabase). */
(() => {
  'use strict';

  const SB_URL = 'https://okcnditfcurqegbeshqc.supabase.co';
  const SB_KEY = 'sb_publishable_0eDwvgDTjx5k1V3c31M05A_UhwDZ-Xx';
  const MAX_BYTES = 500 * 1024 * 1024;   // jedno video v Backblaze B2 (po zmenšení)
  const MAX_INPUT = 2 * 1024 * 1024 * 1024; // vybraný soubor před zmenšením
  const CH_QUOTA = 1024 * 1024 * 1024;     // 1 GB na kanál (hlídá i server)
  const BRAND_MAX = 5 * 1024 * 1024;
  const PROFILE_COLS = 'id,username,display_name,bio,is_moderator,is_verified,avatar_path,banner_path,created_at';
  const PERSON_COLS = 'id,username,display_name,avatar_path,is_verified';
  const SVG_NS = 'http://www.w3.org/2000/svg';

  /* ---------- pomocné funkce ---------- */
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
  const icon = (id, size = 20) => {
    const s = document.createElementNS(SVG_NS, 'svg');
    s.setAttribute('width', size);
    s.setAttribute('height', size);
    s.setAttribute('aria-hidden', 'true');
    const u = document.createElementNS(SVG_NS, 'use');
    u.setAttribute('href', '#i-' + id);
    s.append(u);
    return s;
  };
  const put = (node, ...kids) => node.replaceChildren(...kids.flat().filter((k) => k != null && k !== false));
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const ini = (name) => (name || '?').replace(/[^A-Za-zÀ-ž0-9]/g, '').slice(0, 2).toUpperCase() || '?';
  const PALETTE = [
    ['#1a0b3d', '#ff2bd6', '#00f0ff'], ['#06223d', '#00b4ff', '#f7e600'], ['#2b0a3a', '#7a2bff', '#ff2bd6'],
    ['#0b2a2a', '#00d9a0', '#00f0ff'], ['#3a0a22', '#ff4d6d', '#f7e600'], ['#101042', '#3d5bff', '#2dff9a'],
    ['#2a1200', '#ff8a00', '#ff2bd6'], ['#07123a', '#ff2bd6', '#00b4ff']
  ];
  const hash = (s) => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) | 0; return Math.abs(h); };
  const colors = (seed) => { const c = PALETTE[hash(seed) % PALETTE.length]; return { '--c1': c[0], '--c2': c[1], '--c3': c[2] }; };
  const clean = (q) => q.replace(/[%_,()*\\:."']/g, ' ').trim().slice(0, 60);
  const nf = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 1 });
  const count = (n) => n >= 1e6 ? nf.format(n / 1e6) + ' mil.' : n >= 1e3 ? nf.format(n / 1e3) + ' tis.' : String(n);
  const plural = (n, one, few, many) => n === 1 ? one : n >= 2 && n <= 4 ? few : many;
  const dur = (s) => { s = Math.round(s || 0); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = String(s % 60).padStart(2, '0'); return h ? h + ':' + String(m).padStart(2, '0') + ':' + x : m + ':' + x; };
  const ago = (iso) => {
    const s = (Date.now() - new Date(iso).getTime()) / 1000;
    if (s < 60) return 'právě teď';
    const u = [[31536000, 'rokem', 'lety'], [2592000, 'měsícem', 'měsíci'], [604800, 'týdnem', 'týdny'], [86400, 'dnem', 'dny'], [3600, 'hodinou', 'hodinami'], [60, 'minutou', 'minutami']];
    for (const [sec, one, more] of u) { const n = Math.floor(s / sec); if (n >= 1) return 'před ' + (n === 1 ? one : n + ' ' + more); }
    return 'právě teď';
  };
  const hhmm = (iso) => new Date(iso).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' });
  const pubUrl = (bucket, path) => sb.storage.from(bucket).getPublicUrl(path).data.publicUrl;
  // Videa v Backblaze B2: odkazy podepisuje Edge Function „b2“.
  async function fnCall(name, action, body = {}) {
    const { data, error } = await sb.functions.invoke(name, { body: { action, ...body } });
    if (error) {
      let m = error.message;
      try { const j = await error.context.json(); if (j && j.error) m = j.error; } catch (_) { /* odpověď bez JSON */ }
      throw new Error(m);
    }
    return data;
  }
  async function b2(action, body = {}) {
    const { data, error } = await sb.functions.invoke('b2', { body: { action, ...body } });
    if (error) {
      let m = error.message;
      try { const j = await error.context.json(); if (j && j.error) m = j.error; } catch (_) { /* odpověď bez JSON */ }
      throw new Error(m);
    }
    return data;
  }
  const putFile = (url, blob, onProgress) => new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('PUT', url);
    x.setRequestHeader('Content-Type', blob.type);
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    x.onload = () => (x.status >= 200 && x.status < 300 ? resolve() : reject(new Error('upload ' + x.status)));
    x.onerror = () => reject(new Error('Failed to fetch'));
    x.send(blob);
  });
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const pref = (k, d) => { try { const v = localStorage.getItem('vr-' + k); return v == null ? d : v; } catch (_) { return d; } };
  const setPref = (k, v) => { try { localStorage.setItem('vr-' + k, String(v)); } catch (_) { /* bez úložiště */ } };
  // historie sledování (jen v tomto prohlížeči)
  // aktivní profil diváka (jako na Netflixu); null = hlavní profil účtu
  const getVprof = () => { try { const o = JSON.parse(localStorage.getItem('vr-vprof') || 'null'); return o && o.id ? o : null; } catch (_) { return null; } };
  const histKey = () => { const v = getVprof(); return 'vr-history' + (v ? '-' + v.id : ''); };
  const hist = {
    all() { try { const a = JSON.parse(localStorage.getItem(histKey()) || '[]'); return Array.isArray(a) ? a : []; } catch (_) { return []; } },
    save(a) { try { localStorage.setItem(histKey(), JSON.stringify(a.slice(0, 80))); } catch (_) { /* bez úložiště */ } },
    put(id, t, d, m) { if (pref('history', '1') !== '1') return; const a = hist.all().filter((x) => x.id !== id); a.unshift({ id, t: Math.floor(t), d: Math.floor(d), at: Date.now(), c: m && m.category, o: m && m.owner, k: m && m.kind }); hist.save(a); },
    get(id) { return hist.all().find((x) => x.id === id) || null; },
    clear() { try { localStorage.removeItem(histKey()); } catch (_) { /* bez úložiště */ } }
  };
  // Můj seznam (jako „Uložit na později“), pro každý profil zvlášť
  const listKey = () => { const v = getVprof(); return 'vr-mylist' + (v ? '-' + v.id : ''); };
  const myList = {
    all() { try { const a = JSON.parse(localStorage.getItem(listKey()) || '[]'); return Array.isArray(a) ? a : []; } catch (_) { return []; } },
    has(id) { return myList.all().includes(id); },
    toggle(id) { const a = myList.all(); const on = !a.includes(id); try { localStorage.setItem(listKey(), JSON.stringify(on ? [id, ...a].slice(0, 100) : a.filter((x) => x !== id))); } catch (_) { /* bez úložiště */ } return on; }
  };
  // Doporučovací algoritmus: co sleduješ (kategorie, kanály), oblíbenost, čerstvost; už dokoukané jde dolů.
  function recommend(list, like) {
    if (pref('algo', '1') !== '1') return list.slice();
    const h = hist.all(), catW = {}, chW = {};
    h.forEach((x, i) => { const w = 1 / (1 + i * 0.15); if (x.c) catW[x.c] = (catW[x.c] || 0) + w; if (x.o) chW[x.o] = (chW[x.o] || 0) + w; });
    const seen = new Map(h.map((x) => [x.id, x]));
    const now = Date.now(), day = new Date().toDateString();
    return list.map((v) => {
      const age = (now - new Date(v.created_at).getTime()) / 864e5;
      let sc = Math.log10(1 + (v.views || 0)) * 1.2 + 2 / (1 + age / 7) + (catW[v.category] || 0) * 1.5 + (chW[v.owner] || 0) * 1.2;
      if (like) { if (v.category === like.category) sc += 2; if (v.owner === like.owner) sc += 1.5; if (v.kind !== 'video' && v.kind === like.kind) sc += 1; }
      const sx = seen.get(v.id);
      if (sx) sc -= sx.d && sx.t > sx.d * 0.9 ? 4 : sx.t === 0 ? 4 : 1;
      sc += (hash(v.id + day) % 100) / 400; // trocha pestrosti, každý den jiná
      return [sc, v];
    }).sort((a, b) => b[0] - a[0]).map((x) => x[1]);
  }
  // Zvuk intra (syntetizovaný, žádný cizí soubor)
  let actx = null, verb = null;
  function vrSound(short) {
    if (pref('sound', '1') !== '1') return;
    try {
      const A = actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      if (A.state === 'suspended') A.resume();
      const t0 = A.currentTime + 0.05, len = short ? 1.6 : 2.8;
      // dozvuk (sál) – vygenerovaná odezva místo souboru
      if (!verb) {
        verb = A.createConvolver();
        const n = A.sampleRate * 2.6, ir = A.createBuffer(2, n, A.sampleRate);
        for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let k = 0; k < n; k++) d[k] = (Math.random() * 2 - 1) * Math.pow(1 - k / n, 3.2); }
        verb.buffer = ir;
      }
      const master = A.createDynamicsCompressor(); master.threshold.value = -14; master.ratio.value = 4;
      const outG = A.createGain(); outG.gain.value = 0.85;
      master.connect(outG); outG.connect(A.destination);
      const wet = A.createGain(); wet.gain.value = 0.35; verb.connect(wet); wet.connect(master);
      const bus = A.createGain(); bus.connect(master); bus.connect(verb);
      const env = (g, at, peak, a, d) => { g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(peak, at + a); g.gain.exponentialRampToValueAtTime(0.0001, at + a + d); };
      // 1) „vzduch“ – šumový nádech, který se zvedá
      const nb = A.createBuffer(1, A.sampleRate * 0.9, A.sampleRate), nd = nb.getChannelData(0);
      for (let k = 0; k < nd.length; k++) nd[k] = Math.random() * 2 - 1;
      const ns = A.createBufferSource(); ns.buffer = nb;
      const nf = A.createBiquadFilter(); nf.type = 'bandpass'; nf.Q.value = 1.2; nf.frequency.setValueAtTime(300, t0); nf.frequency.exponentialRampToValueAtTime(4000, t0 + 0.8);
      const ng = A.createGain(); ng.gain.setValueAtTime(0.0001, t0); ng.gain.exponentialRampToValueAtTime(0.18, t0 + 0.7); ng.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.88);
      ns.connect(nf); nf.connect(ng); ng.connect(bus); ns.start(t0); ns.stop(t0 + 0.9);
      // 2) dva údery „TA–DUM“: hluboký buben + sub
      const boom = (at, f, vol, d) => {
        const o = A.createOscillator(), g = A.createGain();
        o.type = 'sine'; o.frequency.setValueAtTime(f * 2.2, at); o.frequency.exponentialRampToValueAtTime(f, at + 0.09);
        env(g, at, vol, 0.006, d); o.connect(g); g.connect(bus); o.start(at); o.stop(at + d + 0.1);
        const c = A.createOscillator(), cg = A.createGain(), cf = A.createBiquadFilter(); // klik úderu
        c.type = 'square'; c.frequency.value = f * 4; cf.type = 'lowpass'; cf.frequency.value = 900;
        env(cg, at, vol * 0.25, 0.002, 0.05); c.connect(cf); cf.connect(cg); cg.connect(bus); c.start(at); c.stop(at + 0.1);
      };
      const tA = t0 + 0.85, tB = tA + 0.42;
      boom(tA, 55, 0.9, 0.45);
      boom(tB, 41, 1.0, short ? 1.0 : 1.7);
      // 3) svítivý akord (D moll add9), rozladěné pily přes otvírající se filtr
      const cf = A.createBiquadFilter(); cf.type = 'lowpass'; cf.Q.value = 6;
      cf.frequency.setValueAtTime(220, tB); cf.frequency.exponentialRampToValueAtTime(5200, tB + 0.6); cf.frequency.exponentialRampToValueAtTime(900, tB + len);
      const cg = A.createGain(); env(cg, tB, 0.22, 0.12, len); cf.connect(cg); cg.connect(bus);
      [73.42, 146.83, 220, 293.66, 349.23, 440, 659.25].forEach((f) => [-7, 7].forEach((det) => {
        const o = A.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det;
        o.connect(cf); o.start(tB); o.stop(tB + len + 0.2);
      }));
      // 4) jiskra nahoře (třpyt)
      [1318.5, 1760, 2637].forEach((f, k) => {
        const o = A.createOscillator(), g = A.createGain(); o.type = 'triangle'; o.frequency.value = f;
        env(g, tB + 0.05 + k * 0.07, 0.05, 0.01, 0.9); o.connect(g); g.connect(bus); o.start(tB); o.stop(tB + 1.5);
      });
    } catch (_) { /* bez zvuku */ }
  }
  const KIND_LABEL = { film: 'FILM', trailer: 'OFICIÁLNÍ TRAILER', teaser: 'TEASER' };
  const kindBadge = (k) => KIND_LABEL[k] ? el('span', { class: 'kbadge k-' + k, text: KIND_LABEL[k] }) : null;
  const fmtDate = (d) => new Date(d + 'T00:00:00').toLocaleDateString(document.documentElement.lang === 'en' ? 'en-GB' : 'cs-CZ', { day: 'numeric', month: 'long', year: 'numeric' });
  const noSave = (e) => e.preventDefault();

  /* ---------- vzhled kanálu: ikonka, banner, ověření ---------- */
  function avatar(p, cls = 'av') {
    const n = el('div', { class: cls, vars: colors(p.username), 'aria-hidden': 'true' });
    if (p.avatar_path) n.append(el('img', { src: pubUrl('brand', p.avatar_path), alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' }));
    else n.textContent = ini(p.display_name);
    return n;
  }
  const badge = (p) => p && p.is_verified
    ? el('span', { class: 'vbadge', role: 'img', title: 'Ověřený kanál', 'aria-label': 'Ověřený kanál' }, icon('check', 16))
    : null;
  const nameLine = (p, cls) => el('span', { class: 'nline' + (cls ? ' ' + cls : '') }, el('span', { class: 'nl-t', text: p.display_name }), badge(p));
  // Animovaný banner (GIF/WebP) se při omezeném pohybu zastaví na prvním snímku.
  function bannerImg(path) {
    const img = el('img', { src: pubUrl('brand', path), alt: '', decoding: 'async', draggable: 'false' });
    if (reduceMotion.matches && /\.(gif|webp)$/i.test(path)) {
      img.addEventListener('load', () => {
        const c = el('canvas', { 'aria-hidden': 'true' });
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        try { c.getContext('2d').drawImage(img, 0, 0); img.replaceWith(c); } catch (_) { /* nechat obrázek */ }
      }, { once: true });
    }
    return img;
  }
  function banner(p, cls = 'banner') {
    const n = el('div', { class: cls + (p.banner_path ? ' has-img' : ''), vars: colors(p.username) });
    if (p.banner_path) n.append(bannerImg(p.banner_path));
    return n;
  }
  function hexAvatar(p) {
    const n = el('div', { class: 'hex', vars: colors(p.username) });
    if (p.avatar_path) n.append(el('img', { src: pubUrl('brand', p.avatar_path), alt: '', decoding: 'async', draggable: 'false' }));
    else n.textContent = ini(p.display_name);
    return n;
  }

  const ERR = {
    slow_mode: 'Zpomal trochu, další můžeš poslat za pár sekund.',
    newbie_links: 'Nové účty (prvních 24 hodin) nesmí posílat odkazy ani telefonní čísla.',
    quota_exceeded: 'Překročil bys limit 1 GB videí na kanál. Smaž nějaké starší video.',
    ai60_limit: 'AI 60 FPS jde použít jen 1× za týden. Vyber HD 720p nebo Full HD.',
    processing: 'Video se ještě připravuje – vkládáme do něj vodoznak. Zkus to za pár minut.',
    storage_full: 'Úložiště VidRiftu je plné. Zkus to později.',
    too_big: 'Video je i po zmenšení moc velké (limit 500 MB).',
    bad_type: 'Tenhle formát nejde. Použij MP4, WebM nebo MOV.',
    too_many_uploads: 'Za 24 hodin jde nahrát nejvýš 10 videí.',
    file_missing: 'Soubor se nenahrál celý. Zkus to znovu.',
    not_authenticated: 'Nejdřív se přihlas.',
    not_moderator: 'Na tohle nemáš oprávnění.',
    chat_age_locked: 'Chat je od 15 let. 🔒',
    too_young: 'VidRift je od 10 let.',
    parent_email_required: 'Zadej e-mail rodiče.',
    bad_birth_date: 'Zadej správné datum narození.',
    bad_path: 'Soubor se uložil na špatné místo. Zkus to znovu.',
    'maximum allowed size': 'Soubor je moc velký.',
    'mime type': 'Tenhle typ souboru server nepřijme.',
    'Invalid login credentials': 'Špatný e-mail nebo heslo.',
    'Email not confirmed': 'E-mail ještě není potvrzený. Klikni na odkaz v e-mailu.',
    'User already registered': 'Účet s tímto e-mailem už existuje. Přihlas se.',
    'Password should be at least': 'Heslo musí mít aspoň 8 znaků.',
    'Password should contain at least one character': 'Heslo musí mít malé i velké písmeno a číslo.'
  };
  const errText = (e) => {
    const m = (e && (e.message || e.error_description || e.msg)) || '';
    for (const [k, v] of Object.entries(ERR)) if (m.includes(k)) return v;
    if (e && e.code === '23505') return 'Tohle už je uložené.';
    if (/rate limit/i.test(m)) return 'Moc pokusů za sebou. Zkus to za chvíli.';
    if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Nepodařilo se spojit se serverem. Zkontroluj internet.';
    return 'Něco se pokazilo' + (m ? ': ' + m : '.');
  };

  const toastEl = $('#toast');
  let toastT = 0;
  function toast(text, bad) {
    toastEl.textContent = text;
    toastEl.className = 'toast' + (bad ? ' err' : '');
    toastEl.hidden = false;
    clearTimeout(toastT);
    toastT = setTimeout(() => { toastEl.hidden = true; }, 4200);
  }

  if (!window.supabase || !window.supabase.createClient) {
    $('#content').prepend(el('div', { class: 'empty', role: 'alert' }, el('b', { text: 'NELZE NAČÍST' }), el('div', { class: 'mu', text: 'Chybí knihovna pro připojení k serveru. Obnov stránku.' })));
    return;
  }
  const sb = window.supabase.createClient(SB_URL, SB_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });

  /* ---------- stav ---------- */
  const state = {
    route: 'videa', param: '', cat: 'vse', q: '',
    user: null, me: null,
    follows: new Set(),
    room: 'cz-povidani', chat: null,
    profiles: new Map()
  };
  const CATS = [['vse', 'Vše'], ['hry', 'Hry'], ['hudba', 'Hudba'], ['tvorba', 'Tvorba'], ['zabava', 'Zábava'], ['vzdelavani', 'Vzdělávání']];
  const CAT_NAME = Object.fromEntries(CATS);

  // Shorts, chat a hry jen pro přihlášené
  function locked(fn, id, title) {
    return (root) => {
      if (state.me) return fn(root);
      ++renderSeq;
      put(root, ...head(id, title), el('div', { class: 'lockbox' },
        el('div', { class: 'lock-ico', 'aria-hidden': 'true', text: '🔒' }),
        el('b', { class: 'disp', text: 'Přihlas se a můžeš pokračovat' }),
        el('div', { class: 'mu', text: 'Filmy, videa, Shorts, chat a hry jsou jen pro přihlášené. Je to zdarma.' }),
        el('div', { class: 'row', style: 'justify-content:center' },
          el('button', { class: 'btn pri', type: 'button', text: 'Přihlásit se', onclick: () => openAuth('login') }),
          el('button', { class: 'btn', type: 'button', text: 'Vytvořit účet', onclick: () => openAuth('signup') }))));
    };
  }
  const ROUTES = {
    videa: { title: 'Videa', ph: 'Hledat videa…', render: renderVideos },
    shorts: { title: 'Shorts', ph: 'Hledání vypnuto', render: locked(renderShorts, 'shorts', 'Shorts') },
    kanaly: { title: 'Kanály', ph: 'Hledat kanály…', render: renderChannels },
    kanal: { title: 'Kanál', ph: 'Hledat videa…', render: renderChannel, nav: 'kanaly' },
    hry: { title: 'Hry', ph: 'Hledat hry…', render: locked(renderGames, 'hry', 'Hry') },
    editor: { title: 'Editor her', ph: 'Hledání vypnuto', render: locked(renderEditor, 'editor', 'Editor her'), nav: 'hry' },
    zpravy: { title: 'Zprávy', ph: 'Hledání vypnuto', render: locked(renderChat, 'zpravy', 'Zprávy') },
    tv: { title: 'Přihlásit televizi', ph: 'Hledání vypnuto', render: locked(renderTvApprove, 'tv', 'Přihlásit televizi'), nav: 'nastaveni' },
    nenalezeno: { title: 'Stránka nenalezena', ph: 'Hledat videa…', render: render404, nav: 'videa' },
    nastaveni: { title: 'Nastavení', ph: 'Hledání vypnuto', render: renderSettings },
    studio: { title: 'VidRift Studio', ph: 'Hledat ve svých videích…', render: renderStudio },
    adrrexai: { title: 'Přihlášení přes AdrrexAI', ph: 'Hledání vypnuto', render: renderAdrrexAI, nav: 'videa' }
  };

  const head = (id, title, sub) => [
    el('div', { class: 'head' },
      el('h1', { id: 'h-' + id, tabindex: '-1', text: title }),
      el('div', { class: 'uline' }),
      sub ? el('div', { class: 'mu', text: sub }) : null
    )
  ];
  const emptyBox = (title, sub, action) => el('div', { class: 'empty', role: 'status' }, el('b', { text: title.toUpperCase() }), el('div', { class: 'mu', text: sub }), action ? el('div', { style: 'margin-top:14px' }, action) : null);
  const loading = () => el('div', { class: 'loading', 'aria-label': 'Načítám' }, el('div', { class: 'spin' }));
  let renderSeq = 0;

  /* ---------- přihlášení ---------- */
  async function loadMe() {
    const { data } = await sb.auth.getSession();
    state.user = data.session ? data.session.user : null;
    state.me = null;
    state.follows = new Set();
    if (state.user) {
      const [p, f, ag] = await Promise.all([
        sb.from('profiles').select(PROFILE_COLS).eq('id', state.user.id).maybeSingle(),
        sb.from('follows').select('channel').eq('follower', state.user.id),
        sb.from('ages').select('birth_date').eq('user_id', state.user.id).maybeSingle()
      ]);
      state.me = p.data || null;
      state.under15 = false;
      if (ag.data && ag.data.birth_date) {
        const lim = new Date(); lim.setFullYear(lim.getFullYear() - 15);
        state.under15 = new Date(ag.data.birth_date + 'T00:00:00') > lim;
      }
      if (f.data) state.follows = new Set(f.data.map((r) => r.channel));
    }
    paintAccount();
  }
  function paintAccount() {
    const label = $('#account-label');
    const btn = $('#account');
    if (state.me) {
      label.textContent = state.me.display_name;
      btn.setAttribute('aria-label', 'Účet: ' + state.me.display_name);
      btn.setAttribute('aria-haspopup', 'menu');
      $('#menu-channel').href = '#/kanal/' + state.me.username;
    } else {
      label.textContent = 'Přihlásit';
      btn.setAttribute('aria-label', 'Přihlásit se');
      btn.removeAttribute('aria-haspopup');
    }
  }
  // mobil: tlačítko „Více“ ve spodním menu
  const moreBtn = $('#bnav-more');
  if (moreBtn) moreBtn.addEventListener('click', () => {
    const go = (href) => () => { closeSheet(); location.hash = href; };
    const item = (ic, t, d, fn) => el('button', { class: 'more-it', type: 'button', onclick: fn }, icon(ic, 24), el('span', {}, el('b', { text: t }), el('small', { class: 'mu', text: d })));
    openSheet(
      el('h2', { id: 'sheet-title', class: 'disp', text: 'Více' }),
      el('div', { class: 'more-grid' },
        item('upload', 'Nahrát video', 'Video, film nebo Short', () => { closeSheet(); $('#upload').click(); }),
        item('zpravy', 'Zprávy', 'Chat s ostatními', go('#/zpravy')),
        item('kanaly', 'Kanály', 'Tvůrci na VidRiftu', go('#/kanaly')),
        item('studio', 'Studio', 'Tvoje videa a koncepty', go('#/studio')),
        item('gear', 'Nastavení', 'Účet, přehrávání, aplikace', go('#/nastaveni')),
        item('cast', 'Přihlásit televizi', 'Naskenuj QR kód z televize', () => { closeSheet(); state.scanTv = true; if (location.hash === '#/tv') show(false); else location.hash = '#/tv'; }),
        window.VidRiftNative && window.VidRiftNative.checkUpdate ? item('install', 'Aktualizace aplikace', 'Verze ' + (window.VidRiftNative.appVersion ? window.VidRiftNative.appVersion() : '?'), () => { closeSheet(); window.VidRiftNative.checkUpdate(); }) : null,
        $('#install') && !$('#install').hidden ? item('install', 'Nainstalovat', 'VidRift jako aplikace', () => { closeSheet(); $('#install').click(); }) : null),
      el('button', { class: 'btn ghost', type: 'button', text: 'Zavřít', onclick: closeSheet }));
  });
  const menu = $('#acct-menu');
  $('#account').addEventListener('click', (e) => {
    e.stopPropagation();
    if (!state.me) { openAuth('login'); return; }
    menu.hidden = !menu.hidden;
    if (!menu.hidden) $('#menu-channel').focus();
  });
  document.addEventListener('click', (e) => { if (!menu.hidden && !menu.contains(e.target)) menu.hidden = true; });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) { menu.hidden = true; $('#account').focus(); } });
  $('#menu-channel').addEventListener('click', () => { menu.hidden = true; });
  $('#menu-studio').addEventListener('click', () => { menu.hidden = true; });
  $('#menu-settings').addEventListener('click', () => { menu.hidden = true; });
  $('#menu-logout').addEventListener('click', async () => {
    menu.hidden = true;
    await sb.auth.signOut();
    toast('Odhlášeno.');
  });
  const needLogin = (why) => { toast(why || 'Nejdřív se přihlas.'); openAuth('login'); };

  /* ---------- univerzální dialog ---------- */
  const sheet = $('#sheet');
  const sheetBody = $('#sheet-body');
  function openSheet(...kids) {
    put(sheetBody, ...kids);
    if (!sheet.open) sheet.showModal();
    const f = sheetBody.querySelector('input,textarea,select,button');
    if (f) f.focus();
  }
  const closeSheet = () => { if (sheet.open) sheet.close(); };
  sheet.addEventListener('click', (e) => { if (e.target === sheet && !sheet.dataset.busy) closeSheet(); });
  sheet.addEventListener('cancel', (e) => { if (sheet.dataset.busy) e.preventDefault(); });

  function openAuth(mode) {
    const tab = (m, t) => el('button', { type: 'button', role: 'tab', 'aria-selected': String(mode === m), text: t, onclick: () => openAuth(m) });
    const err = el('div', { class: 'err', role: 'alert' });
    const email = el('input', { type: 'email', required: true, autocomplete: 'email', maxlength: '120' });
    const pass = el('input', { type: 'password', required: true, minlength: mode === 'login' ? '6' : '8', maxlength: '72', autocomplete: mode === 'login' ? 'current-password' : 'new-password' });
    const submit = el('button', { class: 'btn pri', type: 'submit', text: mode === 'login' ? 'Přihlásit se' : 'Vytvořit účet' });
    let form;
    if (mode === 'login') {
      form = el('form', { class: 'sheet', style: 'padding:0', onsubmit: async (e) => {
        e.preventDefault();
        err.textContent = ''; submit.disabled = true;
        const { error } = await sb.auth.signInWithPassword({ email: email.value.trim(), password: pass.value });
        submit.disabled = false;
        if (error) { err.textContent = errText(error); return; }
        closeSheet();
        toast('Vítej zpátky! 👋');
      } },
      el('label', { class: 'field' }, el('span', { text: 'E-mail' }), email),
      el('label', { class: 'field' }, el('span', { text: 'Heslo' }), pass),
      err, submit);
    } else {
      const uname = el('input', { type: 'text', required: true, minlength: '3', maxlength: '20', pattern: '[a-z0-9_]{3,20}', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false' });
      uname.addEventListener('input', () => { uname.value = uname.value.toLowerCase().replace(/[^a-z0-9_]/g, ''); });
      const dname = el('input', { type: 'text', required: true, maxlength: '40', autocomplete: 'nickname' });
      const bdate = el('input', { type: 'date', required: true, max: new Date().toISOString().slice(0, 10), min: '1900-01-01' });
      const pmail = el('input', { type: 'email', maxlength: '120', autocomplete: 'off' });
      const parentBox = el('div', { class: 'field', hidden: true },
        el('label', { class: 'field' }, el('span', { text: 'E-mail rodiče (pod 15 let povinný)' }), pmail),
        el('small', { text: 'Je ti méně než 15 let, proto musí s účtem souhlasit rodič. Chat bude zamčený do 15 let.' }));
      const ageOf = () => {
        if (!bdate.value) return null;
        const b = new Date(bdate.value + 'T00:00:00'), n = new Date();
        let a = n.getFullYear() - b.getFullYear();
        if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) a--;
        return a;
      };
      bdate.addEventListener('change', () => { const a = ageOf(); parentBox.hidden = !(a != null && a >= 10 && a < 15); pmail.required = !parentBox.hidden; });
      const rules = el('input', { type: 'checkbox', required: true });
      form = el('form', { class: 'sheet', style: 'padding:0', onsubmit: async (e) => {
        e.preventDefault();
        err.textContent = '';
        if (!/^[a-z0-9_]{3,20}$/.test(uname.value)) { err.textContent = 'Jméno kanálu: 3 až 20 znaků, jen malá písmena bez diakritiky, čísla a _.'; return; }
        const a = ageOf();
        if (a == null || a > 120) { err.textContent = 'Zadej správné datum narození.'; return; }
        if (a < 10) { err.textContent = 'VidRift je od 10 let. Počkej prosím, až ti bude 10. 🙂'; return; }
        if (a < 15 && (!pmail.value.trim() || pmail.value.trim().toLowerCase() === email.value.trim().toLowerCase())) { err.textContent = 'Zadej e-mail rodiče (jiný než tvůj).'; return; }
        submit.disabled = true;
        const taken = await sb.from('profiles').select('id').eq('username', uname.value).maybeSingle();
        if (taken.data) { submit.disabled = false; err.textContent = 'Jméno @' + uname.value + ' už má někdo jiný.'; return; }
        const { data, error } = await sb.auth.signUp({
          email: email.value.trim(), password: pass.value,
          options: { emailRedirectTo: location.origin + '/', data: { username: uname.value, display_name: dname.value.trim(), birth_date: bdate.value, parent_email: a < 15 ? pmail.value.trim() : '' } }
        });
        submit.disabled = false;
        if (error) { err.textContent = /Database error/i.test(error.message) ? 'Účet se nepodařilo založit. Zkus jiné jméno kanálu.' : errText(error); return; }
        if (data.session) { closeSheet(); toast('Účet je hotový. Vítej na VidRiftu! 🎉'); return; }
        put(sheetBody, 
          el('h2', { id: 'sheet-title', class: 'disp', text: 'Potvrď e-mail' }),
          el('p', { text: 'Poslali jsme ti e-mail na ' + email.value.trim() + '. Klikni v něm na odkaz a pak se přihlas.' }),
          el('p', { class: 'mu', text: 'Nevidíš ho? Podívej se i do složky Spam.' }),
          el('button', { class: 'btn', type: 'button', text: 'Rozumím', onclick: closeSheet })
        );
      } },
      el('label', { class: 'field' }, el('span', { text: 'Jméno kanálu (adresa)' }), uname, el('small', { text: 'Bude v adrese kanálu jako @jmeno. Jen a–z, 0–9 a _.' })),
      el('label', { class: 'field' }, el('span', { text: 'Zobrazované jméno' }), dname),
      el('label', { class: 'field' }, el('span', { text: 'E-mail' }), email),
      el('label', { class: 'field' }, el('span', { text: 'Heslo (aspoň 8 znaků, malé i velké písmeno a číslo)' }), pass),
      el('label', { class: 'field' }, el('span', { text: 'Datum narození' }), bdate, el('small', { text: 'VidRift je od 10 let. Datum neuvidí nikdo jiný.' })),
      parentBox,
      el('label', { class: 'check' }, rules, el('span', { text: 'Souhlasím s pravidly: nic nelegálního, žádné cizí osobní údaje, žádné šikanování. Porušující obsah se smaže.' })),
      err, submit);
    }
    openSheet(
      el('h2', { id: 'sheet-title', class: 'disp', text: mode === 'login' ? 'Přihlášení' : 'Nový účet' }),
      el('div', { class: 'tabs', role: 'tablist' }, tab('login', 'Přihlásit'), tab('signup', 'Registrovat')),
      form,
      el('div', { class: 'or-line', 'aria-hidden': 'true' }, el('span', { text: 'nebo' })),
      el('button', { class: 'btn axbtn', type: 'button', text: 'Přihlásit přes AdrrexAI', onclick: startAdrrexAI }),
      el('button', { class: 'btn ghost sm', type: 'button', text: 'Zavřít', onclick: closeSheet })
    );
  }

  /* ---------- Přihlásit přes AdrrexAI (OpenID Connect, kód + PKCE řeší server: edge funkce adrrexai-login) ----------
     Prohlížeč VidRiftu nikdy nevidí heslo ani tokeny AdrrexAI. Z návratu dostane jen jednorázový lístek, který si u serveru
     vymění za přihlášení do VidRiftu. */
  const AX_FN = SB_URL + '/functions/v1/adrrexai-login';
  const AX_ERR = {
    denied: 'Přihlášení přes AdrrexAI jsi zamítl. Nic se nestalo.',
    expired: 'Přihlášení vypršelo. Zkus to prosím znovu.',
    bad_state: 'Přihlášení se nepodařilo ověřit (možná ses vracel v jiném okně nebo prohlížeči). Zkus to znovu.',
    bad_token: 'AdrrexAI vrátil neplatné přihlášení. Zkus to znovu.',
    bad_ticket: 'Odkaz pro přihlášení je neplatný. Zkus to znovu.',
    provider: 'AdrrexAI teď nejde použít. Zkus to za chvíli.',
    not_configured: 'Přihlášení přes AdrrexAI ještě není zapnuté.',
    needs_signup: 'Nejdřív dokonči založení účtu.',
    already_linked: 'Tenhle účet AdrrexAI už je propojený. Přihlas se znovu.',
    signup_failed: 'Účet se nepodařilo založit. Zkus jiné jméno kanálu.',
    offline: 'Jsi offline. Připoj se k internetu a zkus to znovu.'
  };
  const axErr = (k) => AX_ERR[k] || ERR[k] || 'Přihlášení přes AdrrexAI se nepodařilo.';
  function startAdrrexAI() {
    if (!navigator.onLine) { toast(AX_ERR.offline, true); return; }
    const ret = /^#\/[\w\-/]{0,80}$/.test(location.hash) && !location.hash.startsWith('#/adrrexai') ? location.hash : '#/videa';
    location.assign(AX_FN + '?start=1&return=' + encodeURIComponent(ret));
  }
  async function axPost(body) {
    let r;
    try { r = await fetch(AX_FN, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SB_KEY }, body: JSON.stringify(body) }); }
    catch (e) { throw new Error('offline'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'provider');
    return j;
  }
  async function axFinish(j, ret) {
    const { error } = await sb.auth.verifyOtp({ token_hash: j.token_hash, type: j.type || 'magiclink' });
    if (error) throw new Error('expired');
    toast('Přihlášeno přes AdrrexAI. Vítej!');
    location.replace(location.pathname + (ret || '#/videa'));
  }
  function renderAdrrexAI(root) {
    const q = new URLSearchParams((location.hash.split('?')[1]) || '');
    const ticket = q.get('t') || '', e = q.get('e'), ret = /^#\/[\w\-/]{0,80}$/.test(q.get('r') || '') ? q.get('r') : '#/videa';
    // lístek hned smazat z adresního řádku a historie
    try { history.replaceState(null, '', location.pathname + '#/adrrexai'); } catch (x) {}
    const box = el('div', { class: 'axbox' });
    put(root, ...head('adrrexai', 'Přihlášení přes AdrrexAI'), box);
    const fail = (k) => put(box, el('p', { class: 'err', role: 'alert', text: axErr(k) }),
      el('div', { class: 'row' }, el('button', { class: 'btn pri', type: 'button', text: 'Zkusit znovu', onclick: startAdrrexAI }), el('a', { class: 'btn ghost', href: '#/videa', text: 'Zpět' })));
    if (e) { fail(e); return; }
    if (!ticket) { if (state.me) location.replace(location.pathname + '#/videa'); else fail('bad_ticket'); return; }
    put(box, loading());
    (async () => {
      const info = await axPost({ action: 'info', ticket });
      if (!info.new) { await axFinish(await axPost({ action: 'redeem', ticket }), ret); return; }
      // první přihlášení: VidRift potřebuje jméno kanálu a datum narození (platforma je od 10 let)
      const err = el('div', { class: 'err', role: 'alert' });
      const uname = el('input', { type: 'text', required: true, minlength: '3', maxlength: '20', pattern: '[a-z0-9_]{3,20}', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false' });
      uname.addEventListener('input', () => { uname.value = uname.value.toLowerCase().replace(/[^a-z0-9_]/g, ''); });
      const dname = el('input', { type: 'text', required: true, maxlength: '40', value: info.name || '' });
      const bdate = el('input', { type: 'date', required: true, max: new Date().toISOString().slice(0, 10), min: '1900-01-01' });
      const pmail = el('input', { type: 'email', maxlength: '120', autocomplete: 'off' });
      const parentBox = el('label', { class: 'field', hidden: true }, el('span', { text: 'E-mail rodiče (pod 15 let povinný)' }), pmail);
      const ageOf = () => { if (!bdate.value) return null; const b = new Date(bdate.value + 'T00:00:00'), n = new Date(); let a = n.getFullYear() - b.getFullYear(); if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) a--; return a; };
      bdate.addEventListener('change', () => { const a = ageOf(); parentBox.hidden = !(a != null && a >= 10 && a < 15); pmail.required = !parentBox.hidden; });
      const rules = el('input', { type: 'checkbox', required: true });
      const submit = el('button', { class: 'btn pri', type: 'submit', text: 'Dokončit a přihlásit' });
      put(box, el('p', { class: 'mu', text: 'Tvůj účet AdrrexAI je ověřený. Ještě potřebujeme pár údajů pro VidRift – jen poprvé.' }),
        el('form', { class: 'sheet', style: 'padding:0', onsubmit: async (ev) => {
          ev.preventDefault(); err.textContent = '';
          const a = ageOf();
          if (!/^[a-z0-9_]{3,20}$/.test(uname.value)) { err.textContent = 'Jméno kanálu: 3 až 20 znaků, jen malá písmena bez diakritiky, čísla a _.'; return; }
          if (a == null || a > 120) { err.textContent = 'Zadej správné datum narození.'; return; }
          if (a < 10) { err.textContent = 'VidRift je od 10 let. Počkej prosím, až ti bude 10.'; return; }
          if (a < 15 && !pmail.value.trim()) { err.textContent = 'Zadej e-mail rodiče.'; return; }
          submit.disabled = true;
          try { await axFinish(await axPost({ action: 'signup', ticket, username: uname.value, display_name: dname.value.trim(), birth_date: bdate.value, parent_email: a < 15 ? pmail.value.trim() : '' }), ret); }
          catch (x) { submit.disabled = false; err.textContent = x.message === 'username_taken' ? 'Jméno @' + uname.value + ' už má někdo jiný.' : axErr(x.message); }
        } },
        el('label', { class: 'field' }, el('span', { text: 'Jméno kanálu (adresa)' }), uname),
        el('label', { class: 'field' }, el('span', { text: 'Zobrazované jméno' }), dname),
        el('label', { class: 'field' }, el('span', { text: 'Datum narození' }), bdate, el('small', { text: 'VidRift je od 10 let. Datum neuvidí nikdo jiný.' })),
        parentBox,
        el('label', { class: 'check' }, rules, el('span', { text: 'Souhlasím s pravidly: nic nelegálního, žádné cizí osobní údaje, žádné šikanování.' })),
        err, submit));
    })().catch((x) => fail(x.message));
  }

  /* ---------- nahrávání videa ---------- */
  $('#upload').addEventListener('click', () => { if (!state.me) needLogin('Pro nahrání videa se přihlas.'); else openUpload(); });

  /* Kapitoly jako na YouTube: v popisu řádky „0:00 Úvod“, první musí být 0:00, aspoň 2 kapitoly. */
  function parseChapters(desc, total) {
    const out = [];
    for (const line of String(desc || '').split(/\n/)) {
      const m = line.match(/^\s*\(?((?:\d{1,2}:)?\d{1,2}:\d{2})\)?\s*[-–—:]?\s*(.{1,80})$/);
      if (!m) continue;
      const t = m[1].split(':').map(Number).reduce((a, x) => a * 60 + x, 0);
      if (out.length && t <= out[out.length - 1].t) continue;
      if (total && t >= total) continue;
      out.push({ t, name: m[2].trim() });
    }
    return out.length >= 2 && out[0].t === 0 ? out : [];
  }
  // podepsané odkazy na video platí 4 h – necháme si je 3 h, ať se video otevře rychleji
  const playCache = new Map();
  async function playUrls(id) {
    const c = playCache.get(id);
    if (c && Date.now() - c.at < 3 * 3600e3) return c.r;
    const r = await b2('play', { id });
    playCache.set(id, { r, at: Date.now() });
    return r;
  }

  function grabThumb(file) {
    return new Promise((resolve) => {
      const v = document.createElement('video');
      const url = URL.createObjectURL(file);
      let done = false;
      const finish = (val) => { if (done) return; done = true; URL.revokeObjectURL(url); resolve(val); };
      const dims = () => ({ w: v.videoWidth || 0, h: v.videoHeight || 0 });
      setTimeout(() => finish({ blob: null, duration: Number.isFinite(v.duration) ? v.duration : 0, ...dims() }), 12000);
      v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
      v.addEventListener('error', () => finish({ blob: null, duration: 0, w: 0, h: 0 }));
      v.addEventListener('loadedmetadata', () => { v.currentTime = Math.min(1, (v.duration || 2) / 3); });
      v.addEventListener('seeked', () => {
        try {
          const w = 640, h = Math.round(w * (v.videoHeight / v.videoWidth || 9 / 16));
          const c = document.createElement('canvas');
          c.width = w; c.height = h;
          c.getContext('2d').drawImage(v, 0, 0, w, h);
          c.toBlob((b) => finish({ blob: b, duration: v.duration || 0, ...dims() }), 'image/jpeg', 0.82);
        } catch (_) { finish({ blob: null, duration: v.duration || 0, ...dims() }); }
      }, { once: true });
    });
  }

  /* Zmenšení videa přímo v prohlížeči: 720p (hlavní) a 480p (úsporná) v jednom průchodu.
     Trvá tak dlouho, jak je video dlouhé, a karta musí zůstat otevřená. */
  const REC_TYPES = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1,opus', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  const recType = () => (window.MediaRecorder && HTMLCanvasElement.prototype.captureStream ? REC_TYPES.find((t) => MediaRecorder.isTypeSupported(t)) : null);
  // Vodoznak vypálený přímo do obrazu (jako TikTok): logo + @kanál, střídá rohy každé 4 s.
  function drawWatermark(g, w, h, t, name) {
    const s = Math.max(12, Math.round(Math.min(w, h) * 0.045));
    const corner = Math.floor(t / 4) % 2; // 0 = vlevo nahoře, 1 = vpravo dole
    g.save();
    g.font = '700 ' + s + 'px "Chakra Petch", "Exo 2", system-ui, sans-serif';
    const line2 = '@' + name;
    g.font = '700 ' + Math.round(s * 0.62) + 'px "Exo 2", system-ui, sans-serif';
    const w2 = g.measureText(line2).width;
    g.font = '700 ' + s + 'px "Chakra Petch", "Exo 2", system-ui, sans-serif';
    const w1 = g.measureText('VidRift').width + s * 1.1;
    const bw = Math.max(w1, w2), pad = s * 0.6;
    const x = corner ? w - bw - pad : pad, y = corner ? h - s * 2.4 - pad : pad;
    g.globalAlpha = 0.72;
    g.shadowColor = 'rgba(0,0,0,.75)'; g.shadowBlur = s * 0.35; g.shadowOffsetY = s * 0.06;
    // logo „play“
    const tri = g.createLinearGradient(x, y, x + s * 0.8, y + s);
    tri.addColorStop(0, '#00f0ff'); tri.addColorStop(1, '#ff2bd6');
    g.fillStyle = tri; g.beginPath(); g.moveTo(x, y + s * 0.1); g.lineTo(x + s * 0.85, y + s * 0.55); g.lineTo(x, y + s); g.closePath(); g.fill();
    g.fillStyle = '#fff'; g.textBaseline = 'top';
    g.fillText('VidRift', x + s * 1.1, y + s * 0.02);
    g.font = '700 ' + Math.round(s * 0.62) + 'px "Exo 2", system-ui, sans-serif';
    g.fillText(line2, x, y + s * 1.3);
    g.restore();
  }
  function makeVersions(file, targets, onProgress, wmName) {
    return new Promise((resolve, reject) => {
      const mime = recType();
      if (!mime) { reject(new Error('unsupported')); return; }
      const url = URL.createObjectURL(file);
      const v = document.createElement('video');
      v.playsInline = true; v.preload = 'auto'; v.src = url;
      let ac = null, raf = 0, stop = false;
      const cleanup = () => {
        stop = true;
        cancelAnimationFrame(raf);
        v.pause(); v.removeAttribute('src'); v.load();
        URL.revokeObjectURL(url);
        if (ac) ac.close().catch(() => {});
      };
      v.addEventListener('error', () => { cleanup(); reject(new Error('decode')); }, { once: true });
      v.addEventListener('loadedmetadata', async () => {
        let audio = [];
        try {
          ac = new AudioContext();
          const src = ac.createMediaElementSource(v);
          const dst = ac.createMediaStreamDestination();
          src.connect(dst); // jen do nahrávky, ne do reproduktorů
          audio = dst.stream.getAudioTracks();
        } catch (_) { /* video bez zvukové stopy nebo bez Web Audio */ }
        const outs = targets.map(({ side, bps }) => {
          // „side“ = kratší strana (720p platí i pro svislá videa: 720 × 1280)
          const k = side / Math.min(v.videoWidth, v.videoHeight);
          const w = Math.max(2, Math.round((v.videoWidth * k) / 2) * 2), h = Math.max(2, Math.round((v.videoHeight * k) / 2) * 2);
          const c = document.createElement('canvas');
          c.width = w; c.height = h;
          const stream = c.captureStream(30);
          audio.forEach((t) => stream.addTrack(t.clone()));
          const chunks = [];
          const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: bps, audioBitsPerSecond: 128000 });
          rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
          const done = new Promise((res) => { rec.onstop = () => res(new Blob(chunks, { type: mime.split(';')[0] })); });
          return { g: c.getContext('2d'), w, h, rec, done };
        });
        const draw = () => {
          if (stop) return;
          for (const o of outs) { o.g.drawImage(v, 0, 0, o.w, o.h); if (wmName) drawWatermark(o.g, o.w, o.h, v.currentTime, wmName); }
          if (v.duration) onProgress(Math.min(1, v.currentTime / v.duration));
          raf = requestAnimationFrame(draw);
        };
        v.addEventListener('ended', async () => {
          outs.forEach((o) => { if (o.rec.state !== 'inactive') o.rec.stop(); });
          const blobs = await Promise.all(outs.map((o) => o.done));
          cleanup();
          resolve(blobs);
        }, { once: true });
        try {
          if (ac && ac.state === 'suspended') await ac.resume();
          outs.forEach((o) => o.rec.start(1000));
          await v.play();
          draw();
        } catch (e) { cleanup(); reject(e); }
      }, { once: true });
    });
  }

  /* ---------- Studio: průvodce nahráváním a úpravy videa (jako YouTube Studio) ---------- */
  const KIND_OPTS = [['video', 'Video'], ['film', 'Celý film'], ['trailer', 'Trailer (oficiální)'], ['teaser', 'Teaser']];
  const VIS_OPTS = [
    ['public', '🌍 Veřejné', 'Uvidí ho každý, objeví se na hlavní stránce a u odběratelů.'],
    ['unlisted', '🔗 Neveřejné', 'Uvidí jen ten, komu pošleš odkaz. Ve výpisech se neukáže.'],
    ['private', '🔒 Soukromé', 'Uvidíš ho jen ty (a moderátoři).'],
  ];
  const THUMB_MAX = 2 * 1024 * 1024;

  // 3 snímky z videa na výběr náhledovky
  function grabFrames(file, n) {
    return new Promise((resolve) => {
      const v = document.createElement('video');
      const url = URL.createObjectURL(file);
      const out = [];
      let i = 0;
      const done = () => { URL.revokeObjectURL(url); resolve(out); };
      const t0 = setTimeout(done, 20000);
      v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
      v.addEventListener('error', () => { clearTimeout(t0); done(); });
      const next = () => { if (i >= n) { clearTimeout(t0); done(); return; } v.currentTime = (v.duration || 3) * ((i + 1) / (n + 1)); };
      v.addEventListener('loadedmetadata', next, { once: true });
      v.addEventListener('seeked', () => {
        try {
          const w = 1280, h = Math.round(w * (v.videoHeight / v.videoWidth || 9 / 16));
          const c = document.createElement('canvas');
          c.width = w; c.height = h;
          c.getContext('2d').drawImage(v, 0, 0, w, h);
          c.toBlob((b) => { if (b) out.push(b); i++; next(); }, 'image/jpeg', 0.85);
        } catch (_) { clearTimeout(t0); done(); }
      });
    });
  }
  // vlastní obrázek → JPEG 1280 px (zmenší ho a zahodí případná metadata z fotky)
  function toThumbJpeg(img) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(img);
      const im = new Image();
      im.onload = () => {
        URL.revokeObjectURL(url);
        const w = Math.min(1280, im.naturalWidth), h = Math.round(w * (im.naturalHeight / im.naturalWidth));
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        c.getContext('2d').drawImage(im, 0, 0, w, h);
        c.toBlob((b) => (b && b.size <= THUMB_MAX ? resolve(b) : reject(userErr('Obrázek se nepodařilo zpracovat.'))), 'image/jpeg', 0.86);
      };
      im.onerror = () => { URL.revokeObjectURL(url); reject(userErr('Tohle není obrázek, který umím přečíst.')); };
      im.src = url;
    });
  }
  // titulky: .vtt rovnou, .srt převedeme na .vtt
  async function readSubs(f) {
    if (f.size > THUMB_MAX) throw userErr('Soubor s titulky je moc velký (max 2 MB).');
    let t = (await f.text()).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    if (/\.srt$/i.test(f.name) || !/^WEBVTT/.test(t)) {
      if (!/-->/.test(t)) throw userErr('V souboru nejsou žádné titulky. Použij .vtt nebo .srt.');
      t = 'WEBVTT\n\n' + t.replace(/(\d\d:\d\d:\d\d),(\d\d\d)/g, '$1.$2');
    }
    t = t.replace(/<(?!\/?(?:b|i|u|c|v|lang|ruby|rt)\b)[^>]*>/gi, ''); // jen povolené značky WebVTT
    return new Blob([t], { type: 'text/vtt' });
  }
  const cleanTag = (t) => t.replace(/^#+/, '').replace(/[\u0000-\u001f<>]/g, '').trim().toLowerCase().slice(0, 30);
  const toLocalInput = (d) => { const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return z.toISOString().slice(0, 16); };
  const visText = (v) => {
    if (v.draft) return '📝 Koncept';
    if (v.publish_at && new Date(v.publish_at) > new Date()) return '⏰ Naplánováno na ' + new Date(v.publish_at).toLocaleString('cs-CZ', { dateStyle: 'short', timeStyle: 'short' });
    return (VIS_OPTS.find(([k]) => k === (v.visibility || 'public')) || VIS_OPTS[0])[1];
  };

  /* Sdílená pole videa (průvodce i úpravy): detaily, náhledovka, štítky, titulky, kapitoly, viditelnost. */
  function videoFields(v, opts = {}) {
    const f = {};
    f.title = el('input', { type: 'text', required: true, maxlength: '120', value: v.title || '', placeholder: 'Přidej název, který video vystihne' });
    f.titleCount = el('span', { class: 'mu cnt' });
    const countT = () => { f.titleCount.textContent = f.title.value.length + '/120'; };
    f.title.addEventListener('input', countT); countT();
    f.desc = el('textarea', { maxlength: '5000', rows: '6', placeholder: 'Řekni divákům, o čem video je.\nKapitoly: napiš řádky jako „0:00 Úvod“, „1:30 Hlavní část“…' });
    f.desc.value = v.description || '';
    f.kind = el('select', {}, KIND_OPTS.map(([k, t]) => el('option', { value: k, text: t, selected: k === (v.kind || 'video') })));
    f.cat = el('select', {}, CATS.filter(([id]) => id !== 'vse').map(([id, n]) => el('option', { value: id, text: n, selected: id === (v.category || 'zabava') })));

    // --- štítky ---
    let tags = Array.isArray(v.tags) ? v.tags.slice(0, 15) : [];
    const chips = el('div', { class: 'tagbox' });
    const tagIn = el('input', { type: 'text', maxlength: '30', placeholder: 'Napiš štítek a dej Enter', 'aria-label': 'Nový štítek' });
    const paintTags = () => put(chips, tags.map((t) => el('span', { class: 'tagchip' }, '#' + t,
      el('button', { type: 'button', 'aria-label': 'Odebrat štítek ' + t, text: '×', onclick: () => { tags = tags.filter((x) => x !== t); paintTags(); } }))), tagIn);
    const addTag = () => {
      for (const raw of tagIn.value.split(',')) {
        const t = cleanTag(raw);
        if (t && !tags.includes(t) && tags.length < 15) tags.push(t);
      }
      tagIn.value = ''; paintTags(); tagIn.focus();
    };
    tagIn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTag(); }
      else if (e.key === 'Backspace' && !tagIn.value && tags.length) { tags.pop(); paintTags(); tagIn.focus(); }
    });
    tagIn.addEventListener('blur', () => { if (tagIn.value.trim()) addTag(); });
    paintTags();
    f.tags = el('div', { class: 'field' }, el('span', { text: 'Štítky (max 15)' }), chips, el('div', { class: 'mu', text: 'Pomůžou lidem video najít. Např. minecraft, film, animace.' }));

    // --- náhledovka ---
    let thumbBlob = null, thumbPick = v.thumb_path ? 'cur' : (opts.autoThumb ? 'auto' : '');
    const grid = el('div', { class: 'thgrid', role: 'radiogroup', 'aria-label': 'Náhledovka' });
    const options = []; // {id, url, blob}
    if (v.thumb_path) options.push({ id: 'cur', url: pubUrl('thumbs', v.thumb_path), blob: null });
    const thIn = el('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', hidden: true });
    const paintThumbs = () => put(grid,
      el('button', { type: 'button', class: 'thopt up', onclick: () => thIn.click() }, icon('image', 26), el('span', { text: 'Nahrát vlastní' })),
      options.map((o) => el('button', { type: 'button', role: 'radio', class: 'thopt', 'aria-checked': String(thumbPick === o.id), 'aria-label': o.id === 'cur' ? 'Současná náhledovka' : 'Náhledovka ' + o.id,
        onclick: () => { thumbPick = o.id; thumbBlob = o.blob; paintThumbs(); } }, el('img', { src: o.url, alt: '' }))));
    thIn.addEventListener('change', async () => {
      const file = thIn.files[0]; thIn.value = '';
      if (!file) return;
      if (file.size > 10 * 1024 * 1024) { toast('Obrázek je moc velký (max 10 MB).', true); return; }
      try {
        const b = await toThumbJpeg(file);
        const o = { id: 'own' + Date.now(), url: URL.createObjectURL(b), blob: b };
        options.unshift(o); thumbPick = o.id; thumbBlob = b; paintThumbs();
      } catch (e) { toast(e.message, true); }
    });
    f.addFrames = (blobs) => {
      blobs.forEach((b, i) => options.push({ id: 'f' + (i + 1), url: URL.createObjectURL(b), blob: b }));
      if (!thumbPick || thumbPick === 'auto') { const o = options.find((x) => x.id === 'f2') || options.find((x) => x.blob); if (o) { thumbPick = o.id; thumbBlob = o.blob; } }
      paintThumbs();
    };
    paintThumbs();
    f.thumb = el('div', { class: 'field' }, el('span', { text: 'Náhledovka' }), el('div', { class: 'mu', text: 'Vyber snímek z videa nebo nahraj vlastní obrázek (16:9, nejlépe 1280 × 720).' }), grid, thIn);

    // --- titulky ---
    let subsBlob = null, subsRemove = false;
    const subsIn = el('input', { type: 'file', accept: '.vtt,.srt,text/vtt', hidden: true });
    const subsInfo = el('div', { class: 'mu' });
    const subsBtns = el('div', { class: 'row' });
    const paintSubs = () => {
      subsInfo.textContent = subsBlob ? '✅ Titulky připravené k uložení.' : (v.subs_path && !subsRemove ? '✅ Video má titulky.' : 'Video zatím nemá titulky.');
      put(subsBtns, el('button', { class: 'btn sm', type: 'button', onclick: () => subsIn.click() }, icon('upload', 18), subsBlob || (v.subs_path && !subsRemove) ? 'Nahradit titulky' : 'Nahrát titulky (.vtt / .srt)'),
        (subsBlob || (v.subs_path && !subsRemove)) ? el('button', { class: 'btn sm ghost', type: 'button', text: 'Odebrat', onclick: () => { subsBlob = null; subsRemove = true; paintSubs(); } }) : null);
    };
    subsIn.addEventListener('change', async () => {
      const file = subsIn.files[0]; subsIn.value = '';
      if (!file) return;
      try { subsBlob = await readSubs(file); subsRemove = false; paintSubs(); } catch (e) { toast(e.message, true); }
    });
    paintSubs();
    f.subs = el('div', { class: 'field' }, el('span', { text: 'Titulky (čeština)' }), subsInfo, subsBtns, subsIn);

    // --- kapitoly (náhled z popisu) ---
    const chapList = el('ol', { class: 'chaplist' });
    const chapNote = el('div', { class: 'mu' });
    const paintChaps = () => {
      const ch = parseChapters(f.desc.value, opts.duration || v.duration_s || 0);
      put(chapList, ch.map((c) => el('li', {}, el('b', { text: dur(c.t) }), ' ', c.name)));
      chapNote.textContent = ch.length ? 'Kapitoly se ukážou na liště přehrávače.' : 'Kapitoly se vytvoří z popisu: první řádek musí být „0:00 …“ a potřebuješ aspoň 2 kapitoly.';
    };
    f.desc.addEventListener('input', paintChaps);
    paintChaps();
    f.chapters = el('div', { class: 'field' }, el('span', { text: 'Kapitoly' }), chapNote, chapList);

    // --- viditelnost + plánování ---
    let vis = v.visibility || 'public';
    const visBox = el('div', { class: 'vislist', role: 'radiogroup', 'aria-label': 'Viditelnost' });
    const paintVis = () => put(visBox, VIS_OPTS.map(([k, t, d]) => el('button', { type: 'button', role: 'radio', class: 'visopt', 'aria-checked': String(vis === k),
      onclick: () => { vis = k; paintVis(); } }, el('b', { text: t }), el('span', { class: 'mu', text: d }))));
    paintVis();
    const sched = el('input', { type: 'checkbox' });
    const when = el('input', { type: 'datetime-local', min: toLocalInput(new Date(Date.now() + 5 * 60000)), max: toLocalInput(new Date(Date.now() + 360 * 864e5)) });
    if (v.publish_at && new Date(v.publish_at) > new Date()) { sched.checked = true; when.value = toLocalInput(new Date(v.publish_at)); }
    else when.value = toLocalInput(new Date(Date.now() + 864e5));
    const whenBox = el('label', { class: 'field', hidden: !sched.checked }, el('span', { text: 'Kdy se má video zveřejnit' }), when);
    sched.addEventListener('change', () => { whenBox.hidden = !sched.checked; });
    f.visibility = el('div', { class: 'field' }, el('span', { text: 'Kdo video uvidí' }), visBox,
      el('label', { class: 'check' }, sched, el('span', {}, el('b', { text: 'Naplánovat zveřejnění. ' }), el('span', { class: 'mu', text: 'Do té doby ho uvidíš jen ty.' }))), whenBox);
    f.isScheduled = () => sched.checked;

    // sesbírá hodnoty a zkontroluje je
    f.collect = () => {
      const title = f.title.value.trim();
      if (!title) throw userErr('Video potřebuje název.');
      let publish_at = null;
      if (sched.checked) {
        const d = new Date(when.value);
        if (!when.value || isNaN(d)) throw userErr('Vyber datum a čas zveřejnění.');
        if (d < new Date(Date.now() + 60000)) throw userErr('Čas zveřejnění musí být v budoucnosti.');
        publish_at = d.toISOString();
      }
      return { title, description: f.desc.value.trim(), kind: f.kind.value, category: f.cat.value, tags, visibility: vis, publish_at };
    };
    // nahraje náhledovku a titulky do úložiště, vrátí změny pro řádek videa
    f.saveAssets = async (id) => {
      const uid = state.me.id, ts = Date.now();
      const out = {}, old = [];
      if (thumbBlob && thumbPick !== 'cur') {
        const p = uid + '/' + id + '-t' + ts + '.jpg';
        const r = await sb.storage.from('thumbs').upload(p, thumbBlob, { contentType: 'image/jpeg', cacheControl: '31536000', upsert: false });
        if (r.error) throw r.error;
        out.thumb_path = p; if (v.thumb_path) old.push(v.thumb_path);
      }
      if (subsBlob) {
        const p = uid + '/' + id + '-s' + ts + '.vtt';
        const r = await sb.storage.from('thumbs').upload(p, subsBlob, { contentType: 'text/vtt', cacheControl: '3600', upsert: false });
        if (r.error) throw r.error;
        out.subs_path = p; if (v.subs_path) old.push(v.subs_path);
      } else if (subsRemove && v.subs_path) { out.subs_path = null; old.push(v.subs_path); }
      return { out, old };
    };
    return f;
  }

  // průvodce: kroky nahoře (jako YouTube Studio)
  function stepper(names, onGo) {
    const nav = el('ol', { class: 'steps' });
    let cur = 0;
    const paint = () => put(nav, names.map((n, i) => el('li', {}, el('button', { type: 'button', 'aria-current': i === cur ? 'step' : null, class: i < cur ? 'done' : '',
      onclick: () => onGo(i) }, el('i', { text: i < cur ? '✓' : String(i + 1) }), el('span', { text: n })))));
    paint();
    return { nav, set(i) { cur = i; paint(); } };
  }

  function openUpload() {
    let file = null, meta = null, prevUrl = '', ai = null;
    let job = null;          // běžící nahrávání (Promise s id videa)
    let videoId = null;      // id po dokončení nahrávání (video je zatím koncept)
    let finished = false;
    const err = el('div', { class: 'err', role: 'alert' });
    const finput = el('input', { type: 'file', accept: 'video/mp4,video/webm,video/quicktime' });
    const fname = el('div', { class: 'mu', text: 'MP4 (nejlepší), WebM nebo MOV, nejvýš 2 GB.' });
    const prev = el('video', { class: 'prev', muted: true, playsinline: true, controls: true, hidden: true });
    const lowq = el('input', { type: 'checkbox' });
    const lowqBox = el('label', { class: 'check', hidden: true }, lowq, el('span', {}, el('b', { text: 'Vytvořit i úspornou kvalitu 480p. ' }), el('span', { class: 'mu', text: 'Pro diváky s pomalým internetem.' })));
    const isShort = el('input', { type: 'checkbox' });
    const shortNote = el('span', { class: 'mu', text: 'Svislé video do 3 minut.' });
    const shortBox = el('label', { class: 'check' }, isShort, el('span', {}, el('b', { text: 'Je to Short. ' }), shortNote));

    // kvalita: HD 720p / Full HD / AI 60 FPS (1× za týden, AdrrexStudio neomezeně – hlídá server)
    const qPick = el('select', {});
    const qNote = el('div', { class: 'mu' });
    const qBox = el('label', { class: 'field', hidden: true }, el('span', { text: 'Kvalita videa' }), qPick, qNote);
    const paintQ = () => {
      const q = qPick.value;
      qNote.textContent = q === 'ai60' ? 'Video bude hned vidět v HD 720p. AI pak dopočítá snímky a přidá plynulou Premium kvalitu na 60 fps (může to trvat i hodiny).'
        : q === '1080' ? 'Video bude hned vidět v HD 720p, Full HD se přidá o chvíli později.'
        : ai && ai.left < 1 && ai.next ? 'AI 60 FPS půjde znovu ' + new Date(ai.next).toLocaleDateString('cs-CZ') + '.' : '';
    };
    const qOpts = () => {
      const big = !!meta && Math.min(meta.w, meta.h) >= 1000;
      const aiOk = !!ai && ai.left > 0;
      const list = [['720', 'HD 720p (rychlé, menší soubor)']];
      if (big) list.push(['1080', 'Full HD 1080p']);
      list.push(['ai60', '✨ AI 60 FPS' + (big ? ' · 1080p60 Premium' : ' · 720p60') + (!ai ? ' (zjišťuji…)' : ai.unlimited ? ' (neomezeně)' : aiOk ? ' (1× tento týden)' : ' (tento týden už použito)')]);
      const keep = qPick.value;
      put(qPick, list.map(([q, t]) => el('option', { value: q, text: t, disabled: q === 'ai60' && !aiOk })));
      qPick.value = list.some(([q]) => q === keep) && !(keep === 'ai60' && !aiOk) ? keep : '720';
      paintQ();
    };
    qPick.addEventListener('change', paintQ);

    const fields = videoFields({}, { autoThumb: true });
    const progText = el('span', { text: 'Vyber video' });
    const progBar = el('i');
    const prog = el('div', { class: 'upbar', role: 'status' }, el('div', { class: 'bar' }, progBar), progText);
    const setProg = (t, p) => { progText.textContent = t; if (p != null) progBar.style.width = Math.round(p * 100) + '%'; };

    const steps = [
      el('div', { class: 'step' }, el('label', { class: 'drop' }, finput, icon('upload', 30), el('b', { text: 'Klepni a vyber video' }), fname), prev, qBox, lowqBox),
      el('div', { class: 'step', hidden: true }, el('label', { class: 'field' }, el('span', {}, 'Název (povinný) ', fields.titleCount), fields.title),
        el('label', { class: 'field' }, el('span', { text: 'Popis' }), fields.desc), fields.thumb,
        el('div', { class: 'grid2' }, el('label', { class: 'field' }, el('span', { text: 'Typ' }), fields.kind), el('label', { class: 'field' }, el('span', { text: 'Kategorie' }), fields.cat)),
        shortBox, fields.tags),
      el('div', { class: 'step', hidden: true }, fields.subs, fields.chapters),
      el('div', { class: 'step', hidden: true }, fields.visibility,
        el('div', { class: 'mu', text: 'Zveřejněním potvrzuješ, že video je tvoje nebo ho smíš zveřejnit a neporušuje zákon.' })),
    ];
    let at = 0;
    const back = el('button', { class: 'btn ghost', type: 'button', text: 'Zpět', hidden: true, onclick: () => go(at - 1) });
    const next = el('button', { class: 'btn pri', type: 'button', text: 'Nahrát', onclick: () => (at === 0 ? start() : at < 3 ? go(at + 1) : publish(false)) });
    const draftBtn = el('button', { class: 'btn', type: 'button', text: 'Uložit jako koncept', hidden: true, onclick: () => publish(true) });
    const upcBtn = el('button', { class: 'btn ghost sm', type: 'button', onclick: () => { if (!sheet.dataset.busy && !job) openUpcoming(); } }, '🎬 ', 'Přidat připravovaný film (zatím bez videa)');
    const stp = stepper(['Soubor', 'Detaily', 'Prvky videa', 'Viditelnost'], (i) => { if (i === 0 && job) return; if (i > 0 && !job) return; go(i); });
    function go(i) {
      at = Math.max(job ? 1 : 0, Math.min(3, i));
      steps.forEach((s, k) => { s.hidden = k !== at; });
      stp.set(at);
      back.hidden = at <= 1;
      upcBtn.hidden = at !== 0;
      draftBtn.hidden = at === 0;
      next.textContent = at === 0 ? 'Nahrát' : at < 3 ? 'Další' : 'Zveřejnit';
      err.textContent = '';
      const first = steps[at].querySelector('input:not([type=file]),textarea,select,button'); if (first) first.focus({ preventScroll: true });
    }
    const schedPaint = () => { if (at === 3) next.textContent = fields.isScheduled() ? 'Naplánovat' : 'Zveřejnit'; };
    steps[3].addEventListener('change', schedPaint);

    finput.addEventListener('change', async () => {
      err.textContent = '';
      file = finput.files[0] || null;
      meta = null;
      if (prevUrl) URL.revokeObjectURL(prevUrl);
      if (!file) return;
      if (!['video/mp4', 'video/webm', 'video/quicktime'].includes(file.type)) { err.textContent = 'Tenhle formát nejde. Použij MP4, WebM nebo MOV.'; file = null; return; }
      if (file.size > MAX_INPUT) { err.textContent = 'Video má ' + (file.size / 1073741824).toFixed(1) + ' GB, vybrat jde nejvýš 2 GB.'; file = null; return; }
      fname.textContent = file.name + ' · ' + (file.size / 1048576).toFixed(1) + ' MB';
      if (!fields.title.value) fields.title.value = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 120);
      fields.title.dispatchEvent(new Event('input'));
      prevUrl = URL.createObjectURL(file);
      prev.src = prevUrl; prev.hidden = false;
      meta = await grabThumb(file);
      const short = Math.min(meta.w, meta.h);
      lowqBox.hidden = !(recType() && short > 480);
      lowq.checked = !lowqBox.hidden;
      const canShort = meta.duration > 0 && meta.duration <= SHORT_MAX;
      isShort.checked = canShort && meta.h > meta.w;
      isShort.disabled = !canShort;
      shortNote.textContent = canShort ? 'Ukáže se v sekci Shorts. Nejlépe vypadá svislé video.' : 'Short může mít nejvýš 3 minuty (tohle má ' + dur(meta.duration) + ').';
      qBox.hidden = short <= 720;
      qPick.value = '720';
      qOpts();
      if (!ai) b2('ai60_status', {}).then((r) => { ai = r; qOpts(); }).catch(() => { ai = { left: 0, unlimited: false, next: null }; qOpts(); });
      if (short > 720) toast('Video je větší než HD ✨ Chceš použít AI 60 FPS? Vyber ho v „Kvalita videa“.');
      grabFrames(file, 3).then((b) => fields.addFrames(b));
      setProg('Připraveno k nahrání', 0);
    });
    fields.kind.addEventListener('change', () => { shortBox.hidden = fields.kind.value !== 'video'; });

    // nahrávání běží na pozadí, mezitím se vyplňují detaily (jako YouTube)
    function start() {
      if (!file) { err.textContent = 'Vyber video.'; return; }
      const q = qBox.hidden ? '720' : (qPick.value || '720');
      if (q !== '720' && file.size > MAX_BYTES) { err.textContent = 'Pro ' + (q === 'ai60' ? 'AI 60 FPS' : 'Full HD') + ' může mít video nejvýš 500 MB. Vyber HD 720p, to se zmenší.'; return; }
      const shrink = q === '720' && !!recType() && Math.min(meta.w, meta.h) > 720;
      if (!shrink && file.size > MAX_BYTES) { err.textContent = 'Video má ' + (file.size / 1048576).toFixed(0) + ' MB a tady ho nejde zmenšit. Limit je 500 MB.'; return; }
      sheet.dataset.busy = '1';
      finput.disabled = true;
      job = (async () => {
        const uid = state.me.id;
        let tpath = null;
        try {
          const wantLow = lowq.checked && !lowqBox.hidden;
          const targets = [];
          if (shrink) targets.push({ side: 720, bps: 2500000 });
          if (wantLow) targets.push({ side: 480, bps: 1000000 });
          let main = file, low = null;
          if (targets.length) {
            setProg('Zpracovávám video… 0 %', 0);
            try {
              const out = await makeVersions(file, targets, (p) => setProg('Zpracovávám video… ' + Math.round(p * 100) + ' % · nech kartu otevřenou', p * 0.5));
              if (shrink) main = out[0];
              if (wantLow) { low = out[out.length - 1]; if (low.size >= main.size) low = null; }
            } catch (_) {
              if (file.size > MAX_BYTES) throw userErr('Video se nepodařilo zmenšit a je větší než 500 MB.');
              toast('Video se nepodařilo zmenšit, nahraju originál.', true);
            }
          }
          if (main.size > MAX_BYTES) throw userErr('Video je i po zmenšení moc velké (limit 500 MB).');
          setProg('Připravuji nahrání…', null);
          const r = await b2('upload', { mime: main.type, size: main.size, lowMime: low ? low.type : null, lowSize: low ? low.size : 0 });
          const total = main.size + (low ? low.size : 0);
          const base = targets.length ? 0.5 : 0;
          const pct = (done) => setProg('Nahrávám… ' + Math.round((done / total) * 100) + ' % · nezavírej stránku', base + (done / total) * (1 - base));
          await putFile(r.put, main, (p) => pct(p * main.size));
          if (low && r.putLow) {
            try { await putFile(r.putLow, low, (p) => pct(main.size + p * low.size)); }
            catch (_) { low = null; toast('Kvalitu 480p se nepodařilo nahrát, video bude jen v jedné kvalitě.', true); }
          }
          if (meta.blob) {
            tpath = uid + '/' + r.id + '.jpg';
            const tu = await sb.storage.from('thumbs').upload(tpath, meta.blob, { contentType: 'image/jpeg', cacheControl: '31536000', upsert: false });
            if (tu.error) tpath = null;
          }
          setProg('Dokončuji…', 1);
          const kind = fields.kind.value;
          await b2('finalize', {
            id: r.id, mime: main.type, lowKey: low ? r.lowKey : null, thumb_path: tpath,
            title: fields.title.value.trim() || file.name.slice(0, 120), description: fields.desc.value.trim(), category: fields.cat.value,
            duration_s: Math.round(meta.duration || 0), is_short: kind === 'video' && isShort.checked && !isShort.disabled, kind,
            ai60: q === 'ai60', want_hq: q === '1080', draft: true,
          });
          videoId = r.id;
          setProg('✅ Nahráno · uloženo jako koncept. ' + (q !== '720' ? 'Premium kvalita se přidá později.' : 'Server teď vypálí vodoznak.'), 1);
          if (q === 'ai60' && ai && !ai.unlimited) ai = { left: 0, unlimited: false, next: new Date(Date.now() + 7 * 864e5).toISOString() };
          return r.id;
        } catch (ex) {
          if (tpath) await sb.storage.from('thumbs').remove([tpath]).catch(() => {});
          setProg('❌ Nahrání selhalo', 0);
          throw ex;
        } finally { delete sheet.dataset.busy; }
      })();
      job.catch((ex) => { if (!finished) err.textContent = ex.user ? ex.message : errText(ex); job = null; finput.disabled = false; go(0); });
      go(1);
    }

    async function publish(asDraft) {
      err.textContent = '';
      let vals;
      try { vals = fields.collect(); } catch (e) { err.textContent = e.message; if (!fields.title.value.trim()) go(1); return; }
      next.disabled = draftBtn.disabled = true;
      try {
        if (!videoId) { setProg(progText.textContent + ' · počkej na dokončení nahrávání', null); await job; }
        const { out, old } = await fields.saveAssets(videoId);
        const kind = vals.kind;
        const upd = await sb.from('videos').update({ ...vals, ...out, is_short: kind === 'video' && isShort.checked && !isShort.disabled, draft: asDraft }).eq('id', videoId);
        if (upd.error) throw upd.error;
        if (old.length) sb.storage.from('thumbs').remove(old).catch(() => {});
        finished = true;
        closeSheet();
        toast(asDraft ? '📝 Uloženo jako koncept. Dokončíš ho ve Studiu.'
          : vals.publish_at ? '⏰ Naplánováno! Zveřejní se ' + new Date(vals.publish_at).toLocaleString('cs-CZ', { dateStyle: 'short', timeStyle: 'short' }) + '.'
          : '🚀 Hotovo! Jakmile server vypálí vodoznak, video uvidí ' + (vals.visibility === 'public' ? 'všichni.' : vals.visibility === 'unlisted' ? 'lidé s odkazem.' : 'jen ty.'));
        if (state.route === 'studio') show(false); else location.hash = '#/studio';
      } catch (ex) {
        err.textContent = ex.user ? ex.message : errText(ex);
      } finally { next.disabled = draftBtn.disabled = false; }
    }

    // zavření během nahrávání brání sheet.dataset.busy; po nahrání zůstane video jako koncept
    sheet.addEventListener('close', function onClose() {
      sheet.removeEventListener('close', onClose);
      if (videoId && !finished) toast('📝 Video zůstalo jako koncept. Dokončíš ho ve Studiu.');
    });
    openSheet(
      el('h2', { id: 'sheet-title', class: 'disp', text: 'Nahrát video' }),
      stp.nav, prog,
      upcBtn,
      el('div', { class: 'sheet wiz', style: 'padding:0' }, ...steps, err,
        el('div', { class: 'wizbar' }, back, el('span', { class: 'vp-grow' }), draftBtn, next)),
      el('button', { class: 'btn ghost sm', type: 'button', text: 'Zavřít', onclick: () => { if (!sheet.dataset.busy) closeSheet(); else toast('Počkej, až se video nahraje – pak ho můžeš zavřít jako koncept.'); } })
    );
    go(0);
  }

  function editVideo(v) {
    const err = el('div', { class: 'err', role: 'alert' });
    const fields = videoFields(v, { duration: v.duration_s });
    const tabs = [
      ['Detaily', el('div', { class: 'step' }, el('label', { class: 'field' }, el('span', {}, 'Název (povinný) ', fields.titleCount), fields.title),
        el('label', { class: 'field' }, el('span', { text: 'Popis' }), fields.desc), fields.thumb,
        el('div', { class: 'grid2' }, el('label', { class: 'field' }, el('span', { text: 'Typ' }), fields.kind), el('label', { class: 'field' }, el('span', { text: 'Kategorie' }), fields.cat)), fields.tags)],
      ['Prvky videa', el('div', { class: 'step', hidden: true }, fields.subs, fields.chapters)],
      ['Viditelnost', el('div', { class: 'step', hidden: true }, fields.visibility)],
    ];
    const stp = stepper(tabs.map((t) => t[0]), (i) => { tabs.forEach(([, n], k) => { n.hidden = k !== i; }); stp.set(i); });
    const save = async (asDraft) => {
      err.textContent = '';
      let vals;
      try { vals = fields.collect(); } catch (e) { err.textContent = e.message; return; }
      btns.forEach((b) => { b.disabled = true; });
      try {
        const { out, old } = await fields.saveAssets(v.id);
        const { error } = await sb.from('videos').update({ ...vals, ...out, draft: asDraft }).eq('id', v.id);
        if (error) throw error;
        if (old.length) sb.storage.from('thumbs').remove(old).catch(() => {});
        closeSheet();
        toast(asDraft ? 'Koncept uložen.' : v.draft ? '🚀 Video zveřejněno!' : 'Video upraveno.');
        show(false);
      } catch (ex) { err.textContent = ex.user ? ex.message : errText(ex); }
      finally { btns.forEach((b) => { b.disabled = false; }); }
    };
    const btns = v.draft
      ? [el('button', { class: 'btn', type: 'button', text: 'Uložit koncept', onclick: () => save(true) }), el('button', { class: 'btn pri', type: 'button', text: 'Zveřejnit', onclick: () => save(false) })]
      : [el('button', { class: 'btn pri', type: 'button', text: 'Uložit', onclick: () => save(false) })];
    openSheet(
      el('h2', { id: 'sheet-title', class: 'disp', text: v.draft ? 'Dokončit koncept' : 'Upravit video' }),
      stp.nav,
      el('div', { class: 'sheet wiz', style: 'padding:0' }, ...tabs.map((t) => t[1]), err, el('div', { class: 'wizbar' }, el('span', { class: 'vp-grow' }), ...btns)),
      el('button', { class: 'btn ghost sm', type: 'button', text: 'Zavřít', onclick: closeSheet })
    );
  }

  /* ---------- Videa ---------- */
  // jen veřejná a už zveřejněná videa (autor vidí přes RLS i své koncepty – ty do výpisů nepatří)
  const pub = (q) => q.eq('draft', false).eq('visibility', 'public').or('publish_at.is.null,publish_at.lte.' + new Date().toISOString());
  const VIDEO_COLS = 'id,processed,visibility,publish_at,draft,tags,subs_path,hq_pending,title,description,category,kind,is_short,storage,storage_path,lowq_path,thumb_path,mime,duration_s,size_bytes,views,removed,removed_reason,created_at,owner,profiles!videos_owner_fkey(' + PERSON_COLS + ')';
  async function renderVideos(root) {
    const seq = ++renderSeq;
    const chips = el('div', { class: 'chips', role: 'group', 'aria-label': 'Kategorie' },
      CATS.map(([id, label]) => el('button', {
        class: 'chip', type: 'button', 'aria-pressed': String(state.cat === id), text: label,
        onclick: () => { state.cat = id; renderVideos(root); }
      })));
    const skel = () => el('div', { class: 'skel-row', 'aria-hidden': 'true' }, el('i', { class: 'skel-h' }), el('div', { class: 'skel-t' }, Array.from({ length: 6 }, () => el('i', { class: 'skel-c' }))));
    const box = el('div', { 'aria-busy': 'true' }, el('div', { class: 'skel-hero', 'aria-hidden': 'true' }), skel(), skel());
    put(root, ...head('videa', 'Videa', 'Filmy, trailery a videa od lidí z VidRiftu.'), chips, box);
    let q = pub(sb.from('videos').select(VIDEO_COLS).eq('removed', false).eq('is_short', false)).order('created_at', { ascending: false }).limit(60);
    if (state.cat !== 'vse') q = q.eq('category', state.cat);
    const shelf = el('div');
    box.before(shelf);
    const term = clean(state.q);
    if (term) q = q.ilike('title', '%' + term + '%');
    const sq = state.cat === 'vse' && !term
      ? pub(sb.from('videos').select(VIDEO_COLS).eq('removed', false).eq('is_short', true)).order('created_at', { ascending: false }).limit(12)
      : Promise.resolve({ data: [] });
    const uq = state.cat === 'vse' && !term
      ? sb.from('upcoming').select('id,title,description,poster_path,release_date,trailer_id,owner,profiles!upcoming_owner_fkey(' + PERSON_COLS + ')').order('release_date', { ascending: true, nullsFirst: false }).limit(20)
      : Promise.resolve({ data: [] });
    const [{ data, error }, sr, ur] = await Promise.all([q, sq, uq]);
    if (seq !== renderSeq) return;
    if (sr.data && sr.data.length) put(shelf, shortsShelf(sr.data));
    if (error) { put(box, emptyBox('Chyba', errText(error))); return; }
    if (data.length && !term && state.cat === 'vse') {
      // Netflix: velký banner s nejnovějším videem + vodorovné řady podle kategorií
      const films = data.filter((v) => v.kind === 'film');
      const trailers = data.filter((v) => v.kind === 'trailer' || v.kind === 'teaser');
      const top = data.slice().sort((a, b) => b.views - a.views).slice(0, 10);
      const rec = state.me ? recommend(data) : data;
      const rows = [];
      // Originály AdrrexStudia – vždy na první stránce, hned pod bannerem
      const orig = data.filter((v) => v.profiles && v.profiles.username === FEATURED);
      // Připravované filmy hned pod bannerem (tvoje první), pak Originals
      const ups = (ur.data || []).slice().sort((a, b) => (b.profiles && b.profiles.username === FEATURED) - (a.profiles && a.profiles.username === FEATURED));
      if (ups.length) shelf.before(upcomingRow(ups));
      if (orig.length) shelf.before(originalsRow(orig, orig[0].profiles));
      if (state.me && pref('algo', '1') === '1') rows.push(videoRow('Doporučeno pro tebe', rec.slice(0, 20)));
      const ml = myList.all().map((id) => data.find((v) => v.id === id)).filter(Boolean);
      if (state.me && ml.length) rows.push(videoRow('Můj seznam', ml));
      const cont = continueRow(data);
      if (cont) rows.push(cont);
      if (films.length) rows.push(videoRow('Filmy', films));
      if (trailers.length) rows.push(videoRow('Trailery a teasery', trailers));
      if (top.length >= 3) rows.push(topRow(top));
      rows.push(videoRow('Nejnovější', data.slice(0, 20)));
      for (const [id, name] of CATS) {
        if (id === 'vse') continue;
        const list = data.filter((v) => v.category === id);
        if (list.length) rows.push(videoRow(name, list));
      }
      const myUp = ups.find((u) => u.profiles && u.profiles.username === FEATURED);
      // banner, který se sám střídá (tvůj připravovaný film vždy první)
      const slides = [];
      if (myUp) slides.push(heroUpcoming(myUp));
      ups.filter((u) => u !== myUp && u.poster_path).slice(0, 2).forEach((u) => slides.push(heroUpcoming(u)));
      const seen = new Set();
      [...orig.filter((v) => v.kind !== 'video'), ...rec.filter((v) => v.kind !== 'video'), ...orig, ...rec].forEach((v) => { if (slides.length < 5 && !seen.has(v.id) && v.thumb_path) { seen.add(v.id); slides.push(hero(v)); } });
      if (!slides.length) slides.push(hero(rec[0]));
      root.prepend(heroCarousel(slides));
      box.removeAttribute('aria-busy');
      put(box, rows);
      return;
    }
    put(box, data.length
      ? el('div', { class: 'grid' }, data.map((v, i) => videoCard(v, i)))
      : term || state.cat !== 'vse'
        ? emptyBox('Nic nenalezeno', 'Zkus jiný filtr nebo hledání.')
        : emptyBox('Zatím tu nic není', 'Buď první, kdo na VidRift nahraje video!', el('button', { class: 'btn pri', type: 'button', text: 'Nahrát video', onclick: () => $('#upload').click() })));
  }
  function hero(v) {
    const ch = v.profiles || { username: '?', display_name: '?' };
    return el('section', { class: 'hero', vars: colors(v.id), 'aria-label': 'Doporučené video' },
      v.thumb_path ? el('img', { class: 'hero-bg', src: pubUrl('thumbs', v.thumb_path), alt: '', decoding: 'async', draggable: 'false' }) : null,
      el('div', { class: 'hero-in' },
        el('div', { class: 'hero-tag disp', text: KIND_LABEL[v.kind] || 'NOVĚ NA VIDRIFTU' }),
        el('h2', { class: 'hero-t disp', text: v.title }),
        el('div', { class: 'hero-who mu' }, nameLine(ch), el('span', { text: ' · ' + count(v.views) + ' zhlédnutí · ' + ago(v.created_at) })),
        v.description ? el('p', { class: 'hero-d', text: v.description }) : null,
        el('div', { class: 'row' },
          el('button', { class: 'btn pri', type: 'button', onclick: () => openPlayer(v) }, icon('play', 20), 'Přehrát'),
          el('a', { class: 'btn ghost', href: '#/kanal/' + ch.username }, icon('kanaly', 20), 'Kanál'),
          (() => { const b = listBtn(v.id); b.classList.add('btn', 'ghost', 'hero-ml'); return b; })()),
        heroMeta([({ film: 'Film', trailer: 'Trailer', teaser: 'Teaser' })[v.kind] || 'Video', v.duration_s ? dur(v.duration_s) : null, CAT_NAME[v.category] || null, count(v.views) + ' zhlédnutí']),
        heroMobile(listBtn(v.id), el('button', { class: 'hm-play', type: 'button', onclick: () => openPlayer(v) }, icon('play', 22), 'Přehrát'),
          el('a', { class: 'hm-ic', href: '#/kanal/' + ch.username, 'aria-label': 'Kanál ' + ch.display_name }, icon('info', 24)))));
  }
  // Oneplay: pod plakátem údaje a řada ＋ Seznam | ▶ Přehrát | ⓘ (na PC a TV zůstává původní řada)
  const heroMeta = (parts) => el('div', { class: 'hero-meta', 'aria-hidden': 'true' }, parts.filter(Boolean).map((t) => el('span', { text: t })));
  const heroMobile = (...kids) => el('div', { class: 'hero-mrow' }, kids);
  function listBtn(id) {
    const b = el('button', { class: 'hm-ic', type: 'button' });
    const paint = () => { const on = myList.has(id); put(b, icon(on ? 'check' : 'plus', 24), el('small', { text: on ? 'V seznamu' : 'Seznam' })); b.setAttribute('aria-label', on ? 'Odebrat z Mého seznamu' : 'Přidat do Mého seznamu'); };
    b.onclick = () => { const on = myList.toggle(id); paint(); toast(on ? 'Přidáno do Mého seznamu.' : 'Odebráno z Mého seznamu.'); };
    paint();
    return b;
  }
  const FEATURED = 'adrrexstudio';
  function originalsRow(list, ch) {
    const track = el('div', { class: 'nrow-t' }, list.slice(0, 20).map((v, i) => videoCard(v, i)));
    return el('section', { class: 'nrow orig', 'aria-label': ch.display_name + ' Originals' },
      el('div', { class: 'orig-h' },
        el('a', { class: 'orig-ch', href: '#/kanal/' + ch.username }, avatar(ch), el('h2', { class: 'nrow-h disp' }, el('span', { class: 'orig-tag', text: 'ORIGINALS' }), ' ', nameLine(ch))),
        el('a', { class: 'btn sm', href: '#/kanal/' + ch.username, text: 'Celý kanál' })),
      el('div', { class: 'nrow-w' }, track));
  }
  function continueRow(data) {
    const h = hist.all().filter((x) => x.d > 0 && x.t > 10 && x.t < x.d - 10);
    const byId = new Map(data.map((v) => [v.id, v]));
    const list = h.map((x) => byId.get(x.id)).filter(Boolean).slice(0, 15);
    return list.length && state.me ? videoRow('Pokračovat ve sledování', list) : null;
  }
  function topRow(list) {
    const track = el('div', { class: 'nrow-t top10' }, list.map((v, i) => el('div', { class: 'top-it' },
      el('span', { class: 'top-n disp', 'aria-hidden': 'true', text: String(i + 1) }), videoCard(v, i))));
    return el('section', { class: 'nrow', 'aria-label': 'Top 10 na VidRiftu' }, el('h2', { class: 'nrow-h disp', text: 'Top 10 na VidRiftu' }), el('div', { class: 'nrow-w' }, track));
  }
  let heroTimer = 0;
  function heroCarousel(slides) {
    clearInterval(heroTimer);
    if (slides.length === 1) return slides[0];
    let i = 0;
    const dots = el('div', { class: 'hc-dots', role: 'tablist', 'aria-label': 'Doporučené' }, slides.map((_, k) => el('button', { class: 'hc-dot', type: 'button', role: 'tab', 'aria-label': 'Snímek ' + (k + 1), 'aria-selected': String(k === 0), onclick: () => go(k, true) })));
    slides.forEach((sl, k) => { sl.classList.add('hc-slide'); sl.toggleAttribute('inert', k !== 0); if (k === 0) sl.classList.add('on'); });
    const wrap = el('section', { class: 'hero-car', 'aria-roledescription': 'karusel' }, slides, dots,
      el('button', { class: 'hc-arr l', type: 'button', 'aria-label': 'Předchozí', text: '‹', onclick: () => go(i - 1, true) }),
      el('button', { class: 'hc-arr r', type: 'button', 'aria-label': 'Další', text: '›', onclick: () => go(i + 1, true) }));
    const go = (k, user) => {
      i = (k + slides.length) % slides.length;
      slides.forEach((sl, n) => { sl.classList.toggle('on', n === i); sl.toggleAttribute('inert', n !== i); });
      dots.querySelectorAll('.hc-dot').forEach((d, n) => d.setAttribute('aria-selected', String(n === i)));
      if (user) restart();
    };
    const restart = () => { clearInterval(heroTimer); if (!reduceMotion.matches && pref('calm', '') !== '1') heroTimer = setInterval(() => { if (!document.hidden && wrap.isConnected && !wrap.matches(':hover,:focus-within')) go(i + 1); else if (!wrap.isConnected) clearInterval(heroTimer); }, 8000); };
    restart();
    return wrap;
  }
  const daysTo = (d) => d ? Math.ceil((new Date(d + 'T00:00:00') - Date.now()) / 86400000) : null;
  function heroUpcoming(u) {
    const ch = u.profiles || { username: '?', display_name: '?' };
    const n = daysTo(u.release_date);
    return el('section', { class: 'hero hero-up', vars: colors(u.id), 'aria-label': 'Připravovaný film' },
      u.poster_path ? el('img', { class: 'hero-bg', src: pubUrl('thumbs', u.poster_path), alt: '', decoding: 'async', draggable: 'false' }) : null,
      el('div', { class: 'hero-in' },
        el('div', { class: 'hero-tag disp', text: 'PŘIPRAVUJEME' }),
        el('h2', { class: 'hero-t disp', text: u.title }),
        el('div', { class: 'hero-who mu' }, nameLine(ch)),
        u.release_date ? el('div', { class: 'hero-count disp' },
          n > 0 ? [el('b', { text: String(n) }), el('span', { text: ' ' + plural(n, 'den', 'dny', 'dní') + ' do premiéry · ' + fmtDate(u.release_date) })]
            : el('span', { text: 'Premiéra ' + fmtDate(u.release_date) })) : el('div', { class: 'hero-count disp', text: 'Již brzy' }),
        u.description ? el('p', { class: 'hero-d', text: u.description }) : null,
        el('div', { class: 'row' },
          u.trailer_id ? el('button', { class: 'btn pri', type: 'button', onclick: () => openPlayerById(u.trailer_id) }, icon('play', 20), 'Přehrát trailer') : null,
          el('button', { class: 'btn ghost', type: 'button', onclick: () => openUpcomingInfo(u) }, icon('info', 20), 'Více informací')),
        heroMeta(['Film', ch.display_name]),
        heroMobile(
          el('span', { class: 'hm-ic', 'aria-hidden': 'true' }),
          u.trailer_id ? el('button', { class: 'hm-play', type: 'button', onclick: () => openPlayerById(u.trailer_id) }, icon('play', 22), 'Trailer')
            : el('button', { class: 'hm-play', type: 'button', onclick: () => openUpcomingInfo(u) }, icon('info', 22), 'Více info'),
          u.trailer_id ? el('button', { class: 'hm-ic', type: 'button', 'aria-label': 'Více informací', onclick: () => openUpcomingInfo(u) }, icon('info', 24)) : el('span', { class: 'hm-ic', 'aria-hidden': 'true' }))));
  }
  function upcomingRow(list) {
    const days = (d) => d ? Math.ceil((new Date(d + 'T00:00:00') - Date.now()) / 86400000) : null;
    const card = (u, i) => {
      const n = days(u.release_date);
      return el('article', { class: 'card upc', vars: { '--i': Math.min(i, 12), ...colors(u.id) } },
        el('button', { class: 'vcard', type: 'button', 'aria-label': 'Připravovaný film: ' + u.title, onclick: () => openUpcomingInfo(u) },
          el('div', { class: 'poster' },
            u.poster_path ? el('img', { src: pubUrl('thumbs', u.poster_path), alt: '', loading: 'lazy', decoding: 'async' }) : el('div', { class: 'orb' }),
            el('span', { class: 'kbadge k-soon', text: 'PŘIPRAVUJEME' }),
            el('div', { class: 'upc-b' },
              el('b', { class: 'upc-t', text: u.title }),
              el('span', { class: 'upc-d', text: u.release_date ? (n > 0 ? 'Premiéra ' + fmtDate(u.release_date) + ' · za ' + n + ' ' + plural(n, 'den', 'dny', 'dní') : 'Premiéra ' + fmtDate(u.release_date)) : 'Již brzy' })))));
    };
    return el('section', { class: 'nrow', 'aria-label': 'Připravujeme' }, el('h2', { class: 'nrow-h disp', text: 'Připravujeme' }), el('div', { class: 'nrow-w' }, el('div', { class: 'nrow-t posters' }, list.map(card))));
  }
  async function openUpcomingInfo(u) {
    const own = state.me && state.me.id === u.owner;
    openSheet(
      u.poster_path ? el('img', { class: 'prev', src: pubUrl('thumbs', u.poster_path), alt: '' }) : null,
      el('span', { class: 'kbadge k-soon', text: 'PŘIPRAVUJEME' }),
      el('h2', { id: 'sheet-title', class: 'disp', text: u.title }),
      el('div', { class: 'mu', text: u.release_date ? 'Premiéra ' + fmtDate(u.release_date) : 'Již brzy' }),
      u.description ? el('p', { class: 'desc', text: u.description }) : null,
      el('div', { class: 'row' },
        u.trailer_id ? el('button', { class: 'btn pri', type: 'button', onclick: () => { closeSheet(); openPlayerById(u.trailer_id); } }, icon('play', 20), 'Přehrát trailer') : null,
        own ? el('button', { class: 'btn', type: 'button', onclick: () => openUpcoming(u) }, icon('edit', 18), 'Upravit') : null,
        own ? el('button', { class: 'btn danger', type: 'button', text: 'Smazat', onclick: async () => {
          const { error } = await sb.from('upcoming').delete().eq('id', u.id);
          if (error) { toast(errText(error), true); return; }
          if (u.poster_path) sb.storage.from('thumbs').remove([u.poster_path]).catch(() => {});
          closeSheet(); toast('Smazáno.'); show(false);
        } }) : null,
        el('button', { class: 'btn ghost', type: 'button', text: 'Zavřít', onclick: closeSheet })));
  }
  async function openUpcoming(u) {
    if (!state.me) { needLogin(); return; }
    if (u && u.owner !== state.me.id) return;
    const err = el('div', { class: 'err', role: 'alert' });
    const title = el('input', { type: 'text', required: true, maxlength: '120', value: u ? u.title : '' });
    const desc = el('textarea', { maxlength: '2000' });
    desc.value = u ? u.description || '' : '';
    const date = el('input', { type: 'date', value: u && u.release_date ? u.release_date : null });
    const pfile = el('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp' });
    const pname = el('div', { class: 'mu', text: u && u.poster_path ? 'Plakát je nahraný. Vyber nový, jestli ho chceš změnit.' : 'Plakát: JPG, PNG nebo WebP, nejvýš 2 MB. Nejlépe na výšku (2 : 3).' });
    pfile.addEventListener('change', () => { const f = pfile.files[0]; pname.textContent = f ? f.name + ' · ' + (f.size / 1048576).toFixed(1) + ' MB' : ''; });
    const trailer = el('select', {}, el('option', { value: '', text: '— bez traileru —' }));
    sb.from('videos').select('id,title,kind').eq('owner', state.me.id).in('kind', ['trailer', 'teaser']).order('created_at', { ascending: false }).then(({ data }) => {
      (data || []).forEach((v) => trailer.append(el('option', { value: v.id, text: (v.kind === 'teaser' ? 'Teaser: ' : 'Trailer: ') + v.title, selected: !!(u && u.trailer_id === v.id) })));
    });
    const submit = el('button', { class: 'btn pri', type: 'submit', text: u ? 'Uložit změny' : 'Přidat do Připravujeme' });
    openSheet(
      el('h2', { id: 'sheet-title', class: 'disp', text: u ? 'Upravit připravovaný film' : 'Připravovaný film' }),
      el('form', { class: 'sheet', style: 'padding:0', onsubmit: async (e) => {
        e.preventDefault(); err.textContent = '';
        const f = pfile.files[0];
        if (f && (f.size > 2 * 1048576 || !['image/jpeg', 'image/png', 'image/webp'].includes(f.type))) { err.textContent = 'Plakát musí být JPG, PNG nebo WebP do 2 MB.'; return; }
        submit.disabled = true;
        let path = null;
        try {
          if (f) {
            path = state.me.id + '/up-' + (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36)) + '.' + ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' })[f.type];
            const up = await sb.storage.from('thumbs').upload(path, f, { contentType: f.type, cacheControl: '31536000', upsert: false });
            if (up.error) throw up.error;
          }
          const row = { title: title.value.trim(), description: desc.value.trim(), release_date: date.value || null, trailer_id: trailer.value || null };
          if (path) row.poster_path = path;
          const { error } = u
            ? await sb.from('upcoming').update(row).eq('id', u.id)
            : await sb.from('upcoming').insert({ ...row, owner: state.me.id });
          if (error) throw error;
          if (u && path && u.poster_path) sb.storage.from('thumbs').remove([u.poster_path]).catch(() => {});
          closeSheet(); toast(u ? 'Uloženo. ✨' : 'Film je v sekci Připravujeme! 🎬'); location.hash = '#/videa'; show(false);
        } catch (ex) {
          if (path) sb.storage.from('thumbs').remove([path]).catch(() => {});
          err.textContent = errText(ex); submit.disabled = false;
        }
      } },
        el('label', { class: 'field' }, el('span', { text: 'Název filmu' }), title),
        el('label', { class: 'field' }, el('span', { text: 'O čem film bude' }), desc),
        el('label', { class: 'field' }, el('span', { text: 'Datum premiéry (nepovinné)' }), date),
        el('label', { class: 'drop' }, pfile, icon('image', 30), el('b', { text: 'Vybrat plakát' }), pname),
        el('label', { class: 'field' }, el('span', { text: 'Trailer nebo teaser (nahraj ho nejdřív jako video typu Trailer)' }), trailer),
        err, submit),
      el('button', { class: 'btn ghost sm', type: 'button', text: 'Zrušit', onclick: closeSheet }));
  }
  function videoRow(name, list) {
    const track = el('div', { class: 'nrow-t' }, list.map((v, i) => videoCard(v, i)));
    const scroll = (d) => track.scrollBy({ left: d * track.clientWidth * 0.85, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
    return el('section', { class: 'nrow', 'aria-label': name },
      el('h2', { class: 'nrow-h disp', text: name }),
      el('div', { class: 'nrow-w' },
        el('button', { class: 'nrow-a l', type: 'button', 'aria-label': 'Posunout doleva', onclick: () => scroll(-1), text: '‹' }),
        track,
        el('button', { class: 'nrow-a r', type: 'button', 'aria-label': 'Posunout doprava', onclick: () => scroll(1), text: '›' })));
  }
  function progressBar(v) {
    const h = hist.get(v.id);
    return h && h.d > 0 && h.t > 10 ? el('div', { class: 'vprog', 'aria-hidden': 'true' }, el('i', { vars: { '--w': Math.min(100, (h.t / h.d) * 100).toFixed(1) + '%' } })) : null;
  }
  const previewSrc = new Map();
  async function previewUrl(v) {
    if (previewSrc.has(v.id)) return previewSrc.get(v.id);
    let u;
    if (v.storage !== 'b2') u = pubUrl('videos', v.lowq_path || v.storage_path);
    else { const r = await b2('play', { id: v.id }); u = r.low || r.orig; }
    previewSrc.set(v.id, u);
    return u;
  }
  // Netflix/YouTube styl: po chvilce nad kartou se pustí tichý náhled
  function hoverPreview(card, v) {
    let t = 0, vid = null;
    const stop = () => { clearTimeout(t); if (vid) { vid.pause(); vid.removeAttribute('src'); vid.load(); vid.remove(); vid = null; } card.classList.remove('pv'); };
    card.addEventListener('pointerenter', (e) => {
      if (e.pointerType !== 'mouse' || !state.me || pref('preview', '1') !== '1' || reduceMotion.matches) return;
      t = setTimeout(async () => {
        try {
          const src = await previewUrl(v);
          if (!card.matches(':hover')) return;
          vid = el('video', { class: 'pv-vid', muted: true, playsinline: true, loop: true, preload: 'auto', disablepictureinpicture: true });
          vid.muted = true;
          vid.addEventListener('contextmenu', noSave);
          vid.addEventListener('loadedmetadata', () => { if (vid && vid.duration > 20) vid.currentTime = vid.duration * 0.15; }, { once: true });
          vid.addEventListener('playing', () => card.classList.add('pv'), { once: true });
          vid.src = src;
          card.querySelector('.thumb').append(vid);
          vid.play().catch(() => {});
        } catch (_) { /* náhled není nutný */ }
      }, 700);
    });
    card.addEventListener('pointerleave', stop);
  }
  function videoCard(v, i) {
    const ch = v.profiles || { username: '?', display_name: '?' };
    const card = videoCardEl(v, i, ch);
    hoverPreview(card, v);
    return card;
  }
  function videoCardEl(v, i, ch) {
    return el('article', { class: 'card', vars: { '--i': Math.min(i, 12), ...colors(v.id) } },
      el('button', { class: 'vcard', type: 'button', 'aria-label': 'Přehrát: ' + v.title, onclick: () => (isTvMode() || matchMedia('(min-width: 861px) and (pointer: fine)').matches ? openDetail(v) : openPlayer(v)) },
        el('div', { class: 'thumb' },
          v.thumb_path ? el('img', { src: pubUrl('thumbs', v.thumb_path), alt: '', loading: 'lazy', decoding: 'async' }) : [el('div', { class: 'orb' }), el('div', { class: 'orb b' })],
          el('div', { class: 'play' }, el('i', {}, icon('play', 22))),
          kindBadge(v.kind),
          v.duration_s ? el('span', { class: 'dur', text: dur(v.duration_s) }) : null,
          progressBar(v)
        ),
        el('div', { class: 'meta' },
          avatar(ch),
          el('div', { style: 'min-width:0' },
            el('h3', { class: 'vt', text: v.title }),
            el('div', { class: 'mu' }, nameLine(ch)),
            el('div', { class: 'mu', text: count(v.views) + ' ' + plural(v.views, 'zhlédnutí', 'zhlédnutí', 'zhlédnutí') + ' · ' + ago(v.created_at) }),
            v.removed ? el('div', { class: 'mu', style: 'color:#ff8aa0', text: 'Skryto moderátorem' }) : null
          )
        )
      )
    );
  }

  /* ---------- Shorts: krátká svislá videa (do 3 minut) ---------- */
  const SHORT_MAX = 180;
  function shortsShelf(list) {
    return el('section', { class: 'sshelf', 'aria-label': 'Shorts' },
      el('div', { class: 'sshelf-h' }, icon('shorts', 22), el('h2', { class: 'disp', text: 'Shorts' }), el('a', { class: 'btn sm ghost', href: '#/shorts', text: 'Zobrazit vše' })),
      el('div', { class: 'srow' }, list.map((v) => el('a', { class: 'scard', href: '#/shorts/' + v.id, vars: colors(v.id), 'aria-label': 'Short: ' + v.title },
        v.thumb_path ? el('img', { src: pubUrl('thumbs', v.thumb_path), alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' }) : el('div', { class: 'orb' }),
        el('span', { class: 'scard-t', text: v.title }),
        el('span', { class: 'scard-v', text: count(v.views) + ' zhlédnutí' })))));
  }
  let shortsObs = null, shortsMuted = true;
  function leaveShorts() {
    if (shortsObs) { shortsObs.disconnect(); shortsObs = null; }
    $$('#view-shorts video').forEach((m) => { m.pause(); m.removeAttribute('src'); m.load(); });
  }
  async function shortSrc(v) {
    if (v.storage !== 'b2') return pubUrl('videos', v.lowq_path && slowNetShort() ? v.lowq_path : v.storage_path);
    const r = await b2('play', { id: v.id });
    return r.low && slowNetShort() ? r.low : r.orig;
  }
  const slowNetShort = () => { const c = navigator.connection; return !!(c && (c.saveData || /(^|-)2g|3g/.test(c.effectiveType || '') || (c.downlink && c.downlink < 2))); };
  function shortItem(v) {
    const ch = v.profiles || { username: '?', display_name: '?' };
    const media = el('video', { playsinline: true, loop: true, preload: 'none', muted: true, controlslist: 'nodownload', disablepictureinpicture: true, poster: v.thumb_path ? pubUrl('thumbs', v.thumb_path) : null });
    media.muted = shortsMuted;
    media.addEventListener('contextmenu', noSave);
    let counted = false;
    media.addEventListener('play', () => { if (!counted) { counted = true; sb.rpc('add_view', { vid: v.id }); } });
    const state_ = el('div', { class: 'sstate', 'aria-hidden': 'true' }, icon('play', 34));
    const muteBtn = el('button', { class: 'sbtn', type: 'button' });
    const paintMute = () => { put(muteBtn, icon(shortsMuted ? 'mute' : 'vol', 22)); muteBtn.setAttribute('aria-label', shortsMuted ? 'Zapnout zvuk' : 'Vypnout zvuk'); };
    muteBtn.addEventListener('click', () => { shortsMuted = !shortsMuted; $$('#view-shorts video').forEach((m) => { m.muted = shortsMuted; }); $$('#view-shorts .smute').forEach((b) => b.dispatchEvent(new Event('paint'))); });
    muteBtn.classList.add('smute'); muteBtn.addEventListener('paint', paintMute); paintMute();
    const likeBtn = el('button', { class: 'sbtn', type: 'button', 'aria-pressed': 'false' }, icon('heart', 24), el('span', { text: '…' }));
    let liked = false, likes = 0, likeLoaded = false;
    const paintLike = () => { likeBtn.classList.toggle('liked', liked); likeBtn.setAttribute('aria-pressed', String(liked)); likeBtn.setAttribute('aria-label', 'To se mi líbí, ' + likes); likeBtn.lastChild.textContent = count(likes); };
    likeBtn.addEventListener('click', async () => {
      if (!state.me) { needLogin('Pro lajk se přihlas.'); return; }
      likeBtn.disabled = true;
      const res = liked ? await sb.from('likes').delete().eq('video_id', v.id).eq('user_id', state.me.id) : await sb.from('likes').insert({ video_id: v.id, user_id: state.me.id });
      likeBtn.disabled = false;
      if (res.error && res.error.code !== '23505') { toast(errText(res.error), true); return; }
      liked = !liked; likes += liked ? 1 : -1; paintLike();
    });
    const frame = el('div', { class: 'sframe', vars: colors(v.id) }, media, state_,
      el('div', { class: 'sinfo' },
        el('a', { class: 'who', href: '#/kanal/' + ch.username }, avatar(ch), nameLine(ch)),
        el('p', { class: 'stitle', text: v.title })),
      el('div', { class: 'sside' }, likeBtn,
        el('button', { class: 'sbtn', type: 'button', 'aria-label': 'Komentáře', onclick: () => { media.pause(); openPlayer(v); } }, icon('zpravy', 24), el('span', { text: 'Komentáře' })),
        el('button', { class: 'sbtn', type: 'button', 'aria-label': 'Sdílet', onclick: () => share(location.origin + '/#/shorts/' + v.id, v.title) }, icon('share', 24), el('span', { text: 'Sdílet' })),
        muteBtn));
    media.addEventListener('click', () => { if (media.paused) media.play().catch(() => {}); else media.pause(); });
    media.addEventListener('pause', () => { state_.hidden = false; });
    media.addEventListener('playing', () => { state_.hidden = true; });
    const item = el('article', { class: 'short', 'data-id': v.id }, frame);
    item.activate = async () => {
      if (!likeLoaded) {
        likeLoaded = true;
        Promise.all([
          sb.from('likes').select('video_id', { count: 'exact', head: true }).eq('video_id', v.id),
          state.me ? sb.from('likes').select('video_id').eq('video_id', v.id).eq('user_id', state.me.id).maybeSingle() : Promise.resolve({ data: null })
        ]).then(([lc, mine]) => { likes = lc.count || 0; liked = !!mine.data; paintLike(); });
      }
      if (!media.getAttribute('src')) {
        try { media.src = await shortSrc(v); } catch (e) { toast('Short se nepodařilo načíst. ' + errText(e), true); return; }
      }
      if (item.isActive) media.play().catch(() => { state_.hidden = false; });
    };
    return item;
  }
  async function renderShorts(root) {
    const seq = ++renderSeq;
    leaveShorts();
    const feed = el('div', { class: 'shorts', tabindex: '0', 'aria-label': 'Shorts – listuj nahoru a dolů' }, loading());
    const back = el('a', { class: 'sback', href: '#/videa', 'aria-label': 'Zpět na videa' }, el('span', { 'aria-hidden': 'true', text: '←' }));
    put(root, el('h1', { id: 'h-shorts', class: 'sr', tabindex: '-1', text: 'Shorts' }), back, feed);
    const { data, error } = await pub(sb.from('videos').select(VIDEO_COLS).eq('removed', false).eq('is_short', true)).order('created_at', { ascending: false }).limit(50);
    if (seq !== renderSeq) return;
    if (error) { put(feed, emptyBox('Chyba', errText(error))); return; }
    let list = data;
    const first = state.param;
    if (first && !list.some((v) => v.id === first)) {
      const one = await sb.rpc('get_video', { vid: first }).select(VIDEO_COLS).eq('is_short', true).maybeSingle();
      if (seq !== renderSeq) return;
      if (one.data) list = [one.data, ...list];
    }
    if (!list.length) {
      put(feed, emptyBox('Zatím tu nejsou žádné Shorts', 'Nahraj svislé video do 3 minut a zaškrtni „Je to Short“.', el('button', { class: 'btn pri', type: 'button', text: 'Nahrát Short', onclick: () => $('#upload').click() })));
      return;
    }
    const items = list.map(shortItem);
    put(feed, items);
    shortsObs = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const it = e.target, m = it.querySelector('video');
        it.isActive = e.isIntersecting && e.intersectionRatio >= 0.6;
        if (it.isActive) it.activate(); else m.pause();
      }
    }, { root: feed, threshold: [0, 0.6] });
    items.forEach((it) => shortsObs.observe(it));
    if (first) { const target = items.find((it) => it.dataset.id === first); if (target) target.scrollIntoView({ block: 'start' }); }
    feed.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'j' && e.key !== 'k') return;
      e.preventDefault();
      feed.scrollBy({ top: (e.key === 'ArrowDown' || e.key === 'j' ? 1 : -1) * feed.clientHeight, behavior: 'smooth' });
    });
  }

  /* ---------- Kanály ---------- */
  async function renderChannels(root) {
    const seq = ++renderSeq;
    const box = el('div', {}, loading());
    put(root, ...head('kanaly', 'Kanály', 'Všechny kanály na VidRiftu. Každý účet je zároveň kanál.'), box);
    let q = sb.from('profiles').select(PROFILE_COLS + ',videos!videos_owner_fkey(count),followers:follows!follows_channel_fkey(count)').order('created_at', { ascending: true }).limit(200);
    const term = clean(state.q);
    if (term) q = q.or('username.ilike.*' + term + '*,display_name.ilike.*' + term + '*');
    const { data, error } = await q;
    if (seq !== renderSeq) return;
    if (error) { put(box, emptyBox('Chyba', errText(error))); return; }
    const n = data.length;
    put(box, 
      el('div', { class: 'mu', role: 'status', style: 'margin-bottom:14px', text: n + ' ' + plural(n, 'kanál', 'kanály', 'kanálů') }),
      n ? el('div', { class: 'grid chan' }, data.map((c, i) => channelCard(c, i)))
        : term ? emptyBox('Kanál nenalezen', 'Takový kanál zatím neexistuje.')
          : emptyBox('Zatím žádné kanály', 'Zaregistruj se a založ první kanál.', state.me ? null : el('button', { class: 'btn pri', type: 'button', text: 'Registrovat', onclick: () => openAuth('signup') }))
    );
  }
  const cnt = (rel) => (Array.isArray(rel) && rel[0] ? rel[0].count : 0);
  function followBtn(c, onChange) {
    if (state.me && state.me.id === c.id) return el('a', { class: 'btn sm ghost', href: '#/kanal/' + c.username, text: 'Tvůj kanál' });
    const on = state.follows.has(c.id);
    return el('button', {
      class: 'btn sm' + (on ? ' on' : ''), type: 'button', 'aria-pressed': String(on), text: on ? 'Odebíráš' : 'Odebírat',
      onclick: async (e) => {
        if (!state.me) { needLogin('Pro odběr kanálu se přihlas.'); return; }
        e.currentTarget.disabled = true;
        const res = on
          ? await sb.from('follows').delete().eq('follower', state.me.id).eq('channel', c.id)
          : await sb.from('follows').insert({ follower: state.me.id, channel: c.id });
        if (res.error && res.error.code !== '23505') { toast(errText(res.error), true); e.currentTarget.disabled = false; return; }
        on ? state.follows.delete(c.id) : state.follows.add(c.id);
        onChange(on ? -1 : 1);
      }
    });
  }
  function channelCard(c, i) {
    let followers = cnt(c.followers);
    const subs = el('div', { class: 'mu' });
    const paint = () => { subs.textContent = '@' + c.username + ' · ' + count(followers) + ' ' + plural(followers, 'odběratel', 'odběratelé', 'odběratelů'); };
    paint();
    const slot = el('span');
    const putBtn = () => put(slot, followBtn(c, (d) => { followers += d; paint(); putBtn(); }));
    putBtn();
    const nv = cnt(c.videos);
    return el('article', { class: 'card', vars: { '--i': Math.min(i, 12), ...colors(c.username) } },
      banner(c),
      el('div', { class: 'cbody' },
        hexAvatar(c),
        el('a', { class: 'cname cname-link', style: 'display:block', href: '#/kanal/' + c.username }, nameLine(c)),
        subs,
        el('div', { class: 'mu', style: 'margin-top:8px;min-height:40px;overflow-wrap:anywhere', text: c.bio || 'Bez popisu.' }),
        el('div', { class: 'crow' }, el('span', { class: 'mu', text: nv + ' ' + plural(nv, 'video', 'videa', 'videí') }), slot)
      )
    );
  }

  /* ---------- Detail kanálu ---------- */
  async function renderChannel(root) {
    const seq = ++renderSeq;
    const uname = state.param || (state.me && state.me.username);
    if (!uname) { put(root, ...head('kanal', 'Kanál'), emptyBox('Nejsi přihlášený', 'Přihlas se a uvidíš svůj kanál.', el('button', { class: 'btn pri', type: 'button', text: 'Přihlásit', onclick: () => openAuth('login') }))); return; }
    put(root, loading());
    const { data: c, error } = await sb.from('profiles').select(PROFILE_COLS + ',followers:follows!follows_channel_fkey(count)').eq('username', uname).maybeSingle();
    if (seq !== renderSeq) return;
    if (error || !c) { put(root, ...head('kanal', 'Kanál'), emptyBox('Kanál nenalezen', error ? errText(error) : 'Kanál @' + uname + ' neexistuje.')); return; }
    const own = state.me && state.me.id === c.id;
    document.title = c.display_name + ' – VidRift';
    let followers = cnt(c.followers);
    const subs = el('div', { class: 'mu' });
    const paint = () => { subs.textContent = '@' + c.username + ' · ' + count(followers) + ' ' + plural(followers, 'odběratel', 'odběratelé', 'odběratelů') + ' · na VidRiftu ' + ago(c.created_at).replace('před ', 'od ').replace('právě teď', 'od dneška'); };
    paint();
    const slot = el('div', { class: 'row' });
    const putBtns = () => put(slot, 
      own ? el('a', { class: 'btn sm', href: '#/studio' }, icon('studio', 18), 'VidRift Studio') : followBtn(c, (d) => { followers += d; paint(); putBtns(); }),
      el('button', { class: 'btn sm ghost', type: 'button', onclick: () => share(location.origin + '/#/kanal/' + c.username, c.display_name) }, icon('share', 18), 'Sdílet'),
      own ? null : el('button', { class: 'btn sm ghost', type: 'button', 'aria-label': 'Nahlásit kanál', onclick: () => report('profile', c.id) }, icon('flag', 18))
    );
    putBtns();
    const box = el('div', {}, loading());
    put(root, 
      c.banner_path ? banner(c, 'cbanner') : null,
      el('div', { class: 'chead' + (c.banner_path ? ' under' : ''), vars: colors(c.username) },
        hexAvatar(c),
        el('div', { class: 'info' },
          el('h1', { class: 'cname', id: 'h-kanal', tabindex: '-1' }, nameLine(c)),
          subs,
          el('div', { class: 'mu', style: 'margin-top:6px;overflow-wrap:anywhere', text: c.bio || '' })
        ),
        slot
      ),
      box
    );
    let q = pub(sb.from('videos').select(VIDEO_COLS).eq('owner', c.id)).order('created_at', { ascending: false }).limit(120);
    const term = clean(state.q);
    if (term) q = q.ilike('title', '%' + term + '%');
    const { data, error: e2 } = await q;
    if (seq !== renderSeq) return;
    if (e2) { put(box, emptyBox('Chyba', errText(e2))); return; }
    put(box, data.length
      ? el('div', { class: 'grid' }, data.map((v, i) => videoCard(v, i)))
      : emptyBox('Žádná videa', own ? 'Nahraj své první video.' : 'Tento kanál zatím nic nenahrál.', own ? el('button', { class: 'btn pri', type: 'button', text: 'Nahrát video', onclick: openUpload }) : null));
  }
  /* ---------- VidRift Studio: přehled, vzhled kanálu a správa videí ---------- */
  const BRAND_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
  const userErr = (m) => Object.assign(new Error(m), { user: true });
  const BRAND_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
  const loadImg = (file) => new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => { URL.revokeObjectURL(url); reject(userErr('Obrázek nejde přečíst.')); };
    img.src = url;
  });
  const toBlob = (c, type, q) => new Promise((r) => c.toBlob(r, type, q));
  // Ikonka: oříznout na čtverec 320 × 320. Banner: GIF a WebP zůstávají (animace), ostatní se zmenší na šířku 2560.
  async function prepBrand(file, kind) {
    if (!BRAND_TYPES.includes(file.type)) throw userErr('Použij JPG, PNG, WebP nebo GIF.');
    if (kind === 'banner' && (file.type === 'image/gif' || file.type === 'image/webp')) {
      if (file.size > BRAND_MAX) throw userErr('Animovaný banner může mít nejvýš 5 MB (tenhle má ' + (file.size / 1048576).toFixed(1) + ' MB).');
      return file;
    }
    const { img, url } = await loadImg(file);
    try {
      const c = document.createElement('canvas');
      const g = c.getContext('2d');
      if (kind === 'avatar') {
        const side = Math.min(img.naturalWidth, img.naturalHeight);
        c.width = c.height = 320;
        g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 320, 320);
      } else {
        const k = Math.min(1, 2560 / img.naturalWidth);
        c.width = Math.round(img.naturalWidth * k);
        c.height = Math.round(img.naturalHeight * k);
        g.drawImage(img, 0, 0, c.width, c.height);
      }
      let blob = await toBlob(c, 'image/webp', 0.88);
      if (!blob || blob.type !== 'image/webp') blob = await toBlob(c, 'image/jpeg', 0.88);
      if (!blob) throw userErr('Obrázek se nepodařilo zpracovat.');
      if (blob.size > BRAND_MAX) throw userErr('Obrázek je i po zmenšení moc velký.');
      return blob;
    } finally { URL.revokeObjectURL(url); }
  }
  async function saveBrand(kind, file) {
    const me = state.me;
    const blob = await prepBrand(file, kind);
    const col = kind === 'avatar' ? 'avatar_path' : 'banner_path';
    const path = me.id + '/' + kind + '-' + Date.now() + '.' + BRAND_EXT[blob.type];
    const up = await sb.storage.from('brand').upload(path, blob, { contentType: blob.type, cacheControl: '31536000', upsert: false });
    if (up.error) throw up.error;
    const { error } = await sb.from('profiles').update({ [col]: path }).eq('id', me.id);
    if (error) { await sb.storage.from('brand').remove([path]); throw error; }
    if (me[col]) await sb.storage.from('brand').remove([me[col]]);
    await loadMe();
  }
  async function clearBrand(kind) {
    const col = kind === 'avatar' ? 'avatar_path' : 'banner_path';
    const old = state.me[col];
    const { error } = await sb.from('profiles').update({ [col]: null }).eq('id', state.me.id);
    if (error) throw error;
    if (old) await sb.storage.from('brand').remove([old]);
    await loadMe();
  }

  async function renderStudio(root) {
    const seq = ++renderSeq;
    if (!state.me) {
      put(root, ...head('studio', 'VidRift Studio'), emptyBox('Nejsi přihlášený', 'Studio je místo pro správu tvého kanálu. Přihlas se.', el('button', { class: 'btn pri', type: 'button', text: 'Přihlásit', onclick: () => openAuth('login') })));
      return;
    }
    const me = state.me;
    const stats = el('div', { class: 'sstats' }, loading());
    const look = el('section', { class: 'panel spanel', 'aria-labelledby': 'st-look' });
    const vids = el('div', {}, loading());
    put(root,
      ...head('studio', 'VidRift Studio', 'Tvůj kanál @' + me.username + ': čísla, vzhled a videa na jednom místě.'),
      stats,
      look,
      el('section', { class: 'panel spanel', 'aria-labelledby': 'st-vids' },
        el('div', { class: 'srow' },
          el('h2', { id: 'st-vids', class: 'disp', text: 'MOJE VIDEA' }),
          el('span', { class: 'grow' }),
          el('a', { class: 'btn sm ghost', href: '#/kanal/' + me.username, text: 'Zobrazit kanál' }),
          el('button', { class: 'btn sm pri', type: 'button', onclick: openUpload }, icon('upload', 18), 'Nahrát video')),
        vids)
    );
    paintLook(look);

    let q = sb.from('videos').select(VIDEO_COLS).eq('owner', me.id).order('created_at', { ascending: false }).limit(200);
    const term = clean(state.q);
    if (term) q = q.ilike('title', '%' + term + '%');
    const [vr, fr, lr, cr] = await Promise.all([
      q,
      sb.from('follows').select('channel', { count: 'exact', head: true }).eq('channel', me.id),
      sb.from('likes').select('video_id,videos!inner(owner)', { count: 'exact', head: true }).eq('videos.owner', me.id),
      sb.from('comments').select('id,videos!inner(owner)', { count: 'exact', head: true }).eq('videos.owner', me.id)
    ]);
    if (seq !== renderSeq) return;
    if (vr.error) { put(vids, emptyBox('Chyba', errText(vr.error))); put(stats); return; }
    const list = vr.data;
    const views = list.reduce((a, v) => a + (v.views || 0), 0);
    const used = list.filter((v) => v.storage === 'b2').reduce((a, v) => a + (v.size_bytes || 0), 0);
    const stat = (n, label) => el('div', { class: 'stat' }, el('b', { text: count(n) }), el('span', { class: 'mu', text: label }));
    put(stats,
      stat(list.length, plural(list.length, 'video', 'videa', 'videí')),
      stat(views, 'zhlédnutí'),
      stat(fr.count || 0, plural(fr.count || 0, 'odběratel', 'odběratelé', 'odběratelů')),
      stat(lr.count || 0, 'To se mi líbí'),
      stat(cr.count || 0, plural(cr.count || 0, 'komentář', 'komentáře', 'komentářů')),
      el('div', { class: 'stat' }, el('b', { text: (used / 1048576).toFixed(0) + ' MB / 1 GB' }), el('span', { class: 'mu', text: 'místo na videa' }), el('div', { class: 'bar static' }, el('i', { vars: { '--w': Math.min(100, (used / CH_QUOTA) * 100) + '%' } })))
    );
    put(vids, list.length
      ? el('div', { class: 'slist' }, list.map((v, i) => studioRow(v, i)))
      : emptyBox(term ? 'Nic nenalezeno' : 'Zatím žádná videa', term ? 'Zkus jiné hledání.' : 'Nahraj své první video.', term ? null : el('button', { class: 'btn pri', type: 'button', text: 'Nahrát video', onclick: openUpload })));
  }

  function paintLook(box) {
    const me = state.me;
    const err = el('div', { class: 'err', role: 'alert' });
    const busy = (on) => box.querySelectorAll('button,input').forEach((b) => { b.disabled = on; });
    const picker = (kind) => {
      const inp = el('input', { type: 'file', accept: BRAND_TYPES.join(','), class: 'sr' });
      inp.addEventListener('change', async () => {
        const f = inp.files[0];
        if (!f) return;
        err.textContent = '';
        busy(true);
        try {
          await saveBrand(kind, f);
          toast(kind === 'avatar' ? 'Ikonka uložena. ✨' : 'Banner uložen. ✨');
          paintLook(box);
        } catch (e) { err.textContent = e.user ? e.message : errText(e); busy(false); }
      });
      return inp;
    };
    const fileBtn = (kind, text) => el('label', { class: 'btn sm' }, picker(kind), icon('image', 18), text);
    const dropBtn = (kind) => (me[kind === 'avatar' ? 'avatar_path' : 'banner_path']
      ? el('button', { class: 'btn sm ghost', type: 'button', text: 'Odebrat', onclick: async () => {
        busy(true);
        try { await clearBrand(kind); toast('Odebráno.'); paintLook(box); } catch (e) { err.textContent = errText(e); busy(false); }
      } }) : null);
    const dname = el('input', { type: 'text', required: true, maxlength: '40', value: me.display_name });
    const bio = el('textarea', { maxlength: '300' });
    bio.value = me.bio || '';
    const saveBtn = el('button', { class: 'btn pri sm', type: 'submit', text: 'Uložit jméno a popis' });
    put(box,
      el('h2', { id: 'st-look', class: 'disp', text: 'VZHLED KANÁLU' }),
      el('div', { class: 'spreview' },
        banner(me, 'cbanner'),
        el('div', { class: 'chead under', vars: colors(me.username) },
          hexAvatar(me),
          el('div', { class: 'info' },
            el('div', { class: 'cname' }, nameLine(me)),
            el('div', { class: 'mu', text: '@' + me.username + (me.is_verified ? ' · ověřený kanál' : '') })))),
      el('div', { class: 'sgrid' },
        el('div', { class: 'sbox' },
          el('b', { text: 'Ikonka kanálu' }),
          el('div', { class: 'mu', text: 'Čtverec, ideálně aspoň 320 × 320 px. JPG, PNG, WebP nebo GIF, nejvýš 5 MB. Ořízne se na střed.' }),
          el('div', { class: 'row' }, fileBtn('avatar', me.avatar_path ? 'Změnit ikonku' : 'Nahrát ikonku'), dropBtn('avatar'))),
        el('div', { class: 'sbox' },
          el('b', { text: 'Banner kanálu' }),
          el('div', { class: 'mu', text: 'Široký obrázek, ideálně 2560 × 640 px (4 : 1). Animovaný banner nahraj jako GIF nebo WebP, nejvýš 5 MB.' }),
          el('div', { class: 'row' }, fileBtn('banner', me.banner_path ? 'Změnit banner' : 'Nahrát banner'), dropBtn('banner'))),
        el('div', { class: 'sbox' },
          el('b', { text: 'Ověření' }),
          me.is_verified
            ? el('div', { class: 'row vrow' }, badge(me), el('span', { text: 'Kanál je ověřený. Odznak vidí všichni u tvého jména.' }))
            : el('div', { class: 'mu', text: 'Ověření přiděluje tým VidRiftu kanálům, u kterých jsme si jistí, že patří tomu, za koho se vydávají. Požádat se zatím nedá.' }))
      ),
      el('form', { class: 'sform', onsubmit: async (e) => {
        e.preventDefault();
        saveBtn.disabled = true;
        const { error } = await sb.from('profiles').update({ display_name: dname.value.trim(), bio: bio.value.trim() }).eq('id', me.id);
        saveBtn.disabled = false;
        if (error) { err.textContent = errText(error); return; }
        await loadMe();
      await loadVprofs();
      loadBell().catch(() => {});
      if (event === 'SIGNED_IN') whoIsWatching();
        toast('Uloženo.');
        paintLook(box);
      } },
        el('label', { class: 'field' }, el('span', { text: 'Zobrazované jméno' }), dname),
        el('label', { class: 'field' }, el('span', { text: 'Popis kanálu' }), bio),
        el('div', { class: 'row' }, saveBtn, el('span', { class: 'mu', text: 'Adresa @' + me.username + ' se měnit nedá.' }))),
      err
    );
  }

  function studioRow(v, i) {
    const row = el('article', { class: 'srowv', vars: { '--i': Math.min(i, 12), ...colors(v.id) } },
      el('button', { class: 'sthumb thumb', type: 'button', 'aria-label': 'Přehrát: ' + v.title, onclick: () => openPlayer(v) },
        v.thumb_path ? el('img', { src: pubUrl('thumbs', v.thumb_path), alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' }) : null,
        v.duration_s ? el('span', { class: 'dur', text: dur(v.duration_s) }) : null),
      el('div', { class: 'sinfo' },
        el('h3', { class: 'vt', text: v.title }),
        el('div', { class: 'mu', text: count(v.views) + ' zhlédnutí · ' + ago(v.created_at) + ' · ' + (CAT_NAME[v.category] || '') }),
        el('div', { class: 'tags' },
          el('span', { class: 'tag' + (v.draft ? ' warn' : ''), text: visText(v) }),
          el('span', { class: 'tag', text: (v.hq_path ? 'HD + Premium' : 'HD 720p') + (v.lowq_path ? ' + 480p' : '') }),
          v.hq_pending ? el('span', { class: 'tag', text: '⏳ Premium kvalita se připravuje' }) : null,
          v.subs_path ? el('span', { class: 'tag', text: 'CC titulky' }) : null,
          v.processed === false ? el('span', { class: 'tag', text: '⏳ Přidává se vodoznak – zatím ho vidíš jen ty' }) : null,
          v.removed ? el('span', { class: 'tag bad', text: 'Skryto moderátorem' + (v.removed_reason ? ': ' + v.removed_reason : '') }) : null)),
      el('div', { class: 'sact' },
        el('button', { class: 'btn sm ' + (v.draft ? 'pri' : 'ghost'), type: 'button', onclick: () => editVideo(v) }, icon('edit', 18), v.draft ? 'Dokončit' : 'Upravit'),
        v.visibility === 'unlisted' && !v.draft ? el('button', { class: 'btn sm ghost', type: 'button', 'aria-label': 'Kopírovat odkaz na video ' + v.title, onclick: () => share(location.origin + '/#/v/' + v.id, v.title) }, icon('share', 18)) : null,
        el('button', { class: 'btn sm danger', type: 'button', 'aria-label': 'Smazat video ' + v.title, onclick: () => deleteVideo(v) }, icon('trash', 18)))
    );
    return row;
  }
  /* ---------- Hry ---------- */
  const GAME_MAX = 5 * 1024 * 1024;
  const playUrl = (id) => '/hra.html?id=' + encodeURIComponent(id);
  async function renderGames(root) {
    const seq = ++renderSeq;
    const box = el('div', {}, loading());
    put(root,
      ...head('hry', 'Hry', 'Hry od lidí z VidRiftu. Nahraj vlastní .html hru, nebo si ji poskládej z bloků.'),
      el('div', { class: 'row' },
        el('button', { class: 'btn pri', type: 'button', onclick: () => (state.me ? openGameUpload() : needLogin('Pro nahrání hry se přihlas.')) }, icon('upload', 20), 'Nahrát hru (.html)'),
        el('a', { class: 'btn', href: '#/editor' }, icon('hry', 20), 'Vytvořit hru z bloků')),
      box);
    const { data, error } = await sb.from('games').select('id,title,description,kind,plays,created_at,owner,profiles!games_owner_fkey(' + PERSON_COLS + ')').order('created_at', { ascending: false }).limit(120);
    if (seq !== renderSeq) return;
    if (error) { put(box, emptyBox('Chyba', errText(error))); return; }
    put(box, data.length
      ? el('div', { class: 'grid games' }, data.map((g, i) => gameCard(g, i)))
      : emptyBox('Zatím žádné hry', 'Buď první! Nahraj .html hru, nebo ji poskládej v editoru.'));
  }
  function gameCard(g, i) {
    const ch = g.profiles || { username: '?', display_name: '?' };
    const own = state.me && state.me.id === g.owner;
    return el('article', { class: 'card', vars: { '--i': Math.min(i, 12), ...colors(g.id) } },
      el('a', { class: 'gcover', href: playUrl(g.id), 'aria-label': 'Hrát: ' + g.title },
        el('div', { class: 'orb' }),
        el('span', { class: 'gtag', text: g.kind === 'editor' ? 'Z bloků' : 'HTML' }),
        el('div', { class: 'play' }, el('i', {}, icon('play', 22))),
        el('span', { class: 'gtitle', text: g.title })),
      el('div', { class: 'gmeta' }, avatar(ch),
        el('div', { style: 'min-width:0;flex:1' }, el('div', { class: 'mu' }, nameLine(ch)), el('div', { class: 'mu', text: count(g.plays) + ' hraní · ' + ago(g.created_at) })),
        own || (state.me && state.me.is_moderator)
          ? el('button', { class: 'flag', type: 'button', 'aria-label': 'Smazat hru ' + g.title, onclick: () => deleteGame(g) }, icon('trash', 18))
          : el('button', { class: 'flag', type: 'button', 'aria-label': 'Nahlásit hru', onclick: () => report('game', g.id) }, icon('flag', 18))));
  }
  async function saveGame(html, title, desc, kind) {
    const blob = new Blob([html], { type: 'text/plain' });
    if (blob.size > GAME_MAX) throw userErr('Hra má víc než 5 MB.');
    const path = state.me.id + '/' + (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36)) + '.html';
    const up = await sb.storage.from('games').upload(path, blob, { contentType: 'text/plain', cacheControl: '3600', upsert: false });
    if (up.error) throw up.error;
    const { data, error } = await sb.from('games').insert({ owner: state.me.id, title, description: desc, path, kind }).select('id').single();
    if (error) { await sb.storage.from('games').remove([path]); throw error; }
    return data.id;
  }
  function openGameUpload() {
    let html = '';
    const err = el('div', { class: 'err', role: 'alert' });
    const finput = el('input', { type: 'file', accept: '.html,.htm,text/html' });
    const fname = el('div', { class: 'mu', text: 'Jeden .html soubor, nejvýš 5 MB. Obrázky a zvuky musí být uvnitř souboru.' });
    const title = el('input', { type: 'text', required: true, maxlength: '80' });
    const desc = el('textarea', { maxlength: '1000' });
    const submit = el('button', { class: 'btn pri', type: 'submit', text: 'Zveřejnit hru' });
    finput.addEventListener('change', async () => {
      err.textContent = ''; html = '';
      const f = finput.files[0];
      if (!f) return;
      if (!/\.html?$/i.test(f.name)) { err.textContent = 'Vyber soubor .html.'; return; }
      if (f.size > GAME_MAX) { err.textContent = 'Soubor má víc než 5 MB.'; return; }
      html = await f.text();
      fname.textContent = f.name + ' · ' + (f.size / 1024).toFixed(0) + ' kB';
      if (!title.value) title.value = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 80);
    });
    openSheet(
      el('h2', { id: 'sheet-title', class: 'disp', text: 'Nahrát hru' }),
      el('form', { class: 'sheet', style: 'padding:0', onsubmit: async (e) => {
        e.preventDefault();
        if (!html) { err.textContent = 'Vyber .html soubor.'; return; }
        submit.disabled = true; sheet.dataset.busy = '1';
        try {
          const id = await saveGame(html, title.value.trim(), desc.value.trim(), 'html');
          delete sheet.dataset.busy; closeSheet();
          toast('Hra je venku! 🎮');
          location.href = playUrl(id);
        } catch (ex) { delete sheet.dataset.busy; submit.disabled = false; err.textContent = ex.user ? ex.message : errText(ex); }
      } },
        el('label', { class: 'drop' }, finput, icon('upload', 30), el('b', { text: 'Klepni a vyber .html hru' }), fname),
        el('label', { class: 'field' }, el('span', { text: 'Název' }), title),
        el('label', { class: 'field' }, el('span', { text: 'Popis' }), desc),
        el('div', { class: 'mu', text: 'Hra běží v uzavřeném okně a nemá přístup k tvému účtu. Nahráním potvrzuješ, že je tvoje a neporušuje pravidla.' }),
        err, submit),
      el('button', { class: 'btn ghost sm', type: 'button', text: 'Zrušit', onclick: () => { if (!sheet.dataset.busy) closeSheet(); } }));
  }
  function deleteGame(g) {
    openSheet(
      el('h2', { id: 'sheet-title', class: 'disp', text: 'Smazat hru?' }),
      el('p', { text: '„' + g.title + '“ se smaže natrvalo.' }),
      el('div', { class: 'row' },
        el('button', { class: 'btn danger', type: 'button', text: 'Smazat', onclick: async (e) => {
          e.currentTarget.disabled = true;
          const { data } = await sb.from('games').select('path').eq('id', g.id).maybeSingle();
          const { error } = await sb.from('games').delete().eq('id', g.id);
          if (error) { toast(errText(error), true); closeSheet(); return; }
          if (data && data.path) await sb.storage.from('games').remove([data.path]).catch(() => {});
          closeSheet(); toast('Hra smazána.'); show(false);
        } }),
        el('button', { class: 'btn ghost', type: 'button', text: 'Nechat', onclick: closeSheet })));
  }

  /* ---------- Nastavení (záložky jako YouTube) ---------- */
  function renderSettings(root) {
    ++renderSeq;
    const tabs = [['ucet', 'Účet a profily'], ['prehravani', 'Přehrávání'], ['doporuceni', 'Doporučení a historie'], ['zarizeni', 'Stáhnout a zařízení'], ['vzhled', 'Vzhled a jazyk'], ['info', 'O VidRiftu']];
    const tab = tabs.some(([id]) => id === state.param) ? state.param : 'ucet';
    const box = (title, ...kids) => el('section', { class: 'panel spanel' }, el('h2', { class: 'disp', text: title }), ...kids);
    const toggle = (key, def, label, sub, onch) => {
      const c = el('input', { type: 'checkbox' });
      c.checked = pref(key, def) === '1';
      c.addEventListener('change', () => { setPref(key, c.checked ? '1' : '0'); if (onch) onch(c.checked); toast('Uloženo.'); });
      return el('label', { class: 'check' }, c, el('span', {}, el('b', { text: label + ' ' }), el('span', { class: 'mu', text: sub })));
    };
    const select = (key, def, label, opts, onch) => {
      const sel = el('select', {}, opts.map(([v, t]) => el('option', { value: v, text: t, selected: pref(key, def) === v })));
      sel.addEventListener('change', () => { setPref(key, sel.value); if (onch) onch(sel.value); else toast('Uloženo.'); });
      return el('label', { class: 'field' }, el('span', { text: label }), sel);
    };
    const panes = {
      ucet: () => [
        box('ÚČET', state.me
          ? el('div', { class: 'sform' },
            el('div', { class: 'row vrow' }, avatar(state.me), el('div', {}, el('b', {}, nameLine(state.me)), el('div', { class: 'mu', text: '@' + state.me.username + (state.user && state.user.email ? ' · ' + state.user.email : '') }))),
            el('div', { class: 'mu', text: state.under15 ? '🔒 Chat: psát můžeš od 15 let. Číst můžeš už teď.' : '💬 Chat: odemčený.' }),
            el('div', { class: 'row' },
              el('a', { class: 'btn sm', href: '#/studio' }, icon('studio', 18), 'VidRift Studio'),
              el('a', { class: 'btn sm', href: '#/kanal/' + state.me.username }, icon('kanaly', 18), 'Můj kanál'),
              el('button', { class: 'btn sm danger', type: 'button', text: 'Odhlásit se', onclick: async () => { try { localStorage.removeItem('vr-vprof'); sessionStorage.removeItem('vr-who'); } catch (_) { /* */ } await sb.auth.signOut(); toast('Odhlášeno.'); location.hash = '#/videa'; } })))
          : el('div', { class: 'row' }, el('button', { class: 'btn pri', type: 'button', text: 'Přihlásit se', onclick: () => openAuth('login') }), el('button', { class: 'btn', type: 'button', text: 'Registrovat', onclick: () => openAuth('signup') }))),
        state.me ? box('PROFILY',
          el('div', { class: 'mu', text: 'Na jednom účtu můžou být 2 profily: tvůj hlavní a jeden další. Každý má vlastní historii a doporučení.' }),
          el('div', { class: 'ptiles sm' },
            pTile(state.me.display_name || state.me.username, '#00f0ff', () => setVprof(null)),
            (state.vprofs || []).map((pp) => pTile(pp.name, PCOL[pp.color], () => editVprof(pp))),
            (state.vprofs || []).length < 1 ? pTile('Přidat profil', '#2a2540', () => editVprof(), '+') : null),
          el('div', { class: 'row' }, el('button', { class: 'btn sm', type: 'button', text: 'Přepnout profil', onclick: () => whoIsWatching(true) })),
          el('div', { class: 'mu', text: 'Klikni na profil a upravíš ho.' })) : null
      ],
      prehravani: () => [
        box('PŘEHRÁVÁNÍ',
          select('quality', 'auto', 'Kvalita videa', [['auto', 'Automaticky (podle internetu)'], ['orig', 'Vždy nejlepší kvalita'], ['480', 'Šetřit data (480p)']]),
          select('speed', '1', 'Výchozí rychlost přehrávání', [0.5, 0.75, 1, 1.25, 1.5, 2].map((r) => [String(r), r === 1 ? 'Normální' : String(r).replace('.', ',') + '×'])),
          toggle('autoplay', '1', 'Spustit video hned po otevření.', 'Jako na YouTube.'),
          toggle('preview', '1', 'Náhled videa při najetí myší.', 'Na počítači se po chvilce pustí tichá ukázka.'),
          toggle('autonext', '1', 'Automaticky pustit další video.', 'Po skončení za 5 sekund.'),
          toggle('resume', '1', 'Pokračovat, kde jsem skončil.', 'Video naskočí tam, kde jsi přestal.')),
        box('INTRO A ZVUK',
          toggle('intro', '1', 'Intro při spuštění.', 'Video s logem VidRiftu.'),
          toggle('vintro', '1', 'Intro před každým videem.', 'Krátké logo VidRift se zvukem.'),
          toggle('sound', '1', 'Zvuk intra.', 'Ta-dum! 🔊'),
          el('div', { class: 'row' }, el('button', { class: 'btn sm', type: 'button', text: '🔊 Přehrát zvuk', onclick: () => vrSound(false) })))
      ],
      doporuceni: () => {
        const histList = el('div', { class: 'slist' });
        const paintHist = async () => {
          const h = hist.all().slice(0, 25);
          if (!h.length) { put(histList, el('div', { class: 'mu', text: 'Historie je prázdná.' })); return; }
          const { data } = await sb.from('videos').select(VIDEO_COLS).in('id', h.map((x) => x.id));
          const byId = new Map((data || []).map((v) => [v.id, v]));
          put(histList, h.filter((x) => byId.has(x.id)).map((x) => el('div', { class: 'hrow' },
            el('button', { class: 'hrow-t', type: 'button', text: byId.get(x.id).title, onclick: () => openPlayer(byId.get(x.id)) }),
            el('span', { class: 'mu', text: ago(new Date(x.at).toISOString()) }),
            el('button', { class: 'flag', type: 'button', 'aria-label': 'Odebrat z historie', onclick: () => { hist.save(hist.all().filter((y) => y.id !== x.id)); paintHist(); } }, icon('trash', 16)))));
        };
        paintHist();
        return [
          box('ALGORITMUS',
            toggle('algo', '1', 'Doporučovat podle toho, co sleduju.', 'Řada „Doporučeno pro tebe“ a „Další videa“ v přehrávači.'),
            el('div', { class: 'mu', text: 'Jak to funguje: víc ukazuje kategorie a kanály, které sleduješ, oblíbená a nová videa. Dokoukaná videa jdou dolů. Všechno se počítá jen ve tvém zařízení.' })),
          box('HISTORIE SLEDOVÁNÍ',
            toggle('history', '1', 'Ukládat historii.', 'Jen v tomto zařízení a jen pro aktuální profil.'),
            histList,
            el('div', { class: 'row' }, el('button', { class: 'btn sm danger', type: 'button', text: 'Vymazat historii', onclick: () => { hist.clear(); paintHist(); toast('Historie vymazána.'); } })))
        ];
      },
      zarizeni: () => {
        const installed = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
        const nat = window.VidRiftNative;
        return [
          nat && nat.checkUpdate ? box('🔄 AKTUALIZACE APLIKACE',
            el('div', {}, el('b', { text: 'Verze aplikace: ' }), el('span', { text: nat.appVersion ? nat.appVersion() : '?' })),
            el('div', { class: 'mu', text: 'Prohlížeč v zařízení: Chrome ' + ((/Chrome\/(\d+)/.exec(navigator.userAgent) || [0, '?'])[1]) + ' · ' + ((/Android [\d.]+/.exec(navigator.userAgent) || ['?'])[0]) }),
            el('div', { class: 'mu', text: 'Aplikace hledá novou verzi sama při každém otevření a na telefonu pošle oznámení.' }),
            el('div', { class: 'row' }, el('button', { class: 'btn pri', type: 'button', onclick: () => nat.checkUpdate() }, icon('install', 20), 'Zkontrolovat aktualizace'))) : null,
          box('📱 MOBIL (ANDROID)',
            el('div', { class: 'mu', text: 'Stáhni si VidRift jako aplikaci (.apk). Po stažení ji otevři a povol instalaci z tohoto zdroje.' }),
            el('div', { class: 'row' }, el('a', { class: 'btn pri', href: 'https://github.com/AdamL2014/vidrift-vodoznak/raw/main/tv.apk', rel: 'noopener' }, icon('install', 20), 'Stáhnout VidRift.apk'))),
          box('📲 IPHONE A POČÍTAČ',
            installed ? el('div', { text: '✅ VidRift máš nainstalovaný jako aplikaci.' }) : el('div', { class: 'mu', text: 'Nainstaluj VidRift přímo z prohlížeče. Otevře se v okně jako aplikace.' }),
            installed ? null : el('div', { class: 'row' }, el('button', { class: 'btn', type: 'button', onclick: () => {
              if (deferredInstall()) $('#install').click();
              else if (ios) $('#ioshint').showModal();
              else openSheet(el('h2', { id: 'sheet-title', class: 'disp', text: 'Jak nainstalovat' }),
                el('ol', {}, el('li', { text: 'Otevři VidRift v Chrome nebo Edge.' }), el('li', { text: 'Klepni na menu ⋮ (vpravo nahoře).' }), el('li', { text: 'Zvol „Nainstalovat aplikaci“ nebo „Přidat na plochu“.' })),
                el('button', { class: 'btn', type: 'button', text: 'Rozumím', onclick: closeSheet }));
            } }, icon('install', 20), 'Nainstalovat aplikaci'))),
          box('📺 TELEVIZE',
            el('div', { class: 'tvbox' },
              el('div', { class: 'tvbox-qr' }, qrCanvas(SITE + '/download/VidRift.apk', 200), el('div', { class: 'mu', text: 'Naskenuj telefonem = stáhne se aplikace do mobilu' })),
              el('div', { class: 'sform' },
                el('b', { text: '1) Na televizi otevři prohlížeč a jdi na adresu:' }),
                el('div', { class: 'tvurl big', text: 'vidriftvideo.netlify.app/tv' }),
                el('div', { class: 'mu', text: 'Klikni na „Stáhnout VidRift do TV“, nainstaluj a otevři. Samsung a LG spustí VidRift rovnou v prohlížeči. Když tvoje TV nemá prohlížeč, pošli video z telefonu tlačítkem „Odeslat na TV“.' }),
                el('b', { text: '2) Přihlas televizi telefonem' }),
                el('div', { class: 'mu', text: 'Na televizi se ukáže QR kód. Naskenuješ ho telefonem, na kterém jsi přihlášený, a je to. Žádné psaní hesla ovladačem.' }),
                el('div', { class: 'row' },
                  el('button', { class: 'btn', type: 'button', onclick: tvLogin }, '📺 ', 'Přihlásit tuto televizi přes QR'),
                  el('a', { class: 'btn ghost', href: '#/tv' }, '📱 ', 'Mám kód z televize')))),
            el('div', { class: 'row' }, el('a', { class: 'btn', href: '/tv/#samsung' }, '📺 ', 'Návod: Samsung TV jako aplikace')),
            toggle('tv', '0', 'TV režim na tomto zařízení.', 'Větší písmo a ovládání šipkami na dálkovém ovladači.', () => location.reload()))
        ];
      },
      vzhled: () => [
        box('JAZYK / LANGUAGE', (() => {
          const lang = el('select', {}, [['cs', 'Čeština'], ['en', 'English']].map(([v, t]) => el('option', { value: v, text: t, selected: (window.VR_I18N ? VR_I18N.lang : 'cs') === v })));
          lang.addEventListener('change', () => { if (window.VR_I18N) VR_I18N.set(lang.value); });
          return el('label', { class: 'field' }, el('span', { text: 'Jazyk aplikace' }), lang);
        })()),
        box('VZHLED',
          toggle('calm', '', 'Klidný režim.', 'Vypne blikání a pohyblivé efekty.', (on) => document.documentElement.classList.toggle('calm', on)))
      ],
      info: () => [
        box('O VIDRIFTU',
          el('div', { class: 'mu', text: 'VidRift je zdarma, od 10 let. Smaže se jen porušující obsah, nikdy celý kanál. Vždy varování a právo na odvolání.' }),
          el('div', { class: 'row' }, el('button', { class: 'btn sm', type: 'button', text: 'Podmínky používání', onclick: showTerms })),
          el('div', { class: 'mu', text: 'Videa chrání vodoznak a odkazy, které po pár hodinách přestanou fungovat.' }))
      ]
    };
    put(root,
      ...head('nastaveni', 'Nastavení'),
      el('div', { class: 'stabs' },
        el('nav', { class: 'stab-nav', 'aria-label': 'Sekce nastavení' }, tabs.map(([id, t]) => el('a', { href: '#/nastaveni/' + id, 'aria-current': id === tab ? 'page' : null, text: t }))),
        el('div', { class: 'stab-body' }, panes[tab]())));
  }

  /* ---------- Editor her z bloků (plošinovka) ---------- */
  const ED_W = 48, ED_H = 14;
  const TILES = [
    ['.', 'Guma', '#0e0c18'], ['#', 'Zem', '#2dff9a'], ['B', 'Cihla', '#ff8a00'], ['o', 'Mince', '#f7e600'],
    ['E', 'Nepřítel', '#ff2bd6'], ['^', 'Bodáky', '#ff4d6d'], ['P', 'Start', '#00f0ff'], ['G', 'Cíl', '#8a2bff']
  ];
  const TILE_COLOR = Object.fromEntries(TILES.map(([k, , c]) => [k, c]));
  function blankLevel() {
    const g = Array.from({ length: ED_H }, () => Array(ED_W).fill('.'));
    for (let x = 0; x < ED_W; x++) g[ED_H - 1][x] = '#';
    g[ED_H - 2][2] = 'P'; g[ED_H - 2][ED_W - 3] = 'G';
    return g;
  }
  function renderEditor(root) {
    ++renderSeq;
    let grid;
    try { const s = JSON.parse(localStorage.getItem('vr-editor') || 'null'); grid = Array.isArray(s) && s.length === ED_H && s.every((r) => Array.isArray(r) && r.length === ED_W) ? s : blankLevel(); } catch (_) { grid = blankLevel(); }
    let tool = '#', painting = false;
    const saveDraft = () => { try { localStorage.setItem('vr-editor', JSON.stringify(grid)); } catch (_) { /* bez úložiště */ } };
    const cv = el('canvas', { class: 'ed-cv', width: ED_W * 24, height: ED_H * 24, 'aria-label': 'Plocha levelu – klikni nebo táhni a pokládej bloky' });
    const g = cv.getContext('2d');
    const draw = () => {
      g.fillStyle = '#07060d'; g.fillRect(0, 0, cv.width, cv.height);
      g.strokeStyle = 'rgba(0,240,255,.08)';
      for (let x = 0; x <= ED_W; x++) { g.beginPath(); g.moveTo(x * 24 + .5, 0); g.lineTo(x * 24 + .5, cv.height); g.stroke(); }
      for (let y = 0; y <= ED_H; y++) { g.beginPath(); g.moveTo(0, y * 24 + .5); g.lineTo(cv.width, y * 24 + .5); g.stroke(); }
      for (let y = 0; y < ED_H; y++) for (let x = 0; x < ED_W; x++) {
        const t = grid[y][x];
        if (t === '.') continue;
        g.fillStyle = TILE_COLOR[t];
        if (t === 'o') { g.beginPath(); g.arc(x * 24 + 12, y * 24 + 12, 7, 0, 7); g.fill(); }
        else if (t === '^') { g.beginPath(); g.moveTo(x * 24 + 2, y * 24 + 23); g.lineTo(x * 24 + 12, y * 24 + 6); g.lineTo(x * 24 + 22, y * 24 + 23); g.fill(); }
        else g.fillRect(x * 24 + 2, y * 24 + 2, 20, 20);
        if (t === 'P' || t === 'G' || t === 'E') { g.fillStyle = '#07060d'; g.font = 'bold 13px sans-serif'; g.textAlign = 'center'; g.fillText(t === 'P' ? '▶' : t === 'G' ? '★' : '☠', x * 24 + 12, y * 24 + 17); }
      }
    };
    const paint = (e) => {
      const r = cv.getBoundingClientRect();
      const x = Math.floor(((e.clientX - r.left) / r.width) * ED_W), y = Math.floor(((e.clientY - r.top) / r.height) * ED_H);
      if (x < 0 || y < 0 || x >= ED_W || y >= ED_H || grid[y][x] === tool) return;
      if (tool === 'P' || tool === 'G') for (const row of grid) for (let i = 0; i < ED_W; i++) if (row[i] === tool) row[i] = '.';
      grid[y][x] = tool; draw(); saveDraft();
    };
    cv.addEventListener('pointerdown', (e) => { painting = true; cv.setPointerCapture(e.pointerId); paint(e); });
    cv.addEventListener('pointermove', (e) => { if (painting) paint(e); });
    cv.addEventListener('pointerup', () => { painting = false; });
    cv.addEventListener('pointercancel', () => { painting = false; });
    const pal = el('div', { class: 'chips ed-pal', role: 'group', 'aria-label': 'Bloky' }, TILES.map(([k, name, c]) => el('button', {
      class: 'chip', type: 'button', 'aria-pressed': String(k === tool), vars: { '--tc': c },
      onclick: (e) => { tool = k; $$('.ed-pal .chip').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget))); }
    }, el('i', { class: 'ed-sw', 'aria-hidden': 'true' }), name)));
    const hasBoth = () => grid.some((r) => r.includes('P')) && grid.some((r) => r.includes('G'));
    const title = el('input', { type: 'text', maxlength: '80', placeholder: 'Název hry' });
    const err = el('div', { class: 'err', role: 'alert' });
    put(root,
      ...head('editor', 'Editor her', 'Vyber blok a klikej do plochy. Potřebuješ Start ▶ a Cíl ★. Ovládání hry: šipky / A D, skok mezerník nebo W.'),
      pal,
      el('div', { class: 'ed-wrap' }, cv),
      el('div', { class: 'row' },
        el('button', { class: 'btn', type: 'button', onclick: () => {
          if (!hasBoth()) { err.textContent = 'Polož Start ▶ i Cíl ★.'; return; }
          err.textContent = '';
          try { localStorage.setItem('vr-preview', buildGame(grid, title.value.trim() || 'Moje hra')); } catch (_) { err.textContent = 'Náhled nejde uložit.'; return; }
          window.open('/hra.html?preview=1', '_blank', 'noopener');
        } }, icon('play', 20), 'Vyzkoušet'),
        el('button', { class: 'btn ghost', type: 'button', text: 'Vymazat vše', onclick: () => { grid = blankLevel(); saveDraft(); draw(); } })),
      el('div', { class: 'panel spanel' },
        el('h2', { class: 'disp', text: 'ZVEŘEJNIT' }),
        el('label', { class: 'field' }, el('span', { text: 'Název hry' }), title),
        err,
        el('div', { class: 'row' }, el('button', { class: 'btn pri', type: 'button', onclick: async (e) => {
          if (!state.me) { needLogin('Pro zveřejnění hry se přihlas.'); return; }
          if (!hasBoth()) { err.textContent = 'Polož Start ▶ i Cíl ★.'; return; }
          if (!title.value.trim()) { err.textContent = 'Napiš název hry.'; title.focus(); return; }
          const b = e.currentTarget; b.disabled = true; err.textContent = '';
          try {
            const id = await saveGame(buildGame(grid, title.value.trim()), title.value.trim(), 'Hra z editoru bloků.', 'editor');
            toast('Hra je venku! 🎮'); location.href = playUrl(id);
          } catch (ex) { err.textContent = ex.user ? ex.message : errText(ex); b.disabled = false; }
        } }, icon('upload', 20), 'Zveřejnit na VidRift')))
    );
    draw();
  }
  // Hra z editoru: jeden samostatný .html soubor (engine níže se vloží jako text).
  function buildGame(grid, title) {
    const lvl = JSON.stringify(grid.map((r) => r.join('')));
    const t = title.replace(/[<>&"]/g, '');
    return '<!doctype html><html lang="cs"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + t + '</title>' +
      '<style>html,body{margin:0;height:100%;background:#07060d;color:#fff;font-family:system-ui,sans-serif;overflow:hidden;touch-action:none}canvas{display:block;width:100%;height:100%}#ui{position:fixed;left:12px;top:10px;font-weight:700;text-shadow:0 2px 6px #000}.tb{position:fixed;bottom:16px;width:70px;height:70px;border-radius:50%;border:2px solid #00f0ff;background:rgba(7,6,13,.5);color:#00f0ff;font-size:28px;user-select:none}</style></head><body>' +
      '<canvas id="c"></canvas><div id="ui"></div><button class="tb" id="bl" style="left:16px">◀</button><button class="tb" id="br" style="left:100px">▶</button><button class="tb" id="bj" style="right:16px">▲</button>' +
      '<script>(' + gameEngine.toString() + ')(' + lvl + ',' + JSON.stringify(t) + ');<\/script></body></html>';
  }
  function gameEngine(L, TITLE) {
    var T = 32, H = L.length, W = L[0].length, cv = document.getElementById('c'), g = cv.getContext('2d'), ui = document.getElementById('ui');
    var solid = function (x, y) { if (x < 0 || x >= W) return true; if (y < 0) return false; if (y >= H) return false; var c = L[y][x]; return c === '#' || c === 'B'; };
    var at = function (x, y) { return y >= 0 && y < H && x >= 0 && x < W ? L[y][x] : '.'; };
    var start = { x: 1, y: 1 }, coins = [], enemies = [], total = 0, i, j;
    for (j = 0; j < H; j++) for (i = 0; i < W; i++) {
      var c = L[j][i];
      if (c === 'P') start = { x: i, y: j };
      if (c === 'o') { coins.push({ x: i, y: j, got: false }); total++; }
      if (c === 'E') enemies.push({ x: i * T, y: j * T, vx: 1.2, alive: true });
    }
    var p, score = 0, deaths = 0, won = false, keys = {}, camX = 0;
    function reset() { p = { x: start.x * T + 4, y: start.y * T, w: 24, h: 30, vx: 0, vy: 0, on: false }; }
    reset();
    function resize() { cv.width = innerWidth; cv.height = innerHeight; }
    addEventListener('resize', resize); resize();
    addEventListener('keydown', function (e) { keys[e.key.toLowerCase()] = true; if (e.key === ' ' || e.key.indexOf('Arrow') === 0) e.preventDefault(); });
    addEventListener('keyup', function (e) { keys[e.key.toLowerCase()] = false; });
    [['bl', 'arrowleft'], ['br', 'arrowright'], ['bj', ' ']].forEach(function (b) {
      var n = document.getElementById(b[0]);
      n.addEventListener('pointerdown', function (e) { e.preventDefault(); keys[b[1]] = true; });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) { n.addEventListener(ev, function () { keys[b[1]] = false; }); });
    });
    function hit(x, y, w, h) {
      for (var ty = Math.floor(y / T); ty <= Math.floor((y + h - 1) / T); ty++)
        for (var tx = Math.floor(x / T); tx <= Math.floor((x + w - 1) / T); tx++) if (solid(tx, ty)) return true;
      return false;
    }
    function die() { deaths++; reset(); }
    function step() {
      if (!won) {
        var l = keys.arrowleft || keys.a, r = keys.arrowright || keys.d, jmp = keys[' '] || keys.arrowup || keys.w;
        p.vx = (r ? 3.6 : 0) - (l ? 3.6 : 0);
        if (jmp && p.on) { p.vy = -10.5; p.on = false; }
        p.vy = Math.min(p.vy + 0.5, 12);
        p.x += p.vx; if (hit(p.x, p.y, p.w, p.h)) { p.x -= p.vx; }
        p.y += p.vy; p.on = false;
        if (hit(p.x, p.y, p.w, p.h)) { if (p.vy > 0) p.on = true; p.y -= p.vy; p.vy = 0; }
        if (p.y > H * T + 200) die();
        var cx = Math.floor((p.x + p.w / 2) / T), cy = Math.floor((p.y + p.h / 2) / T);
        if (at(cx, cy) === '^' || at(cx, Math.floor((p.y + p.h - 2) / T)) === '^') die();
        if (at(cx, cy) === 'G') won = true;
        coins.forEach(function (o) { if (!o.got && Math.abs(o.x * T + 16 - p.x - p.w / 2) < 22 && Math.abs(o.y * T + 16 - p.y - p.h / 2) < 24) { o.got = true; score++; } });
        enemies.forEach(function (e) {
          if (!e.alive) return;
          e.x += e.vx;
          var fx = Math.floor((e.x + (e.vx > 0 ? T : 0)) / T), fy = Math.floor(e.y / T);
          if (solid(fx, fy) || !solid(fx, fy + 1)) e.vx = -e.vx;
          if (p.x < e.x + T - 4 && p.x + p.w > e.x + 4 && p.y < e.y + T && p.y + p.h > e.y + 6) {
            if (p.vy > 0 && p.y + p.h - p.vy <= e.y + 10) { e.alive = false; p.vy = -7; } else die();
          }
        });
      }
      if (cv.width !== innerWidth || cv.height !== innerHeight) resize();
      if (!cv.width || !cv.height) { requestAnimationFrame(step); return; }
      var scale = Math.min(cv.height / (H * T), 1.6), viewW = cv.width / scale;
      camX = Math.max(0, Math.min(p.x - viewW / 2, W * T - viewW));
      g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#07060d'; g.fillRect(0, 0, cv.width, cv.height);
      g.setTransform(scale, 0, 0, scale, -camX * scale, cv.height - H * T * scale);
      for (j = 0; j < H; j++) for (i = 0; i < W; i++) {
        var t = L[j][i];
        if (t === '#') { g.fillStyle = '#2dff9a'; g.fillRect(i * T, j * T, T, T); g.fillStyle = '#0b2a2a'; g.fillRect(i * T + 3, j * T + 6, T - 6, T - 9); }
        else if (t === 'B') { g.fillStyle = '#ff8a00'; g.fillRect(i * T + 1, j * T + 1, T - 2, T - 2); }
        else if (t === '^') { g.fillStyle = '#ff4d6d'; g.beginPath(); g.moveTo(i * T + 2, j * T + T); g.lineTo(i * T + 16, j * T + 8); g.lineTo(i * T + 30, j * T + T); g.fill(); }
        else if (t === 'G') { g.fillStyle = '#8a2bff'; g.fillRect(i * T + 12, j * T - 32, 4, 64); g.fillStyle = '#f7e600'; g.fillRect(i * T + 16, j * T - 32, 16, 12); }
      }
      coins.forEach(function (o) { if (!o.got) { g.fillStyle = '#f7e600'; g.beginPath(); g.arc(o.x * T + 16, o.y * T + 16, 9, 0, 7); g.fill(); } });
      enemies.forEach(function (e) { if (e.alive) { g.fillStyle = '#ff2bd6'; g.fillRect(e.x + 4, e.y + 8, T - 8, T - 8); g.fillStyle = '#fff'; g.fillRect(e.x + 9, e.y + 13, 4, 4); g.fillRect(e.x + 19, e.y + 13, 4, 4); } });
      g.fillStyle = '#00f0ff'; g.fillRect(p.x, p.y, p.w, p.h); g.fillStyle = '#07060d'; g.fillRect(p.x + (p.vx < 0 ? 4 : 14), p.y + 8, 6, 6);
      ui.textContent = TITLE + '  ·  🪙 ' + score + '/' + total + '  ·  💀 ' + deaths + (won ? '  ·  🏆 VYHRÁL JSI! (R = znovu)' : '');
      if (won && keys.r) { won = false; score = 0; deaths = 0; coins.forEach(function (o) { o.got = false; }); enemies.forEach(function (e) { e.alive = true; }); reset(); }
      requestAnimationFrame(step);
    }
    step();
  }

  /* ---------- Zprávy (veřejný chat v reálném čase) ---------- */
  let ROOMS = null;
  async function profileOf(id) {
    if (state.profiles.has(id)) return state.profiles.get(id);
    const { data } = await sb.from('profiles').select(PERSON_COLS).eq('id', id).maybeSingle();
    const p = data || { id, username: '?', display_name: 'Neznámý' };
    state.profiles.set(id, p);
    return p;
  }
  function leaveChat() {
    if (state.chat) { sb.removeChannel(state.chat); state.chat = null; }
  }
  async function renderChat(root) {
    const seq = ++renderSeq;
    if (!ROOMS) {
      put(root, loading());
      const { data, error } = await sb.from('rooms').select('id,country,country_name,topic_name,sort').order('sort');
      if (seq !== renderSeq) return;
      if (error) { put(root, ...head('zpravy', 'Zprávy'), emptyBox('Chyba', errText(error))); return; }
      ROOMS = data;
    }
    const room = ROOMS.find((r) => r.id === state.room) || ROOMS[0];
    state.room = room.id;
    const countries = [...new Map(ROOMS.map((r) => [r.country, r.country_name])).entries()];
    const topics = ROOMS.filter((r) => r.country === room.country);

    const msgs = el('div', { class: 'msgs', id: 'msgs', role: 'log', 'aria-live': 'polite' },
      el('div', { class: 'rule', text: 'Žádné osobní údaje ani adresy. Zpomalení: 1 zpráva za 3 s.' }));
    const hint = el('div', { class: 'hint', id: 'chat-hint', role: 'status' });
    const locked = !!(state.me && state.under15);
    const input = el('input', { type: 'text', maxlength: '300', placeholder: locked ? '🔒 Psát do chatu jde od 15 let. Číst můžeš.' : state.me ? 'Napiš zprávu do místnosti…' : 'Pro psaní se přihlas', 'aria-label': 'Zpráva', autocomplete: 'off', disabled: !state.me || locked });
    const sendBtn = el('button', { class: 'send', type: 'submit', 'aria-label': state.me ? 'Odeslat' : 'Přihlásit se' }, icon('send', 22));
    const form = el('form', { class: 'compose', onsubmit: async (e) => {
      e.preventDefault();
      if (!state.me) { needLogin('Pro psaní do chatu se přihlas.'); return; }
      if (locked) { hint.textContent = ERR.chat_age_locked; return; }
      const text = input.value.trim();
      if (!text) return;
      sendBtn.disabled = true;
      const { error } = await sb.from('messages').insert({ room_id: room.id, author: state.me.id, body: text });
      sendBtn.disabled = false;
      if (error) { hint.textContent = errText(error); return; }
      hint.textContent = '';
      input.value = '';
      input.focus();
    } }, el('label', { class: 'search' }, input), sendBtn);
    const online = el('div', { class: 'mu', text: room.country_name });
    const members = el('div', { style: 'display:flex;flex-direction:column;gap:12px' });

    put(root, 
      ...head('zpravy', 'Zprávy', 'Veřejné místnosti podle země a tématu. Žádné soukromé zprávy, píšeš s lidmi v místnosti.'),
      el('div', { class: 'chat' },
        el('section', { class: 'panel rooms', 'aria-label': 'Výběr místnosti' },
          el('h2', { class: 'disp', text: '1 · ZEMĚ' }),
          el('div', { class: 'chips' }, countries.map(([id, name]) => el('button', {
            class: 'chip', type: 'button', 'aria-pressed': String(room.country === id), text: name,
            onclick: () => { state.room = ROOMS.find((r) => r.country === id).id; renderChat(root); }
          }))),
          el('h2', { class: 'disp t2', text: '2 · TÉMA' }),
          el('div', { style: 'display:flex;flex-direction:column;gap:4px' }, topics.map((r) => el('button', {
            class: 'room', type: 'button', 'aria-pressed': String(r.id === room.id),
            onclick: () => { state.room = r.id; renderChat(root); }
          }, el('span', { text: '# ' + r.topic_name }))))
        ),
        el('section', { class: 'panel thread', 'aria-label': 'Místnost ' + room.topic_name },
          el('div', { class: 'thead' },
            el('span', { class: 'dot' }),
            el('div', {}, el('div', { class: 'disp', style: 'font-size:19px;font-weight:700', text: '# ' + room.topic_name }), online)
          ),
          msgs, hint, form
        ),
        el('section', { class: 'panel members', 'aria-label': 'Lidé v místnosti' },
          el('h2', { class: 'disp', text: 'PRÁVĚ TU' }), members)
      )
    );

    const add = (m, p, i) => {
      if (msgs.querySelector('[data-id="' + m.id + '"]')) return;
      msgs.append(msgNode(m, p, i));
    };
    const { data, error } = await sb.from('messages').select('id,room_id,body,created_at,author,profiles!messages_author_fkey(' + PERSON_COLS + ')').eq('room_id', room.id).order('created_at', { ascending: false }).limit(60);
    if (seq !== renderSeq) return;
    if (error) { hint.textContent = errText(error); return; }
    data.reverse().forEach((m, i) => { if (m.profiles) state.profiles.set(m.author, m.profiles); add(m, m.profiles || { username: '?', display_name: 'Neznámý' }, i); });
    if (!data.length) msgs.append(el('div', { class: 'mu', style: 'text-align:center;padding:20px', 'data-empty': '1', text: 'Zatím tu nikdo nepsal. Začni konverzaci!' }));
    msgs.scrollTop = msgs.scrollHeight;

    leaveChat();
    const ch = sb.channel('room:' + room.id, { config: { presence: { key: state.me ? state.me.id : 'host-' + Math.random().toString(36).slice(2) } } });
    ch.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: 'room_id=eq.' + room.id }, async (payload) => {
      const m = payload.new;
      const p = await profileOf(m.author);
      const empty = msgs.querySelector('[data-empty]');
      if (empty) empty.remove();
      const stick = msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < 80;
      add(m, p, 0);
      if (stick) msgs.scrollTop = msgs.scrollHeight;
    });
    ch.on('presence', { event: 'sync' }, () => {
      const st = ch.presenceState();
      const people = Object.values(st).map((arr) => arr[0]).filter(Boolean);
      const named = people.filter((x) => x.u);
      const guests = people.length - named.length;
      online.textContent = room.country_name + ' · ' + people.length + ' online';
      put(members, 
        ...named.slice(0, 40).map((x) => el('a', { class: 'mrow', href: '#/kanal/' + x.u, vars: colors(x.u) },
          avatar({ username: x.u, display_name: x.n, avatar_path: x.a || null }),
          el('span', { style: 'font-weight:700;min-width:0;overflow:hidden;text-overflow:ellipsis' }, nameLine({ display_name: x.n, is_verified: !!x.v })))),
        guests ? el('div', { class: 'mu', text: guests + ' ' + plural(guests, 'host', 'hosté', 'hostů') + ' bez účtu' }) : null,
        !people.length ? el('div', { class: 'mu', text: 'Nikdo.' }) : null
      );
    });
    ch.subscribe(async (status) => {
      if (status === 'SUBSCRIBED') await ch.track(state.me ? { u: state.me.username, n: state.me.display_name, a: state.me.avatar_path || '', v: !!state.me.is_verified } : {});
    });
    state.chat = ch;
  }
  function msgNode(m, p, i) {
    const mine = state.me && state.me.id === m.author;
    const canDel = state.me && (mine || state.me.is_moderator);
    const node = el('div', { class: 'msg' + (mine ? ' mine' : ''), 'data-id': String(m.id), style: 'animation-delay:' + Math.min(i, 10) * 40 + 'ms' },
      avatar(p),
      el('div', { class: 'body' },
        el('div', {}, el('a', { class: 'who', href: '#/kanal/' + p.username }, nameLine(p)), el('span', { class: 'mu', style: 'margin-left:10px;font-size:12px', text: hhmm(m.created_at) })),
        el('div', { class: 'txt', text: m.body })
      ),
      canDel ? el('button', { class: 'flag del', type: 'button', 'aria-label': 'Smazat zprávu', onclick: async () => {
        const { error } = await sb.from('messages').delete().eq('id', m.id);
        if (error) toast(errText(error), true); else node.remove();
      } }, icon('trash', 18)) : null,
      mine ? null : el('button', { class: 'flag', type: 'button', 'aria-label': 'Nahlásit zprávu', onclick: () => report('message', String(m.id)) }, icon('flag', 18))
    );
    return node;
  }

  /* ---------- nahlášení a sdílení ---------- */
  async function report(type, id) {
    if (!state.me) { needLogin('Pro nahlášení se přihlas.'); return; }
    const reason = el('textarea', { maxlength: '500', placeholder: 'Co je špatně? (nepovinné)' });
    const err = el('div', { class: 'err', role: 'alert' });
    openSheet(
      el('h2', { id: 'sheet-title', class: 'disp', text: 'Nahlásit' }),
      el('p', { class: 'mu', text: 'Moderátoři to zkontrolují. Smaže se jen porušující obsah, nikdy celý kanál.' }),
      el('label', { class: 'field' }, el('span', { text: 'Důvod' }), reason),
      err,
      el('div', { class: 'row' },
        el('button', { class: 'btn pri', type: 'button', text: 'Odeslat', onclick: async () => {
          const { error } = await sb.from('reports').insert({ reporter: state.me.id, target_type: type, target_id: id, reason: reason.value.trim() });
          if (error && error.code !== '23505') { err.textContent = errText(error); return; }
          closeSheet();
          toast(error ? 'Už jsi to nahlásil. Díky!' : 'Nahlášeno. Díky! 🛡️');
        } }),
        el('button', { class: 'btn ghost', type: 'button', text: 'Zrušit', onclick: closeSheet }))
    );
  }
  async function share(url, title) {
    try {
      if (navigator.share) { await navigator.share({ title, url }); return; }
      await navigator.clipboard.writeText(url);
      toast('Odkaz zkopírován.');
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      toast('Odkaz: ' + url);
    }
  }

  /* ---------- Přehrávač, komentáře, lajky + odeslání na televizi ---------- */
  const dlg = $('#player');
  const video = $('#video');
  const castBtn = $('#cast');
  const airBtn = $('#airplay');
  const pstat = $('#pstat');
  const pinfo = $('#pinfo');
  let lastFocus = null;
  let current = null;

  /* ---------- vlastní přehrávač: kvalita, rychlost, ochrana proti stahování ---------- */
  const vp = (() => {
    const box = $('#vp');
    const seek = $('#vp-seek');
    const buf = $('#vp-buf');
    const playBtn = $('#vp-play');
    const big = $('#vp-big');
    const muteBtn = $('#vp-mute');
    const vol = $('#vp-vol');
    const time = $('#vp-time');
    const qBtn = $('#vp-q');
    const qLabel = $('#vp-qlabel');
    const menu = $('#vp-menu');
    const fullBtn = $('#vp-full');
    const load = $('#vp-load');
    const trackEl = $('#vp-track');
    const chapsEl = $('#vp-chaps');
    const tip = $('#vp-tip');
    const chapBtn = $('#vp-chap');
    const ccBtn = $('#vp-cc');
    const pipBtn = $('#vp-pip');
    const cinBtn = $('#vp-cin');
    const vtoast = $('#vp-toast');
    let chapters = []; // [{t, name}] z popisu videa (jako YouTube: „0:00 Úvod“)
    let subsUrl = ''; // titulky jako blob: (stejný původ, není potřeba CORS)
    let stalls = [];  // časy sekání – při opakovaném sekání Auto sníží kvalitu
    let toastT = 0;
    const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
    let sources = [];
    let pick = 'auto';
    let active = null;
    let knownDur = 0;
    let loadSeq = 0;
    let hideT = 0;
    let seeking = false;
    try { pick = localStorage.getItem('vr-quality') || 'auto'; } catch (_) { /* úložiště nedostupné */ }

    // Ochrana: žádné kontextové menu, žádné přetažení, žádné nativní tlačítko Stáhnout.
    box.addEventListener('contextmenu', noSave);
    box.addEventListener('dragstart', noSave);
    video.controls = false;

    const setIcon = (btn, id) => btn.querySelector('use').setAttribute('href', '#i-' + id);
    const slowNet = () => {
      const c = navigator.connection;
      return !!(c && (c.saveData || /(^|-)2g|3g/.test(c.effectiveType || '') || (c.downlink && c.downlink < 2)));
    };
    const autoId = () => (sources.some((x) => x.id === '480') && slowNet() ? '480' : 'orig'); // Full HD jen na přání (šetří data)
    let hqPending = false; // Premium kvalita se ještě dopočítává (jako na YouTube)
    const qName = (s) => (s.id === '1080' ? (s.h && s.h < 1000 ? (s.fps60 ? s.h + 'p60 Premium' : s.h + 'p') : (s.fps60 ? '1080p60 Premium' : 'Full HD 1080p')) : s.id === '480' ? '480p'
      : (s.fps60 ? '720p60' : (active === 'orig' && video.videoHeight ? video.videoHeight + 'p' : 'HD 720p')));
    const label = () => {
      const s = sources.find((x) => x.id === active);
      const name = s ? qName(s) : '';
      return (pick === 'auto' ? 'Auto · ' : '') + name;
    };
    const duration = () => (Number.isFinite(video.duration) && video.duration > 0 ? video.duration : knownDur);
    const chapAt = (t) => { let c = null; for (const x of chapters) { if (x.t <= t + 0.01) c = x; else break; } return c; };
    function flash(text) {
      vtoast.textContent = text; vtoast.classList.add('on');
      clearTimeout(toastT); toastT = setTimeout(() => vtoast.classList.remove('on'), 1100);
    }
    function paintChapters() {
      const d = duration();
      put(chapsEl, d ? chapters.slice(1).map((c) => el('i', { style: 'left:calc(' + ((c.t / d) * 100) + '% - 1px)' })) : []);
      chapBtn.hidden = !chapters.length;
    }
    function paintTime() {
      const d = duration();
      time.textContent = dur(video.currentTime) + ' / ' + dur(d);
      if (!seeking) seek.value = d ? Math.round((video.currentTime / d) * 1000) : 0;
      seek.style.setProperty('--p', (seek.value / 10) + '%');
      seek.setAttribute('aria-valuetext', dur(video.currentTime) + ' z ' + dur(d));
      if (chapters.length) { const c = chapAt(video.currentTime); const n = c ? c.name : ''; if (chapBtn.textContent !== n) chapBtn.textContent = n; }
      const b = video.buffered;
      buf.style.width = d && b.length ? Math.min(100, (b.end(b.length - 1) / d) * 100) + '%' : '0';
    }
    function paintPlay() {
      const playing = !video.paused && !video.ended;
      setIcon(playBtn, playing ? 'pause' : 'play');
      playBtn.setAttribute('aria-label', playing ? 'Pozastavit' : 'Přehrát');
      big.hidden = playing;
      box.classList.toggle('playing', playing);
      if (!playing) showCtl();
    }
    function paintVol() {
      const muted = video.muted || video.volume === 0;
      setIcon(muteBtn, muted ? 'mute' : 'vol');
      muteBtn.setAttribute('aria-label', muted ? 'Zapnout zvuk' : 'Ztlumit');
      vol.value = video.muted ? 0 : video.volume;
    }
    function showCtl() {
      box.classList.remove('idle');
      clearTimeout(hideT);
      hideT = setTimeout(() => { if (!video.paused && menu.hidden) box.classList.add('idle'); }, 2600);
    }
    function use(id, keepTime) {
      const s = sources.find((x) => x.id === id) || sources[0];
      if (!s) return;
      const t = keepTime ? video.currentTime : 0;
      const wasPlaying = keepTime && !video.paused;
      const rate = video.playbackRate;
      active = s.id;
      video.defaultPlaybackRate = rate;
      video.src = s.url;
      if (t) video.addEventListener('loadedmetadata', () => { video.currentTime = t; }, { once: true });
      if (wasPlaying || !keepTime) video.play().catch(() => paintPlay());
      qLabel.textContent = label();
    }
    const toggle = () => { if (video.paused || video.ended) video.play().catch(() => {}); else video.pause(); };

    function openMenu() {
      const item = (text, on, fn) => el('button', { type: 'button', role: 'menuitemradio', 'aria-checked': String(on), class: 'vp-mi', text, onclick: () => { fn(); closeMenu(); qBtn.focus(); } });
      const has480 = sources.some((x) => x.id === '480');
      put(menu,
        el('div', { class: 'vp-mh', text: 'Kvalita' }),
        item('Auto' + (pick === 'auto' ? ' (' + (active === '480' ? '480p' : 'nejlepší') + ')' : ''), pick === 'auto', () => { pick = 'auto'; save(); use(autoId(), true); }),
        ...sources.filter((x) => x.id === '1080').map((x) => item((x.fps60 ? '✨ ' : '') + qName(x), pick === '1080', () => { pick = '1080'; save(); use('1080', true); })),
        item(qName(sources.find((x) => x.id === 'orig') || { id: 'orig' }), pick === 'orig', () => { pick = 'orig'; save(); use('orig', true); }),
        has480 ? item('480p · šetří data', pick === '480', () => { pick = '480'; save(); use('480', true); })
          : el('div', { class: 'vp-note', text: 'Úsporná verze 480p u tohoto videa není.' }),
        hqPending ? el('div', { class: 'vp-note', text: '⏳ Premium kvalita se ještě připravuje, přibude sama.' }) : null,
        el('div', { class: 'vp-mh', text: 'Přehrávání' }),
        el('button', { type: 'button', role: 'menuitemcheckbox', 'aria-checked': String(video.loop), class: 'vp-mi tog', text: 'Smyčka (přehrávat dokola)', onclick: () => { video.loop = !video.loop; flash(video.loop ? '🔁 Smyčka zapnutá' : 'Smyčka vypnutá'); closeMenu(); } }),
        subsUrl ? el('button', { type: 'button', role: 'menuitemcheckbox', 'aria-checked': String(ccOn()), class: 'vp-mi tog', text: 'Titulky (CZ)', onclick: () => { setCc(!ccOn()); closeMenu(); } }) : null,
        el('div', { class: 'vp-mh', text: 'Rychlost' }),
        el('div', { class: 'vp-speeds' }, SPEEDS.map((r) => el('button', { type: 'button', class: 'vp-sp', 'aria-pressed': String(video.playbackRate === r), text: r === 1 ? 'Normální' : String(r).replace('.', ',') + '×', onclick: () => { video.playbackRate = r; video.defaultPlaybackRate = r; closeMenu(); } })))
      );
      menu.hidden = false;
      qBtn.setAttribute('aria-expanded', 'true');
      const first = menu.querySelector('[aria-checked="true"]') || menu.querySelector('button');
      if (first) first.focus();
    }
    function closeMenu() { menu.hidden = true; qBtn.setAttribute('aria-expanded', 'false'); showCtl(); }
    const save = () => { try { localStorage.setItem('vr-quality', pick); } catch (_) { /* úložiště nedostupné */ } };

    const isFull = () => document.fullscreenElement === box || document.webkitFullscreenElement === box;
    async function toggleFull() {
      try {
        if (isFull()) await (document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen());
        else if (box.requestFullscreen) { await box.requestFullscreen(); if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {}); }
        else if (box.webkitRequestFullscreen) box.webkitRequestFullscreen();
        else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
      } catch (_) { toast('Celou obrazovku se nepodařilo zapnout.', true); }
    }

    const shield = $('#vp-shield');
    let lastTap = 0, tapT = 0;
    shield.addEventListener('pointerup', (e) => {
      if (!menu.hidden) { closeMenu(); return; }
      if (e.pointerType === 'mouse') { toggle(); return; }
      // dotyk (jako YouTube): 1 klepnutí = ovládání, 2 klepnutí na stranu = ±10 s
      const r = shield.getBoundingClientRect();
      const side = e.clientX - r.left < r.width * 0.35 ? -10 : e.clientX - r.left > r.width * 0.65 ? 10 : 0;
      const now = Date.now();
      if (now - lastTap < 300) { clearTimeout(tapT); lastTap = 0; if (side) skip(side); else toggleFull(); return; }
      lastTap = now;
      tapT = setTimeout(() => { if (box.classList.contains('idle') || !box.classList.contains('playing')) showCtl(); else toggle(); }, 300);
    });
    shield.addEventListener('dblclick', (e) => { if (e.pointerType !== 'touch') toggleFull(); });
    big.addEventListener('click', toggle);
    playBtn.addEventListener('click', toggle);
    muteBtn.addEventListener('click', () => { video.muted = !video.muted; if (!video.muted && video.volume === 0) video.volume = 0.6; });
    vol.addEventListener('input', () => { video.volume = Number(vol.value); video.muted = video.volume === 0; });
    seek.addEventListener('input', () => { seeking = true; const d = duration(); if (d) time.textContent = dur((seek.value / 1000) * d) + ' / ' + dur(d); seek.style.setProperty('--p', (seek.value / 10) + '%'); });
    seek.addEventListener('change', () => { const d = duration(); if (d) video.currentTime = (seek.value / 1000) * d; seeking = false; });
    qBtn.addEventListener('click', (e) => { e.stopPropagation(); if (menu.hidden) openMenu(); else closeMenu(); });
    fullBtn.addEventListener('click', toggleFull);
    document.addEventListener('fullscreenchange', () => box.classList.toggle('full', isFull()));
    ['timeupdate', 'progress', 'durationchange', 'loadedmetadata'].forEach((ev) => video.addEventListener(ev, paintTime));
    let histT = 0;
    video.addEventListener('timeupdate', () => {
      if (!current || Date.now() - histT < 4000 || !video.duration) return;
      histT = Date.now();
      hist.put(current.id, video.ended ? 0 : video.currentTime, video.duration, current);
    });
    ['play', 'pause', 'ended'].forEach((ev) => video.addEventListener(ev, paintPlay));
    video.addEventListener('volumechange', paintVol);
    video.addEventListener('loadedmetadata', () => { qLabel.textContent = label(); });
    const ltxt = el('div', { class: 'vp-ltxt' });
    load.append(ltxt);
    let slowT = 0;
    const stage = (t) => { ltxt.textContent = t || ''; };
    const NET = ['prázdné', 'nečinné', 'stahuje', 'nic nenalezeno'];
    const watchSlow = () => {
      clearTimeout(slowT);
      slowT = setTimeout(() => {
        if (video.readyState >= 3 || video.paused && video.readyState >= 2) return;
        stage('Video se načítá dlouho… (síť: ' + (NET[video.networkState] || video.networkState) + ', připraveno: ' + video.readyState + '/4)' + (sources.some((x) => x.id === '480') && active !== '480' ? ' – zkouším 480p' : ''));
        if (sources.some((x) => x.id === '480') && active !== '480') use('480', true);
      }, 15000);
    };
    video.addEventListener('waiting', () => { load.hidden = false; stage('Načítám…'); watchSlow(); });
    video.addEventListener('loadstart', () => { stage('Připojuji se k videu…'); watchSlow(); });
    video.addEventListener('loadedmetadata', () => stage('Načítám video…'));
    ['playing', 'canplay', 'pause'].forEach((ev) => video.addEventListener(ev, () => { load.hidden = true; stage(''); clearTimeout(slowT); }));
    video.addEventListener('error', () => {
      load.hidden = true; clearTimeout(slowT);
      const me = video.error;
      if (me) pstat.textContent = 'Chyba videa ' + me.code + (me.message ? ': ' + me.message : '');
      if (current) playCache.delete(current.id); // odkaz mohl vypršet
      // Když nejde úsporná verze, zkusíme originál (a naopak).
      const other = sources.find((x) => x.id !== active);
      if (video.getAttribute('src') && other && !box.dataset.retried) { box.dataset.retried = '1'; use(other.id, true); return; }
      if (video.getAttribute('src')) pstat.textContent = 'Video se nepodařilo načíst.';
    });
    // ---- titulky ----
    const ccTrack = () => (video.textTracks && video.textTracks[0]) || null;
    const ccOn = () => { const t = ccTrack(); return !!t && t.mode === 'showing'; };
    function setCc(on) {
      const t = ccTrack(); if (!t) return;
      t.mode = on ? 'showing' : 'hidden';
      ccBtn.setAttribute('aria-pressed', String(on));
      try { localStorage.setItem('vr-cc', on ? '1' : ''); } catch (_) { /* nedostupné */ }
      flash(on ? 'Titulky zapnuté' : 'Titulky vypnuté');
    }
    ccBtn.addEventListener('click', () => setCc(!ccOn()));
    // ---- obraz v obraze ----
    pipBtn.hidden = !(document.pictureInPictureEnabled && video.requestPictureInPicture);
    async function togglePip() {
      try { if (document.pictureInPictureElement) await document.exitPictureInPicture(); else await video.requestPictureInPicture(); }
      catch (_) { toast('Obraz v obraze teď nejde zapnout.', true); }
    }
    pipBtn.addEventListener('click', togglePip);
    // ---- kino režim ----
    const setCinema = (on) => { dlg.classList.toggle('cinema', on); cinBtn.setAttribute('aria-pressed', String(on)); try { localStorage.setItem('vr-cinema', on ? '1' : ''); } catch (_) { /* nedostupné */ } };
    try { setCinema(localStorage.getItem('vr-cinema') === '1'); } catch (_) { /* nedostupné */ }
    cinBtn.addEventListener('click', () => setCinema(!dlg.classList.contains('cinema')));
    // ---- kapitola: klik skočí na začátek další ----
    chapBtn.addEventListener('click', () => { const c = chapAt(video.currentTime); const i = chapters.indexOf(c); if (chapters[i + 1]) video.currentTime = chapters[i + 1].t; });
    // ---- náhled času a kapitoly nad lištou ----
    trackEl.addEventListener('pointermove', (e) => {
      const d = duration(); if (!d) return;
      const r = trackEl.getBoundingClientRect();
      const x = Math.min(Math.max(0, e.clientX - r.left), r.width);
      const t = (x / r.width) * d;
      const c = chapAt(t);
      put(tip, dur(t), c ? el('small', { text: c.name }) : null);
      tip.style.left = Math.min(Math.max(x, 60), r.width - 60) + 'px';
      tip.hidden = false;
    });
    trackEl.addEventListener('pointerleave', () => { tip.hidden = true; });
    // ---- posun o 10 s (klávesy J/L a dvojité klepnutí) ----
    function skip(sec) {
      const d = duration() || 0;
      video.currentTime = Math.min(Math.max(0, video.currentTime + sec), d || video.currentTime + sec);
      const side = sec < 0 ? $('#vp-skipl') : $('#vp-skipr');
      side.classList.remove('on'); void side.offsetWidth; side.classList.add('on');
      setTimeout(() => side.classList.remove('on'), 450);
    }
    // ---- sekání: Auto přepne na 480p, když se video opakovaně zastaví ----
    video.addEventListener('waiting', () => {
      if (seeking || video.seeking || !video.currentTime || pick !== 'auto' || active === '480') return;
      const now = Date.now();
      stalls = stalls.filter((x) => now - x < 30000).concat(now);
      if (stalls.length >= 3 && sources.some((x) => x.id === '480')) {
        stalls = [];
        use('480', true);
        flash('Pomalý internet – přepínám na 480p');
      }
    });
    box.addEventListener('pointermove', showCtl);
    box.addEventListener('focusin', showCtl);
    box.addEventListener('keydown', (e) => {
      if (e.target.closest('.vp-menu') || e.altKey || e.ctrlKey || e.metaKey) return;
      const k = e.key;
      if (e.target === seek && (k === 'ArrowLeft' || k === 'ArrowRight')) return;
      if (e.target === vol && (k === 'ArrowUp' || k === 'ArrowDown' || k === 'ArrowLeft' || k === 'ArrowRight')) return;
      if ((k === ' ' && e.target.tagName !== 'BUTTON') || k === 'k') { e.preventDefault(); toggle(); }
      else if (k === 'ArrowRight') { e.preventDefault(); video.currentTime = Math.min(duration() || 0, video.currentTime + 5); flash('+5 s'); }
      else if (k === 'ArrowLeft') { e.preventDefault(); video.currentTime = Math.max(0, video.currentTime - 5); flash('−5 s'); }
      else if (k === 'ArrowUp') { e.preventDefault(); video.volume = Math.min(1, video.volume + 0.1); video.muted = false; }
      else if (k === 'ArrowDown') { e.preventDefault(); video.volume = Math.max(0, video.volume - 0.1); }
      else if (k === 'm') video.muted = !video.muted;
      else if (k === 'f') toggleFull();
      else if (k === 'j') skip(-10);
      else if (k === 'l') skip(10);
      else if (k === 'c' && subsUrl) setCc(!ccOn());
      else if (k === 'i' && !pipBtn.hidden) togglePip();
      else if (k === 't') setCinema(!dlg.classList.contains('cinema'));
      else if (k === 'Home') video.currentTime = 0;
      else if (k === 'End' && duration()) video.currentTime = duration() - 1;
      else if (/^[0-9]$/.test(k) && duration()) video.currentTime = (Number(k) / 10) * duration();
      else if (k === '>' || k === '<') {
        const i = SPEEDS.indexOf(video.playbackRate);
        const r = SPEEDS[Math.min(SPEEDS.length - 1, Math.max(0, (i < 0 ? 2 : i) + (k === '>' ? 1 : -1)))];
        video.playbackRate = r; video.defaultPlaybackRate = r; flash(r + '×');
      }
      else return;
      showCtl();
    });
    document.addEventListener('click', (e) => { if (!menu.hidden && !menu.contains(e.target) && e.target !== qBtn) closeMenu(); });

    return {
      async load(v) {
        const seq = ++loadSeq;
        knownDur = v.duration_s || 0;
        delete box.dataset.retried;
        stalls = [];
        video.loop = false;
        chapters = parseChapters(v.description, knownDur);
        paintChapters();
        // titulky
        [...video.querySelectorAll('track')].forEach((t) => t.remove());
        if (subsUrl) { URL.revokeObjectURL(subsUrl); subsUrl = ''; }
        ccBtn.hidden = true; ccBtn.setAttribute('aria-pressed', 'false');
        if (v.subs_path) {
          fetch(pubUrl('thumbs', v.subs_path)).then((x) => (x.ok ? x.blob() : null)).then((b) => {
            if (!b || seq !== loadSeq) return;
            subsUrl = URL.createObjectURL(new Blob([b], { type: 'text/vtt' }));
            video.append(el('track', { kind: 'subtitles', srclang: 'cs', label: 'Čeština', src: subsUrl }));
            ccBtn.hidden = false;
            let on = false; try { on = localStorage.getItem('vr-cc') === '1'; } catch (_) { /* nedostupné */ }
            setTimeout(() => { const t = ccTrack(); if (t) { t.mode = on ? 'showing' : 'hidden'; ccBtn.setAttribute('aria-pressed', String(on)); } }, 0);
          }).catch(() => {});
        }
        video.poster = v.thumb_path ? pubUrl('thumbs', v.thumb_path) : '';
        menu.hidden = true;
        if (v.storage === 'b2') {
          sources = []; load.hidden = false; stage('Získávám odkaz na video…');
          let r = null;
          try { r = await playUrls(v.id); } catch (e) { if (seq === loadSeq) { load.hidden = true; stage(''); toast('Video se nepodařilo načíst. ' + errText(e), true); } return; }
          if (seq !== loadSeq) return; // mezitím se otevřelo jiné video
          sources = [{ id: 'orig', url: r.orig, fps60: !!r.ai60 }];
          if (r.hq) { sources[0].fps60 = false; sources.unshift({ id: '1080', url: r.hq, fps60: !!r.ai60, h: r.hqH || 1080 }); }
          else sources[0].fps60 = false;
          hqPending = !!r.hqPending;
          if (r.low) sources.push({ id: '480', url: r.low });
        } else {
          sources = [{ id: 'orig', url: pubUrl('videos', v.storage_path) }];
          if (v.lowq_path) sources.push({ id: '480', url: pubUrl('videos', v.lowq_path) });
        }
        use(pick === 'auto' ? autoId() : pick, false);
        const sp = parseFloat(pref('speed', '1'));
        if (SPEEDS.includes(sp)) { video.defaultPlaybackRate = sp; video.playbackRate = sp; }
        const hh = hist.get(v.id);
        if (hh && pref('resume', '1') === '1' && hh.t > 10 && hh.t < hh.d - 10) video.addEventListener('loadedmetadata', () => { if (seq === loadSeq) video.currentTime = hh.t; }, { once: true });
        const sting = $('#vp-sting');
        const go = () => { if (seq === loadSeq && pref('autoplay', '1') === '1') video.play().catch(() => { /* prohlížeč nepovolil */ }); };
        if (pref('vintro', '1') === '1' && !reduceMotion.matches && pref('calm', '') !== '1') {
          // nové intro (stejné jako při spuštění webu) přímo v přehrávači; staré „VIDRIFT“ už ne
          const iv = document.createElement('video');
          iv.className = 'vp-intro'; iv.playsInline = true; iv.preload = 'auto';
          iv.src = (isBigScreen() || (navigator.connection && /2g|slow/.test(navigator.connection.effectiveType || ''))) ? '/media/intro-sd.mp4' : '/media/intro.mp4';
          const sk = el('button', { class: 'vp-intro-skip', type: 'button', text: 'Přeskočit ›' });
          let introDone = false;
          const finish = () => { if (introDone) return; introDone = true; clearTimeout(iguard); iv.pause(); iv.remove(); sk.remove(); go(); };
          const iguard = setTimeout(finish, 12000);
          iv.addEventListener('ended', finish); iv.addEventListener('error', finish);
          sk.addEventListener('click', (e) => { e.stopPropagation(); finish(); });
          box.append(iv, sk);
          iv.play().catch(() => { iv.muted = true; iv.play().catch(finish); });
          dlg.addEventListener('close', () => { if (!introDone) { introDone = true; clearTimeout(iguard); iv.remove(); sk.remove(); } }, { once: true });
        } else go();
        paintVol(); paintTime(); paintPlay();
        video.addEventListener('loadedmetadata', () => { if (seq === loadSeq) paintChapters(); }, { once: true });
        setTimeout(() => box.focus({ preventScroll: true }), 0);
      },
      unload() {
        loadSeq++;
        video.pause();
        video.removeAttribute('src');
        video.removeAttribute('poster');
        video.load();
        sources = []; active = null; menu.hidden = true; load.hidden = true; chapters = []; paintChapters();
        if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {});
        if (isFull()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      }
    };
  })();

  // vodoznak se každých 20 s přesune, ať nejde snadno vystřihnout
  setInterval(() => { const wm = document.getElementById('vp-wm'); if (wm) wm.dataset.pos = String(Math.floor(Math.random() * 4)); }, 20000);
  let nextList = [];
  async function fillNext(v) {
    const box = $('#pnext');
    put(box, el('h3', { class: 'disp', text: 'Další videa' }), loading());
    const { data } = await pub(sb.from('videos').select(VIDEO_COLS).eq('removed', false).eq('is_short', false).neq('id', v.id)).order('created_at', { ascending: false }).limit(80);
    if (!current || current.id !== v.id) return;
    nextList = recommend(data || [], v).slice(0, 16);
    put(box, el('h3', { class: 'disp', text: 'Další videa' }),
      nextList.length ? nextList.map((x) => el('button', { class: 'nx', type: 'button', onclick: () => openPlayer(x) },
        el('span', { class: 'nx-th', vars: colors(x.id) }, x.thumb_path ? el('img', { src: pubUrl('thumbs', x.thumb_path), alt: '', loading: 'lazy' }) : null, kindBadge(x.kind), x.duration_s ? el('span', { class: 'dur', text: dur(x.duration_s) }) : null),
        el('span', { class: 'nx-i' }, el('b', { class: 'nx-t', text: x.title }), el('span', { class: 'mu', text: (x.profiles ? x.profiles.display_name : '') + ' · ' + count(x.views) + ' zhlédnutí' }))))
        : el('div', { class: 'mu', text: 'Zatím tu nic dalšího není.' }));
  }
  video.addEventListener('ended', () => {
    if (pref('autonext', '1') !== '1' || !nextList.length || !dlg.open) return;
    const nx = nextList[0];
    pstat.textContent = 'Další video za 5 s: ' + nx.title;
    const t = setTimeout(() => { if (dlg.open && video.ended) openPlayer(nx); }, 5000);
    video.addEventListener('play', () => clearTimeout(t), { once: true });
  });
  dlg.addEventListener('contextmenu', (e) => e.preventDefault());
  async function openPlayerById(id) {
    if (!state.me) { needLogin('Pro sledování se přihlas. Je to zdarma.'); return; }
    const { data, error } = await sb.rpc('get_video', { vid: id }).select(VIDEO_COLS).maybeSingle();
    if (error || !data) { toast(error ? errText(error) : 'Video neexistuje nebo bylo odstraněno.', true); return; }
    openPlayer(data, true);
  }
  const isTvMode = () => document.documentElement.classList.contains('tv');
  /* Detail filmu na TV (jako Oneplay): velký obrázek, údaje, popis, tlačítka a podobná videa. */
  function openDetail(v) {
    const old = document.getElementById('tvdet'); if (old) old.remove();
    const ch = v.profiles || { username: '?', display_name: '?' };
    const back = document.activeElement;
    const kind = ({ film: 'Film', trailer: 'Trailer', teaser: 'Teaser' })[v.kind] || 'Video';
    const ml = el('button', { class: 'btn', type: 'button' });
    const paintMl = () => put(ml, icon(myList.has(v.id) ? 'check' : 'plus', 22), myList.has(v.id) ? 'V mém seznamu' : 'Můj seznam');
    ml.onclick = () => { const on = myList.toggle(v.id); paintMl(); toast(on ? 'Přidáno do Mého seznamu.' : 'Odebráno z Mého seznamu.'); };
    paintMl();
    const similar = el('div', { class: 'nrow-t tvdet-row' });
    const close = () => { d.classList.add('out'); setTimeout(() => { d.close(); d.remove(); if (back && back.isConnected) back.focus(); }, 220); };
    const play = el('button', { class: 'btn pri tvdet-play', type: 'button', onclick: () => { close(); setTimeout(() => openPlayer(v), 230); } }, icon('play', 24), 'Přehrát');
    const d = el('dialog', { id: 'tvdet', class: 'tvdet', 'aria-label': v.title },
      v.thumb_path ? el('img', { class: 'tvdet-bg', src: pubUrl('thumbs', v.thumb_path), alt: '', decoding: 'async' }) : null,
      el('div', { class: 'tvdet-in' },
        el('button', { class: 'btn ghost tvdet-back', type: 'button', onclick: close }, '↩ ', 'Zpět'),
        el('div', { class: 'tvdet-main' },
          el('h1', { class: 'disp tvdet-t', text: v.title }),
          el('div', { class: 'tvdet-meta' }, el('span', { text: new Date(v.created_at).getFullYear() }), v.duration_s ? el('span', { text: dur(v.duration_s) }) : null,
            el('span', { class: 'tvtag', text: kind }), CAT_NAME[v.category] ? el('span', { class: 'tvtag', text: CAT_NAME[v.category] }) : null,
            el('span', { text: '👁 ' + count(v.views) })),
          v.description ? el('p', { class: 'tvdet-d', text: v.description }) : null,
          el('div', { class: 'tvdet-who' }, el('span', { class: 'mu', text: 'Kanál ' }), nameLine(ch)),
          el('div', { class: 'tvdet-btns' }, play, ml,
            el('a', { class: 'btn', href: '#/kanal/' + ch.username, onclick: () => { d.close(); d.remove(); } }, icon('kanaly', 22), 'Kanál'))),
        el('section', { class: 'tvdet-sim' }, el('h2', { class: 'nrow-h', text: 'Podobné' }), similar)));
    d.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
    document.body.append(d);
    d.showModal();
    requestAnimationFrame(() => { d.classList.add('in'); play.focus(); });
    pub(sb.from('videos').select(VIDEO_COLS).eq('removed', false).eq('is_short', false).eq('category', v.category).neq('id', v.id))
      .order('views', { ascending: false }).limit(12)
      .then(({ data }) => { if (data && data.length) put(similar, data.map((x, i) => videoCard(x, i))); else similar.parentNode.hidden = true; });
  }

  function openPlayer(v, fromHash) {
    if (!state.me) { needLogin('Pro sledování se přihlas. Je to zdarma.'); return; }
    lastFocus = document.activeElement;
    current = v;
    $('#player-title').textContent = v.title;
    const mlb = $('#mylist');
    const paintMl = () => { const on = myList.has(v.id); mlb.classList.toggle('on', on); mlb.lastChild.textContent = on ? 'V mém seznamu' : 'Můj seznam'; mlb.firstChild.textContent = on ? '✓ ' : '+ '; };
    mlb.onclick = () => { const on = myList.toggle(v.id); paintMl(); toast(on ? 'Přidáno do Mého seznamu.' : 'Odebráno z Mého seznamu.'); };
    paintMl();
    const wm = $('#vp-wm');
    wm.textContent = ''; wm.hidden = true; // vodoznak je vypálený přímo ve videu
    fillNext(v);
    const kb = $('#vp-kind');
    kb.hidden = !KIND_LABEL[v.kind];
    kb.className = 'vp-kind k-' + v.kind;
    kb.textContent = KIND_LABEL[v.kind] || '';
    kb.classList.remove('fade'); void kb.offsetWidth; kb.classList.add('fade');
    pstat.textContent = castSupportText();
    let counted = false;
    video.onplay = () => { if (!counted) { counted = true; sb.rpc('add_view', { vid: v.id }); } };
    if (!dlg.open) dlg.showModal();
    vp.load(v);
    // Název a obrázek na zamčené obrazovce, v hodinkách a v autě přes Bluetooth
    if ('mediaSession' in navigator) {
      try {
        const ch = v.profiles || {};
        navigator.mediaSession.metadata = new MediaMetadata({
          title: v.title, artist: ch.display_name || 'VidRift', album: 'VidRift',
          artwork: v.thumb_path ? [{ src: pubUrl('thumbs', v.thumb_path), sizes: '640x360', type: 'image/jpeg' }] : [{ src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' }]
        });
        const set = (a, fn) => { try { navigator.mediaSession.setActionHandler(a, fn); } catch (_) { /* akce nepodporována */ } };
        set('play', () => video.play()); set('pause', () => video.pause());
        set('seekbackward', () => { video.currentTime = Math.max(0, video.currentTime - 10); });
        set('seekforward', () => { video.currentTime = video.currentTime + 10; });
        set('seekto', (d) => { if (d && d.seekTime != null) video.currentTime = d.seekTime; });
      } catch (_) { /* bez Media Session */ }
    }
    if (!fromHash) history.replaceState(null, '', '#/v/' + v.id);
    renderInfo(v);
  }
  function closePlayer() {
    vp.unload();
    if (dlg.open) dlg.close();
    pstat.textContent = '';
    put(pinfo);
    current = null;
    if (/^#\/v\//.test(location.hash)) history.replaceState(null, '', '#/' + (state.route === 'kanal' ? 'kanal/' + state.param : state.route));
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  $('#close').addEventListener('click', closePlayer);
  dlg.addEventListener('cancel', (e) => {
    e.preventDefault();
    const m = $('#vp-menu');
    if (!m.hidden) { m.hidden = true; $('#vp-q').focus(); return; }
    closePlayer();
  });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) closePlayer(); });

  async function renderInfo(v) {
    const ch = v.profiles || { username: '?', display_name: '?' };
    const own = state.me && state.me.id === v.owner;
    const likeBtn = el('button', { class: 'btn sm', type: 'button', 'aria-pressed': 'false' }, icon('heart', 18), el('span', { text: '…' }));
    let liked = false, likes = 0;
    const paintLike = () => {
      likeBtn.className = 'btn sm' + (liked ? ' liked' : '');
      likeBtn.setAttribute('aria-pressed', String(liked));
      likeBtn.setAttribute('aria-label', (liked ? 'Odebrat To se mi líbí' : 'To se mi líbí') + ', ' + likes);
      likeBtn.lastChild.textContent = count(likes);
    };
    likeBtn.addEventListener('click', async () => {
      if (!state.me) { needLogin('Pro lajk se přihlas.'); return; }
      likeBtn.disabled = true;
      const res = liked
        ? await sb.from('likes').delete().eq('video_id', v.id).eq('user_id', state.me.id)
        : await sb.from('likes').insert({ video_id: v.id, user_id: state.me.id });
      likeBtn.disabled = false;
      if (res.error && res.error.code !== '23505') { toast(errText(res.error), true); return; }
      liked = !liked; likes += liked ? 1 : -1; paintLike();
    });
    const comments = el('div', { class: 'comments' }, loading());
    put(pinfo, 
      v.removed ? el('div', { class: 'removed', text: 'Video skryl moderátor' + (v.removed_reason ? ': ' + v.removed_reason : '.') + ' Vidíš ho jen ty. Proti rozhodnutí se můžeš odvolat přes Nahlásit u svého kanálu.' }) : null,
      el('div', { class: 'pmeta' },
        el('a', { class: 'who', href: '#/kanal/' + ch.username, onclick: () => closePlayer() },
          avatar(ch),
          el('div', { style: 'min-width:0' }, el('div', {}, nameLine(ch)), el('div', { class: 'mu', text: count(v.views) + ' zhlédnutí · ' + ago(v.created_at) + ' · ' + (CAT_NAME[v.category] || '') }))
        ),
        likeBtn,
        el('button', { class: 'btn sm ghost', type: 'button', onclick: () => share(location.origin + '/#/v/' + v.id, v.title) }, icon('share', 18), 'Sdílet'),
        el('button', { class: 'btn sm ghost', type: 'button', title: 'Kód pro vložení videa na jiný web', onclick: async () => {
          const code = '<iframe src="' + location.origin + '/embed/?v=' + v.id + '" width="560" height="315" allow="fullscreen" title="' + String(v.title || 'VidRift video').replace(/[<>"&]/g, '') + '" frameborder="0" allowfullscreen></iframe>';
          try { await navigator.clipboard.writeText(code); toast('Kód pro vložení zkopírován – vlož ho do HTML své stránky.'); } catch (e) { toast(code); }
        } }, '</>', ' Vložit'),
        own ? el('button', { class: 'btn sm danger', type: 'button', onclick: () => deleteVideo(v) }, icon('trash', 18), 'Smazat')
          : el('button', { class: 'btn sm ghost', type: 'button', 'aria-label': 'Nahlásit video', onclick: () => report('video', v.id) }, icon('flag', 18)),
        !own && state.me && state.me.is_moderator && !v.removed ? el('button', { class: 'btn sm danger', type: 'button', text: 'Skrýt (moderátor)', onclick: () => modRemove(v) }) : null
      ),
      v.description ? el('div', { class: 'desc', text: v.description }) : null,
      comments
    );
    const [lc, mine] = await Promise.all([
      sb.from('likes').select('video_id', { count: 'exact', head: true }).eq('video_id', v.id),
      state.me ? sb.from('likes').select('video_id').eq('video_id', v.id).eq('user_id', state.me.id).maybeSingle() : Promise.resolve({ data: null })
    ]);
    if (current !== v) return;
    likes = lc.count || 0; liked = !!mine.data; paintLike();
    renderComments(v, comments);
  }
  async function renderComments(v, box) {
    const err = el('div', { class: 'err', role: 'alert' });
    const input = el('textarea', { maxlength: '1000', rows: '2', placeholder: state.me ? 'Napiš komentář…' : 'Pro komentování se přihlas', disabled: !state.me, 'aria-label': 'Komentář' });
    const list = el('div', { class: 'comments' });
    const form = el('form', { class: 'row', onsubmit: async (e) => {
      e.preventDefault();
      if (!state.me) { needLogin(); return; }
      const body = input.value.trim();
      if (!body) return;
      const { data, error } = await sb.from('comments').insert({ video_id: v.id, author: state.me.id, body }).select('id,body,created_at,author').single();
      if (error) { err.textContent = errText(error); return; }
      err.textContent = '';
      input.value = '';
      list.prepend(commentNode(data, state.me));
    } },
      el('label', { class: 'field grow' }, input),
      el('button', { class: 'btn sm', type: 'submit', text: 'Odeslat' }));
    const { data, error } = await sb.from('comments').select('id,body,created_at,author,profiles!comments_author_fkey(' + PERSON_COLS + ')').eq('video_id', v.id).order('created_at', { ascending: false }).limit(100);
    if (current !== v) return;
    put(box, el('h3', { class: 'disp', text: 'KOMENTÁŘE' + (data ? ' (' + data.length + ')' : '') }), form, err, list);
    if (error) { err.textContent = errText(error); return; }
    data.forEach((c) => list.append(commentNode(c, c.profiles || { username: '?', display_name: 'Neznámý' })));
  }
  function commentNode(c, p) {
    const mine = state.me && state.me.id === c.author;
    const node = el('div', { class: 'cm' },
      avatar(p),
      el('div', { class: 'body' },
        el('div', {}, el('b', {}, nameLine(p)), el('span', { class: 'mu', style: 'margin-left:8px;font-size:12px', text: ago(c.created_at) })),
        el('div', { class: 'txt', text: c.body })),
      state.me && (mine || state.me.is_moderator) ? el('button', { class: 'flag', type: 'button', 'aria-label': 'Smazat komentář', onclick: async () => {
        const { error } = await sb.from('comments').delete().eq('id', c.id);
        if (error) toast(errText(error), true); else node.remove();
      } }, icon('trash', 18)) : null,
      mine ? null : el('button', { class: 'flag', type: 'button', 'aria-label': 'Nahlásit komentář', onclick: () => report('comment', c.id) }, icon('flag', 18))
    );
    return node;
  }
  async function deleteVideo(v) {
    openSheet(
      el('h2', { id: 'sheet-title', class: 'disp', text: 'Smazat video?' }),
      el('p', { text: '„' + v.title + '“ se smaže i s komentáři. Vrátit to nejde.' }),
      el('div', { class: 'row' },
        el('button', { class: 'btn danger', type: 'button', text: 'Smazat natrvalo', onclick: async (e) => {
          e.currentTarget.disabled = true;
          if (v.storage === 'b2') {
            try { await b2('delete', { id: v.id }); } catch (ex) { toast(errText(ex), true); closeSheet(); return; }
          } else {
            const { error } = await sb.from('videos').delete().eq('id', v.id);
            if (error) { toast(errText(error), true); closeSheet(); return; }
            await sb.storage.from('videos').remove(v.lowq_path ? [v.storage_path, v.lowq_path] : [v.storage_path]);
          }
          if (v.thumb_path) await sb.storage.from('thumbs').remove([v.thumb_path]);
          closeSheet(); closePlayer();
          toast('Video smazáno.');
          show(false);
        } }),
        el('button', { class: 'btn ghost', type: 'button', text: 'Nechat', onclick: closeSheet }))
    );
  }
  function modRemove(v) {
    const reason = el('input', { type: 'text', maxlength: '300', placeholder: 'Důvod (uvidí ho autor)' });
    openSheet(
      el('h2', { id: 'sheet-title', class: 'disp', text: 'Skrýt video' }),
      el('p', { class: 'mu', text: 'Skryje se jen toto video, kanál zůstává.' }),
      el('label', { class: 'field' }, el('span', { text: 'Důvod' }), reason),
      el('div', { class: 'row' },
        el('button', { class: 'btn danger', type: 'button', text: 'Skrýt', onclick: async () => {
          const { error } = await sb.rpc('mod_remove_video', { vid: v.id, reason: reason.value.trim() });
          closeSheet();
          if (error) { toast(errText(error), true); return; }
          closePlayer(); toast('Video skryto.'); show(false);
        } }),
        el('button', { class: 'btn ghost', type: 'button', text: 'Zrušit', onclick: closeSheet }))
    );
  }

  const hasRemote = 'remote' in HTMLVideoElement.prototype;
  const hasAirPlay = typeof window.WebKitPlaybackTargetAvailabilityEvent !== 'undefined';
  function castSupportText() {
    if (hasRemote || hasAirPlay) return 'Na TV: telefon a televize musí být ve stejné Wi-Fi. Pak klepni na „Odeslat na TV“.';
    return 'Odeslání na televizi tento prohlížeč nepodporuje (Chromecast: Chrome/Edge, AirPlay: Safari).';
  }
  if (hasRemote) {
    video.disableRemotePlayback = false;
    castBtn.hidden = false;
    // Tlačítko necháváme vždy aktivní: hlášení dostupnosti je v Chrome nespolehlivé (na mobilu často „nedostupné“, i když TV v síti je).
    castBtn.disabled = false;
    castBtn.addEventListener('click', async () => {
      try {
        if (!video.getAttribute('src')) { pstat.textContent = 'Video se ještě načítá, zkus to za chvilku.'; return; }
        if (video.readyState < 1) await new Promise((r) => video.addEventListener('loadedmetadata', r, { once: true }));
        await video.remote.prompt();
      } catch (err) {
        const map = {
          NotFoundError: 'Nenalezeno žádné zařízení v síti.',
          NotSupportedError: 'Toto video nejde odeslat na televizi.',
          InvalidStateError: 'Video ještě není připravené.',
          NotAllowedError: 'Odeslání na televizi není povoleno.',
          AbortError: 'Výběr zařízení byl zrušen.'
        };
        pstat.textContent = map[err && err.name] || 'Odeslání se nepodařilo.';
      }
    });
    video.remote.addEventListener('connect', () => { pstat.textContent = 'Přehrává se na televizi.'; });
    video.remote.addEventListener('disconnect', () => { pstat.textContent = 'Odpojeno od televize.'; });
  }
  if (hasAirPlay) {
    video.addEventListener('webkitplaybacktargetavailabilitychanged', (e) => { airBtn.hidden = e.availability !== 'available'; });
    airBtn.addEventListener('click', () => video.webkitShowPlaybackTargetPicker());
  }

  /* ---------- směrování ---------- */
  const search = $('#q');
  function parseHash() {
    const m = location.hash.match(/^#\/([a-z]+)(?:\/([A-Za-z0-9_-]+))?/) || [];
    return { r: m[1] || '', p: m[2] || '' };
  }
  function show(first) {
    const { r, p } = parseHash();
    if (r === 'v' && p) {
      if (!current || current.id !== p) openPlayerById(p);
      if (!first) return;
    }
    const prev = state.route + '/' + state.param;
    state.route = ROUTES[r] ? r : (r === '' || r === 'v' ? 'videa' : 'nenalezeno');
    state.param = state.route === 'kanal' || state.route === 'shorts' || state.route === 'nastaveni' || state.route === 'tv' ? p : '';
    const changed = prev !== state.route + '/' + state.param;
    if (changed && !first) { state.q = ''; search.value = ''; }
    if (state.route !== 'zpravy') leaveChat();
    if (state.route !== 'shorts') leaveShorts();
    search.placeholder = ROUTES[state.route].ph;
    search.disabled = state.route === 'zpravy' || state.route === 'hry' || state.route === 'shorts' || state.route === 'editor' || state.route === 'nastaveni';
    $$('.view').forEach((v) => { v.hidden = v.id !== 'view-' + state.route; });
    const navKey = ROUTES[state.route].nav || state.route;
    $$('[data-route]').forEach((a) => {
      if (a.dataset.route === navKey) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    const more = $('#bnav-more');
    if (more) { if (['zpravy', 'kanaly', 'kanal', 'nastaveni', 'studio', 'editor'].includes(navKey)) more.setAttribute('aria-current', 'page'); else more.removeAttribute('aria-current'); }
    document.title = ROUTES[state.route].title + ' – VidRift';
    document.body.dataset.route = state.route;
    ROUTES[state.route].render($('#view-' + state.route));
    if (!first && changed) {
      setTimeout(() => { const h = $('#h-' + state.route); if (h) h.focus({ preventScroll: true }); }, 0);
      window.scrollTo({ top: 0 });
    }
  }
  window.addEventListener('hashchange', () => show(false));
  let searchT = 0;
  search.addEventListener('input', () => {
    clearTimeout(searchT);
    searchT = setTimeout(() => { state.q = search.value; ROUTES[state.route].render($('#view-' + state.route)); }, 300);
  });

  /* ---------- instalace jako aplikace (PWA) ---------- */
  const installBtn = $('#install');
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  let deferred = null;
  var deferredInstall = () => !!deferred;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; installBtn.hidden = false; });
  window.addEventListener('appinstalled', () => { deferred = null; installBtn.hidden = true; });
  if (ios && !standalone) installBtn.hidden = false;
  installBtn.addEventListener('click', async () => {
    if (deferred) {
      deferred.prompt();
      try { await deferred.userChoice; } catch (_) { /* uživatel zavřel nabídku */ }
      deferred = null;
      installBtn.hidden = true;
    } else if (ios) {
      $('#ioshint').showModal();
    }
  });
  $('#ioshint-close').addEventListener('click', () => $('#ioshint').close());

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => { /* bez offline režimu */ }); });
  }

  try { if (localStorage.getItem('vr-calm') === '1') document.documentElement.classList.add('calm'); } catch (_) { /* bez úložiště */ }
  /* ---------- zvoneček: nová videa od odebíraných kanálů a AdrrexStudia ---------- */
  let bellItems = [];
  async function loadBell() {
    const b = $('#bell');
    if (!state.me) { b.hidden = true; return; }
    b.hidden = false;
    let since = pref('bell-seen', '');
    if (!since) { since = new Date(Date.now() - 7 * 864e5).toISOString(); setPref('bell-seen', since); }
    const { data: feat } = await sb.from('profiles').select('id').eq('username', FEATURED).maybeSingle();
    const ids = [...(state.follows || [])];
    if (feat) ids.push(feat.id);
    if (!ids.length) { bellItems = []; paintBell(); return; }
    const [vq, uq] = await Promise.all([
      pub(sb.from('videos').select(VIDEO_COLS).eq('removed', false).in('owner', ids)).neq('owner', state.me.id).gt('created_at', since).order('created_at', { ascending: false }).limit(20),
      sb.from('upcoming').select('id,title,description,poster_path,release_date,trailer_id,owner,created_at,profiles!upcoming_owner_fkey(' + PERSON_COLS + ')').in('owner', ids).neq('owner', state.me.id).gt('created_at', since).limit(10)
    ]);
    bellItems = [...(vq.data || []).map((v) => ({ t: 'v', at: v.created_at, v })), ...(uq.data || []).map((u) => ({ t: 'u', at: u.created_at, u }))].sort((a, b) => (a.at < b.at ? 1 : -1));
    paintBell();
  }
  function paintBell() {
    const n = bellItems.length, b = $('#bell');
    b.querySelector('.bell-n').textContent = n > 9 ? '9+' : String(n);
    b.classList.toggle('has', n > 0);
    b.setAttribute('aria-label', n ? 'Novinky: ' + n : 'Novinky');
  }
  function openBell() {
    const items = bellItems.slice();
    setPref('bell-seen', new Date().toISOString());
    bellItems = []; paintBell();
    openSheet(
      el('h2', { id: 'sheet-title', class: 'disp', text: 'Novinky' }),
      items.length ? el('div', { class: 'slist' }, items.map((it) => it.t === 'v'
        ? el('button', { class: 'nx', type: 'button', onclick: () => { closeSheet(); openPlayer(it.v); } },
          el('span', { class: 'nx-th', vars: colors(it.v.id) }, it.v.thumb_path ? el('img', { src: pubUrl('thumbs', it.v.thumb_path), alt: '' }) : null, kindBadge(it.v.kind)),
          el('span', { class: 'nx-i' }, el('b', { class: 'nx-t', text: it.v.title }), el('span', { class: 'mu', text: (it.v.profiles ? it.v.profiles.display_name : '') + ' · ' + ago(it.v.created_at) })))
        : el('button', { class: 'nx', type: 'button', onclick: () => { closeSheet(); openUpcomingInfo(it.u); } },
          el('span', { class: 'nx-th', vars: colors(it.u.id) }, it.u.poster_path ? el('img', { src: pubUrl('thumbs', it.u.poster_path), alt: '' }) : null, el('span', { class: 'kbadge k-soon', text: 'PŘIPRAVUJEME' })),
          el('span', { class: 'nx-i' }, el('b', { class: 'nx-t', text: it.u.title }), el('span', { class: 'mu', text: (it.u.profiles ? it.u.profiles.display_name : '') + ' · ' + ago(it.u.created_at) })))))
        : el('div', { class: 'mu', text: 'Žádné novinky. Odebírej kanály a uvidíš tu jejich nová videa. 🔔' }),
      el('button', { class: 'btn ghost', type: 'button', text: 'Zavřít', onclick: closeSheet }));
  }

  /* ---------- profily diváků („Kdo se dívá?“) ---------- */
  const PCOL = ['#ff2bd6', '#00f0ff', '#f7e600', '#2dff9a', '#8a2bff', '#ff8a00', '#ff4d6d', '#3d5bff'];
  async function loadVprofs() {
    if (!state.me) { state.vprofs = []; return []; }
    const { data } = await sb.from('viewer_profiles').select('id,name,color,kids').order('created_at');
    state.vprofs = data || [];
    const cur = getVprof();
    if (cur && !state.vprofs.some((p) => p.id === cur.id)) { try { localStorage.removeItem('vr-vprof'); } catch (_) { /* bez úložiště */ } }
    paintAcctDot();
    return state.vprofs;
  }
  function paintAcctDot() {
    const v = getVprof();
    const b = $('#account');
    b.style.setProperty('--pc', v ? PCOL[v.color] : 'transparent');
    b.classList.toggle('has-vp', !!v);
    b.title = v ? v.name : '';
  }
  function setVprof(p) {
    try { if (p) localStorage.setItem('vr-vprof', JSON.stringify({ id: p.id, name: p.name, color: p.color })); else localStorage.removeItem('vr-vprof'); sessionStorage.setItem('vr-who', '1'); } catch (_) { /* bez úložiště */ }
    paintAcctDot();
    ROUTES[state.route].render($('#view-' + state.route));
  }
  const pTile = (name, color, onclick, extra) => el('button', { class: 'ptile', type: 'button', onclick },
    el('span', { class: 'pav disp', vars: { '--pc': color }, text: extra || ini(name) }), el('span', { class: 'pname', text: name }));
  function whoIsWatching() {
    if (!state.me || document.querySelector('.whoov')) return;
    const ov = el('div', { class: 'whoov', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'who-t' },
      el('h1', { id: 'who-t', class: 'disp', text: 'Kdo vstupuje do Riftu?' }),
      el('div', { class: 'ptiles' },
        pTile(state.me.display_name || state.me.username, '#00f0ff', () => { setVprof(null); ov.remove(); }),
        state.vprofs.map((p) => pTile(p.name, PCOL[p.color], () => { setVprof(p); ov.remove(); })),
        state.vprofs.length < 1 ? pTile('Přidat profil', '#2a2540', () => { ov.remove(); editVprof(); }, '+') : null),
      el('a', { class: 'btn ghost', href: '#/nastaveni/ucet', onclick: () => ov.remove(), text: 'Spravovat profily' }));
    document.body.append(ov);
  }
  function editVprof(p) {
    if (!state.me) { needLogin(); return; }
    let color = p ? p.color : (state.vprofs || []).length % 8;
    const name = el('input', { type: 'text', maxlength: '24', required: true, value: p ? p.name : '' });
    const err = el('div', { class: 'err', role: 'alert' });
    const sw = el('div', { class: 'chips' }, PCOL.map((c, i) => el('button', { class: 'pcol', type: 'button', vars: { '--pc': c }, 'aria-label': 'Barva ' + (i + 1), 'aria-pressed': String(i === color), onclick: (e) => { color = i; $$('.pcol').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget))); } })));
    openSheet(
      el('h2', { id: 'sheet-title', class: 'disp', text: p ? 'Upravit profil' : 'Nový profil' }),
      el('form', { class: 'sheet', style: 'padding:0', onsubmit: async (e) => {
        e.preventDefault();
        const row = { name: name.value.trim(), color };
        const q = p ? sb.from('viewer_profiles').update(row).eq('id', p.id) : sb.from('viewer_profiles').insert({ ...row, owner: state.me.id });
        const { error } = await q;
        if (error) { err.textContent = /too_many_profiles/.test(error.message) ? 'Na jednom účtu můžou být nejvýš 2 profily.' : errText(error); return; }
        await loadVprofs(); closeSheet(); toast('Uloženo.'); show(false);
      } },
        el('label', { class: 'field' }, el('span', { text: 'Jméno profilu' }), name),
        el('div', { class: 'field' }, el('span', { text: 'Barva' }), sw),
        err,
        el('div', { class: 'row' },
          el('button', { class: 'btn pri', type: 'submit', text: 'Uložit' }),
          p ? el('button', { class: 'btn danger', type: 'button', text: 'Smazat profil', onclick: async () => {
            await sb.from('viewer_profiles').delete().eq('id', p.id);
            const cur = getVprof(); if (cur && cur.id === p.id) setVprof(null);
            try { localStorage.removeItem('vr-history-' + p.id); } catch (_) { /* bez úložiště */ }
            await loadVprofs(); closeSheet(); toast('Profil smazán.'); show(false);
          } }) : null)),
      el('button', { class: 'btn ghost sm', type: 'button', text: 'Zrušit', onclick: closeSheet }));
  }

  /* Televize (Samsung, LG, Android/Google TV, Fire TV, Philips, Sony…) a konzole (PlayStation, Xbox, Nintendo). */
  function isBigScreen() {
    const ua = navigator.userAgent || '';
    if (/SMART-?TV|SmartTV|Tizen|Web0S|WebOS|NetCast|HbbTV|BRAVIA|Philips|NETTV|VIDAA|Hisense|AFT[A-Z]|GoogleTV|Android TV|AndroidTV|CrKey|AppleTV|Roku|; TV;|PlayStation|Xbox|Nintendo|Valve Steam Deck/i.test(ua)) return true;
    if (navigator.userAgentData && navigator.userAgentData.platform && /TV/i.test(navigator.userAgentData.platform)) return true;
    // TV krabičky (Evolveo, Mi Box, Shield, MXQ, X96…): podle názvu, nebo Android bez dotykové obrazovky na velkém displeji
    if (/EVOLVEO|MIBOX|Mi Box|SHIELD|Chromecast|STB|TVBOX|TV Box|MXQ|X96|H96|TX[369]|T95|Mecool|Ugoos|Zidoo|Formuler|Homatics|onn\. 4K|Dreamlink/i.test(ua)) return true;
    const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    const touch = (navigator.maxTouchPoints || 0) > 0 || 'ontouchstart' in window;
    if (/Android/i.test(ua) && !/Mobile/i.test(ua) && !touch && !coarse && Math.max(screen.width, screen.height) >= 960) return true;
    return false;
  }

  /* ---------- TV režim: větší písmo a ovládání šipkami (dálkový ovladač) ---------- */
  (() => {
    try { if (new URLSearchParams(location.search).get('tv') === '1') localStorage.setItem('vr-tv', '1'); } catch (_) { /* bez úložiště */ }
    // samo pozná televizi a konzoli (pokud si to uživatel v Nastavení nepřepnul ručně)
    if (pref('tv', '') === '' && isBigScreen()) { try { localStorage.setItem('vr-tv', '1'); } catch (_) { /* bez úložiště */ } }
    if (pref('tv', '0') !== '1') return;
    document.documentElement.classList.add('tv');
    { const m = document.querySelector('meta[name="viewport"]'); if (m) m.setAttribute('content', 'width=1280, viewport-fit=cover'); }
    const FOC = 'a[href],button:not([disabled]),input:not([disabled]),select,textarea,[tabindex="0"]';
    // Samsung / Android TV: tlačítko Zpět na ovladači
    document.addEventListener('keydown', (e) => {
      if (e.keyCode !== 10009 && e.key !== 'GoBack' && e.key !== 'BrowserBack') return;
      e.preventDefault();
      const d = document.querySelector('dialog[open]');
      if (d) d.close(); else if (location.hash && location.hash !== '#/videa') history.back();
    });
    document.addEventListener('keydown', (e) => {
      const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!dir) return;
      const a = document.activeElement;
      if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.closest('.vp'))) return;
      const scope = document.querySelector('dialog[open]') || document.querySelector('.gate,.whoov') || document;
      const r0 = a && a !== document.body ? a.getBoundingClientRect() : { left: 0, top: 0, width: 0, height: 0 };
      const cx = r0.left + r0.width / 2, cy = r0.top + r0.height / 2;
      let best = null, bd = Infinity;
      for (const n of scope.querySelectorAll(FOC)) {
        if (n === a || n.offsetParent === null) continue;
        const r = n.getBoundingClientRect();
        const dx = r.left + r.width / 2 - cx, dy = r.top + r.height / 2 - cy;
        if (dir[0] && Math.sign(dx) !== dir[0]) continue;
        if (dir[1] && Math.sign(dy) !== dir[1]) continue;
        const d = dir[0] ? Math.abs(dx) + Math.abs(dy) * 3 : Math.abs(dy) + Math.abs(dx) * 3;
        if (d < bd) { bd = d; best = n; }
      }
      if (best) { e.preventDefault(); best.focus({ preventScroll: true }); best.scrollIntoView({ block: dir[1] ? 'center' : 'nearest', inline: 'center', behavior: 'smooth' }); }
    });
  })();

  // tlačítko Zpět na ovladači / Androidu: nejdřív zavřít okno, pak teprve jít zpět
  window.__vrBack = () => {
    const d = document.querySelector('dialog[open]');
    if (d) { if (d.id === 'tvdet') d.dispatchEvent(new Event('cancel', { cancelable: true })); else d.close(); return true; }
    const ov = document.querySelector('.qrscan,.tvlog,.whoov');
    if (ov && ov.classList.contains('qrscan')) { const b = ov.querySelector('.qrclose'); if (b) b.click(); return true; }
    return false;
  };

  function render404(root) {
    ++renderSeq;
    put(root, el('div', { class: 'e404' },
      el('div', { class: 'e404-n disp', 'data-t': '404', 'aria-hidden': 'true', text: '404' }),
      el('h1', { id: 'h-nenalezeno', class: 'disp', tabindex: '-1', text: 'Ztratil ses v Riftu' }),
      el('p', { class: 'mu', text: 'Tahle stránka neexistuje, nebo ji pohltila trhlina v prostoru. Zkus to jinudy.' }),
      el('div', { class: 'row', style: 'justify-content:center' },
        el('a', { class: 'btn pri', href: '#/videa' }, icon('videa', 20), 'Zpět domů'),
        el('a', { class: 'btn', href: '#/hry' }, icon('hry', 20), 'Zahrát si hru'))));
  }

  /* ---------- Televize: QR kód a přihlášení z telefonu ---------- */
  function qrCanvas(text, size) {
    const q = window.qrcode(0, 'M'); q.addData(text); q.make();
    const n = q.getModuleCount(), quiet = 2, cell = Math.max(2, Math.floor(size / (n + quiet * 2)));
    const c = el('canvas', { class: 'qr', width: (n + quiet * 2) * cell, height: (n + quiet * 2) * cell, role: 'img', 'aria-label': 'QR kód' });
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#07060d';
    for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) g.fillRect((k + quiet) * cell, (r + quiet) * cell, cell, cell);
    return c;
  }
  const SITE = 'https://vidriftvideo.netlify.app';
  function tvLogin() {
    if (document.querySelector('.tvlog')) return;
    let alive = true, timer = 0;
    const qrBox = el('div', { class: 'tvlog-qr' }, loading());
    const codeEl = el('div', { class: 'tvlog-code disp' });
    const status = el('div', { class: 'mu', role: 'status', text: 'Připravuji kód…' });
    const close = () => { alive = false; clearTimeout(timer); ov.remove(); };
    const ov = el('div', { class: 'tvlog', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'tvlog-t' },
      el('div', { class: 'tvlog-card' },
        el('div', { class: 'tvlog-txt' },
          el('h1', { id: 'tvlog-t', class: 'disp', text: 'Přihlas televizi telefonem' }),
          el('ol', {},
            el('li', { text: 'Na telefonu se přihlas do VidRiftu.' }),
            el('li', { text: 'Fotoaparátem naskenuj QR kód.' }),
            el('li', { text: 'Na telefonu klepni na „Přihlásit televizi“.' })),
          el('div', { class: 'mu', text: 'Nebo na telefonu otevři vidriftvideo.netlify.app/#/tv a zadej kód:' }),
          codeEl, status,
          el('button', { class: 'btn ghost', type: 'button', text: 'Zavřít', onclick: close })),
        qrBox));
    document.body.append(ov);
    const start = async () => {
      try {
        const r = await fnCall('tv', 'start');
        if (!alive) return;
        put(qrBox, qrCanvas(SITE + '/#/tv/' + r.code, 320));
        codeEl.textContent = r.code.slice(0, 3) + ' ' + r.code.slice(3);
        status.textContent = 'Čekám na telefon… Kód platí 10 minut.';
        const until = Date.now() + r.ttl * 1000;
        const poll = async () => {
          if (!alive) return;
          if (Date.now() > until) { status.textContent = 'Kód vypršel, dělám nový…'; start(); return; }
          try {
            const p = await fnCall('tv', 'poll', { code: r.code, secret: r.secret });
            if (p.token_hash) {
              status.textContent = 'Přihlašuji…';
              const { error } = await sb.auth.verifyOtp({ token_hash: p.token_hash, type: 'magiclink' });
              if (error) throw error;
              close(); toast('Televize je přihlášená! 📺');
              return;
            }
          } catch (e) { if (/code_expired/.test(e.message)) { start(); return; } }
          timer = setTimeout(poll, 2500);
        };
        timer = setTimeout(poll, 2500);
      } catch (e) { status.textContent = 'Nepodařilo se spojit se serverem. Zkusím to znovu…'; timer = setTimeout(start, 5000); }
    };
    start();
  }
  function renderTvApprove(root) {
    ++renderSeq;
    // 2 kroky pro bezpečnost: 1) naskenovat QR z televize, 2) opsat kód, který je na ní napsaný
    let scanned = /^[A-Z0-9]{6}$/i.test(state.param || '') ? state.param.toUpperCase() : '';
    let noCamera = false;
    const input = el('input', { type: 'text', maxlength: '7', autocomplete: 'off', inputmode: 'text', placeholder: 'ABC 123', style: 'text-transform:uppercase;letter-spacing:.2em;font-size:22px;text-align:center' });
    const err = el('div', { class: 'err', role: 'alert' });
    const btn = el('button', { class: 'btn pri big', type: 'submit' }, '📺 ', 'Potvrdit a přihlásit televizi');
    const step1 = el('div', { class: 'tvstep' });
    const step2 = el('div', { class: 'tvstep' });
    const doScan = () => scanQr((c) => { scanned = c; err.textContent = ''; paint(); input.focus(); }, () => { noCamera = true; paint(); });
    const paint = () => {
      put(step1, el('b', {}, el('span', { class: 'tvnum', text: scanned ? '✓' : '1' }), ' Naskenuj QR kód na televizi'),
        scanned ? el('div', { class: 'mu', text: 'QR kód načten ✅' })
          : el('button', { class: 'btn pri big', type: 'button', onclick: doScan }, '📷 ', 'Naskenovat QR'),
        noCamera && !scanned ? el('div', { class: 'mu', text: 'Kamera nejde – stačí opsat kód níž.' }) : null);
      put(step2, el('b', {}, el('span', { class: 'tvnum', text: '2' }), ' Pro potvrzení opiš kód z televize'),
        el('label', { class: 'field' }, el('span', { class: 'sr', text: 'Kód z televize' }), input));
      step2.classList.toggle('off', !scanned && !noCamera);
      input.disabled = !scanned && !noCamera;
      btn.disabled = !scanned && !noCamera;
    };
    put(root, ...head('tv', 'Přihlásit televizi'),
      el('form', { class: 'panel spanel tvok', onsubmit: async (e) => {
        e.preventDefault(); err.textContent = '';
        const code = input.value.replace(/\s+/g, '').toUpperCase();
        if (!/^[A-Z0-9]{6}$/.test(code)) { err.textContent = 'Kód má 6 znaků (písmena a čísla).'; return; }
        if (scanned && code !== scanned) { err.textContent = 'Kód nesedí s QR kódem. Opiš přesně kód, který je na televizi.'; return; }
        btn.disabled = true;
        try {
          await fnCall('tv', 'approve', { code });
          put(root, ...head('tv', 'Přihlásit televizi'), el('div', { class: 'lockbox' }, el('div', { class: 'lock-ico', text: '✅' }), el('b', { class: 'disp', text: 'Televize je přihlášená!' }), el('div', { class: 'mu', text: 'Za pár sekund se na ní objeví tvůj účet.' })));
        } catch (ex) {
          btn.disabled = false;
          err.textContent = /code_expired/.test(ex.message) ? 'Kód vypršel nebo neexistuje. Na televizi se ukáže nový.' : /code_used/.test(ex.message) ? 'Tenhle kód už byl použitý.' : errText(ex);
        }
      } },
        el('div', { class: 'mu', text: 'Přihlásíš svůj účet na televizi, kterou máš právě před sebou. Potvrď jen, když kód vidíš na své televizi.' }),
        step1, step2, err, btn));
    paint();
    if (!scanned && state.scanTv) { state.scanTv = false; doScan(); }
  }

  /* Čtečka QR kódu z televize přímo v aplikaci (kamera telefonu). */
  let jsqrLoad = null;
  const loadJsQr = () => jsqrLoad || (jsqrLoad = new Promise((ok, bad) => { const s = document.createElement('script'); s.src = '/vendor/jsqr.js'; s.onload = () => ok(window.jsQR); s.onerror = bad; document.head.append(s); }));
  async function scanQr(onCode, onFail) {
    const fail = (msg) => { toast(msg, true); if (onFail) onFail(); };
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { fail('Tady kamera nejde. Opiš kód z televize.'); return; }
    const video = el('video', { playsinline: true, muted: true, autoplay: true, class: 'qrv' });
    const hint = el('div', { class: 'qrhint', text: 'Namiř telefon na QR kód na televizi' });
    let stream = null, alive = true, timer = 0;
    const stop = () => { alive = false; clearTimeout(timer); if (stream) stream.getTracks().forEach((t) => t.stop()); ov.remove(); };
    const ov = el('div', { class: 'qrscan', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Skenování QR kódu' },
      video, el('div', { class: 'qrframe', 'aria-hidden': 'true' }), hint,
      el('button', { class: 'btn ghost qrclose', type: 'button', text: 'Zavřít', onclick: stop }));
    document.body.append(ov);
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
    } catch (e) {
      stop();
      fail(e && e.name === 'NotAllowedError' ? 'Povol aplikaci kameru, nebo opiš kód z televize.' : 'Kameru se nepodařilo zapnout. Opiš kód z televize.');
      return;
    }
    if (!alive) { stream.getTracks().forEach((t) => t.stop()); return; }
    video.srcObject = stream;
    let detector = null;
    try { if ('BarcodeDetector' in window) detector = new window.BarcodeDetector({ formats: ['qr_code'] }); } catch (_) { detector = null; }
    let jsQR = null;
    if (!detector) { try { jsQR = await loadJsQr(); } catch (_) { stop(); fail('Čtečku QR se nepodařilo načíst. Opiš kód.'); return; } }
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const found = (text) => {
      const m = /#\/tv\/([A-Z0-9]{6})\b/i.exec(text || '') || /^\s*([A-Z0-9]{3})\s?([A-Z0-9]{3})\s*$/i.exec(text || '');
      if (!m) { hint.textContent = 'Tohle není QR z VidRiftu na televizi.'; return false; }
      const code = (m[2] ? m[1] + m[2] : m[1]).toUpperCase();
      if (navigator.vibrate) navigator.vibrate(60);
      stop();
      onCode(code);
      return true;
    };
    const tick = async () => {
      if (!alive) return;
      try {
        if (video.readyState >= 2 && video.videoWidth) {
          if (detector) {
            const r = await detector.detect(video);
            if (r && r.length && found(r[0].rawValue)) return;
          } else {
            const w = Math.min(640, video.videoWidth), h = Math.round(w * video.videoHeight / video.videoWidth);
            canvas.width = w; canvas.height = h;
            ctx.drawImage(video, 0, 0, w, h);
            const r = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' });
            if (r && found(r.data)) return;
          }
        }
      } catch (_) { /* další snímek */ }
      timer = setTimeout(tick, 180);
    };
    tick();
  }

  /* ---------- intro a uvítací obrazovka „Rift“ ---------- */
  function playIntro() {
    return new Promise((done) => {
      // intro se pouští při každém spuštění
      // „Otevření Riftu“: čára → trhlina se rozevře → logo se vynoří s glitchem → záblesk a průlet
      const burst = Array.from({ length: 34 }, (_, i) => el('i', { vars: { '--a': (i * 360 / 34) + 'deg', '--r': (120 + (i * 53) % 260) + 'px', '--c': i % 3 ? 'var(--cy)' : 'var(--mg)', '--d': (i % 5) * 30 + 'ms' } }));
      const ov = el('div', { class: 'intro intro2', role: 'presentation', 'aria-hidden': 'true' },
        el('div', { class: 'i2-line' }),
        el('div', { class: 'i2-tear' }, el('div', { class: 'i2-glow' })),
        el('div', { class: 'i2-logo disp', 'data-t': 'VIDRIFT' }, 'VID', el('b', { text: 'RIFT' })),
        el('div', { class: 'i2-burst' }, burst),
        el('div', { class: 'i2-flash' }));
      let finished = false;
      const end = () => { if (finished) return; finished = true; ov.classList.add('out'); setTimeout(() => { ov.remove(); done(); }, 450); };
      const run = () => {
        ov.classList.add('run');
        ov.addEventListener('click', end);
        document.addEventListener('keydown', end, { once: true });
        vrSound(false);
        setTimeout(end, 3300);
      };
      document.body.append(ov);
      run();
    });
  }
  function welcomeGate() {
    if (state.me) return;
    if (location.hash.startsWith('#/adrrexai')) return; // návrat z „Přihlásit přes AdrrexAI“ – formulář nesmí nic překrýt
    if (document.documentElement.classList.contains('tv')) { tvLogin(); return; }
    let ok = false;
    try { ok = localStorage.getItem('vr-terms') === '1'; } catch (_) { /* bez úložiště */ }
    const i18n = window.VR_I18N;
    const agree = el('input', { type: 'checkbox' });
    agree.checked = ok;
    const btns = [];
    const go = (fn) => () => {
      if (!agree.checked) { agreeBox.classList.add('shake'); setTimeout(() => agreeBox.classList.remove('shake'), 500); return; }
      setPref('terms', '1'); gate.classList.add('out'); setTimeout(() => gate.remove(), 600);
      if (fn) fn();
    };
    const langBtn = (code, label) => el('button', { class: 'rift-lang', type: 'button', 'aria-pressed': String(i18n && i18n.lang === code), text: label, onclick: () => { if (i18n) i18n.set(code); } });
    const agreeBox = el('label', { class: 'check rift-agree' }, agree, el('span', {}, 'Souhlasím s ', el('a', { href: '#', class: 'gate-link', text: 'podmínkami používání', onclick: (e) => { e.preventDefault(); showTerms(); } }), ' a pravidly VidRiftu.'));
    agree.addEventListener('change', () => btns.forEach((b) => b.toggleAttribute('aria-disabled', !agree.checked)));
    const dis = ok ? null : '';
    btns.push(
      el('button', { class: 'rift-btn pri', type: 'button', 'aria-disabled': dis, onclick: go(() => openAuth('login')) }, el('span', { class: 'rb-k', text: '01' }), el('span', { text: 'Přihlásit se' })),
      el('button', { class: 'rift-btn', type: 'button', 'aria-disabled': dis, onclick: go(() => openAuth('signup')) }, el('span', { class: 'rb-k', text: '02' }), el('span', { text: 'Vytvořit účet' })),
      el('button', { class: 'rift-btn', type: 'button', 'aria-disabled': dis, onclick: go(tvLogin) }, el('span', { class: 'rb-k', text: '03' }), el('span', { text: 'Jsem na televizi (QR)' })),
      el('button', { class: 'rift-btn ghost', type: 'button', 'aria-disabled': dis, onclick: go(null) }, el('span', { class: 'rb-k', text: '04' }), el('span', { text: 'Jen se rozhlédnout' })));
    const sparks = Array.from({ length: 26 }, (_, k) => el('i', { vars: { '--y': (k * 37 % 100) + '%', '--d': (k * 173 % 2600) + 'ms', '--s': (2 + k % 4) + 'px', '--dx': (k % 2 ? 1 : -1) * (80 + k * 23 % 260) + 'px', '--c': k % 3 ? 'var(--cy)' : 'var(--mg)' } }));
    const gate = el('div', { class: 'rift', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'rift-t' },
      el('div', { class: 'rift-floor', 'aria-hidden': 'true' }),
      el('div', { class: 'rift-tear', 'aria-hidden': 'true' }, el('div', { class: 'rift-core' }), el('div', { class: 'rift-sparks' }, sparks)),
      el('div', { class: 'rift-ui' },
        el('div', { class: 'rift-left' },
          el('div', { class: 'rift-kicker disp', text: '// SIGNÁL ZACHYCEN' }),
          el('h1', { id: 'rift-t', class: 'rift-logo disp', 'data-t': 'VIDRIFT' }, 'VID', el('b', { text: 'RIFT' })),
          el('p', { class: 'rift-tag', text: 'Tvoje videa. Tvoje hry. Tvůj rift.' }),
          el('ul', { class: 'rift-feats' },
            el('li', { text: '🎬 Filmy, trailery a Shorts' }), el('li', { text: '🎮 Hry, které si postavíš z bloků' }), el('li', { text: '💬 Chat podle země a tématu' }), el('li', { text: '🆓 Zdarma, od 10 let' }))),
        el('div', { class: 'rift-panel' },
          el('div', { class: 'rift-panel-h disp' }, el('span', { text: '> VSTUP DO RIFTU' }), el('span', { class: 'rift-blink', text: '_' })),
          el('div', { class: 'rift-langs' }, langBtn('cs', 'CZ'), langBtn('en', 'EN')),
          ok ? null : agreeBox,
          el('div', { class: 'rift-btns' }, btns),
          el('p', { class: 'mu rift-small', text: 'Filmy, Shorts, hry a chat jsou jen pro přihlášené.' }))));
    document.body.append(gate);
  }
  function showTerms() {
    openSheet(
      el('h2', { id: 'sheet-title', class: 'disp', text: 'Podmínky používání' }),
      el('ol', { class: 'terms' },
        el('li', { text: 'VidRift je zdarma a je pro lidi od 10 let. Kdo má méně než 15 let, potřebuje souhlas rodiče a nemůže psát do chatu.' }),
        el('li', { text: 'Nahrávej jen to, co je tvoje nebo to smíš zveřejnit.' }),
        el('li', { text: 'Nic nelegálního, žádné šikanování, žádné cizí osobní údaje.' }),
        el('li', { text: 'Porušující obsah se smaže. Nikdy se nesmaže celý kanál. Vždy dostaneš varování a můžeš se odvolat.' }),
        el('li', { text: 'Hry běží v uzavřeném okně a nemají přístup k tvému účtu.' }),
        el('li', { text: 'Datum narození nikdo jiný neuvidí. Historie sledování zůstává jen ve tvém zařízení.' })),
      el('button', { class: 'btn', type: 'button', text: 'Rozumím', onclick: closeSheet }));
  }

  /* ---------- start ---------- */
  let lastUid = undefined;
  sb.auth.onAuthStateChange((event, session) => {
    if (event === 'INITIAL_SESSION') return;
    const uid = session ? session.user.id : null;
    if (uid === lastUid && event !== 'USER_UPDATED') return;
    lastUid = uid;
    // mimo callback, aby se nezablokoval zámek relace
    setTimeout(async () => {
      await loadMe();
      ROUTES[state.route].render($('#view-' + state.route));
      if (current) renderInfo(current);
    }, 0);
  });
  /* Intro jako video (AdrrexStudio, 4,5 s). Když se nepovede přehrát, pustí se původní animované intro. */
  function playIntroVideo() {
    return new Promise((done) => {
      if (pref('intro', '1') === '0' || new URLSearchParams(location.search).get('source') === 'widget' || location.hash.startsWith('#/adrrexai')) { done(); return; }
      const slow = document.documentElement.classList.contains('tv') || (navigator.connection && /2g|3g/.test(navigator.connection.effectiveType || '')) || (navigator.deviceMemory && navigator.deviceMemory <= 2);
      const v = el('video', { class: 'intro-vid', playsinline: true, preload: 'auto', src: slow ? '/media/intro-sd.mp4' : '/media/intro.mp4' });
      const skip = el('div', { class: 'intro-skip', text: 'Klepni pro přeskočení' });
      const ov = el('div', { class: 'intro intro-v', role: 'presentation', 'aria-hidden': 'true' }, v, skip);
      let finished = false, fellBack = false;
      const end = () => { if (finished) return; finished = true; clearTimeout(guard); ov.classList.add('out'); setTimeout(() => { v.pause(); v.removeAttribute('src'); v.load(); ov.remove(); done(); }, 450); };
      const fallback = () => { if (finished || fellBack) return; fellBack = true; end(); };
      let guard = setTimeout(() => { if (v.currentTime < 0.2) end(); }, 15000);
      v.addEventListener('playing', () => { clearTimeout(guard); guard = setTimeout(end, ((v.duration || 6) + 3) * 1000); }, { once: true });
      v.addEventListener('ended', end);
      v.addEventListener('error', fallback);
      ov.addEventListener('click', () => {
        // první klepnutí u ztlumeného intra = zapnout zvuk a pustit znovu od začátku
        if (v.muted) { v.muted = false; v.currentTime = 0; v.play().catch(() => {}); skip.textContent = 'Klepni pro přeskočení'; return; }
        end();
      });
      const onKey = (e) => { if (['Enter', ' ', 'Escape', 'Backspace'].includes(e.key) || e.keyCode === 10009) { e.preventDefault(); document.removeEventListener('keydown', onKey, true); end(); } };
      document.addEventListener('keydown', onKey, true);
      document.body.append(ov);
      // se zvukem; když prohlížeč nepovolí zvuk bez klepnutí, pustí se potichu
      v.play().catch(() => { v.muted = true; skip.textContent = '🔊 Klepni pro zvuk'; v.play().catch(fallback); });
    });
  }
  const introDone = playIntroVideo();
  // otevření z widgetu: ?upload=1 (nahrát), ?search=1 (hledat); aplikace volá __vrNav bez načítání stránky znovu
  function widgetAction(params) {
    if (params.get('upload') === '1') setTimeout(() => { const b = $('#upload'); if (b) b.click(); }, 400);
    if (params.get('search') === '1') setTimeout(() => { const q = $('#q'); if (q) { q.disabled = false; q.focus(); } }, 400);
  }
  window.__vrNav = (url) => {
    try {
      const u = new URL(url);
      if (u.origin !== location.origin || u.pathname !== '/') return false;
      if (u.hash && u.hash !== location.hash) location.hash = u.hash;
      widgetAction(u.searchParams);
      return true;
    } catch (_) { return false; }
  };
  introDone.then(() => widgetAction(new URLSearchParams(location.search)));
  $('#bell').addEventListener('click', openBell);
  setInterval(() => { if (!document.hidden && state.me) loadBell().catch(() => {}); }, 5 * 60000);
  loadMe().then(loadVprofs).then(() => loadBell().catch(() => {})).finally(() => { show(true); introDone.then(() => { welcomeGate(); whoIsWatching(); }); });
})();
