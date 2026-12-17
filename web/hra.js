/* VidRift – přehrávač her. Hra běží v sandboxu bez přístupu k účtu, cookies ani úložišti VidRiftu. */
(() => {
  'use strict';
  const SB_URL = 'https://okcnditfcurqegbeshqc.supabase.co';
  const SB_KEY = 'sb_publishable_0eDwvgDTjx5k1V3c31M05A_UhwDZ-Xx';
  const stage = document.getElementById('stage');
  const msg = document.getElementById('msg');
  const titleEl = document.getElementById('title');
  const fail = (t) => { msg.textContent = t; titleEl.textContent = 'Hra'; };

  function mount(html, title) {
    titleEl.textContent = title;
    document.title = title + ' – VidRift';
    const f = document.createElement('iframe');
    // bez allow-same-origin: hra má vlastní „prázdný“ původ a nesáhne na data VidRiftu
    f.setAttribute('sandbox', 'allow-scripts allow-pointer-lock');
    f.setAttribute('allow', 'fullscreen; gamepad; autoplay');
    f.setAttribute('title', title);
    f.srcdoc = html;
    msg.remove();
    stage.append(f);
    f.focus();
  }

  document.getElementById('full').addEventListener('click', () => {
    const r = stage.requestFullscreen || stage.webkitRequestFullscreen;
    if (r) r.call(stage);
  });

  const q = new URLSearchParams(location.search);
  if (q.get('preview')) {
    let html = null;
    try { html = localStorage.getItem('vr-preview'); } catch (_) { /* bez úložiště */ }
    if (html) mount(html, 'Náhled hry'); else fail('Náhled nenalezen. Otevři ho znovu z editoru.');
    return;
  }
  const id = q.get('id') || '';
  if (!/^[0-9a-f-]{36}$/i.test(id)) { fail('Hra nenalezena.'); return; }
  // přihlášený hráč pošle svůj token (spuštění se počítá jen přihlášeným, 1× za 6 h)
  let tok = SB_KEY;
  try { const t = JSON.parse(localStorage.getItem('sb-okcnditfcurqegbeshqc-auth-token') || 'null'); if (t && t.access_token) tok = t.access_token; } catch (_) { /* bez přihlášení */ }
  const h = { apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY };
  fetch(SB_URL + '/rest/v1/games?select=title,path&id=eq.' + id, { headers: h })
    .then((r) => r.json())
    .then(async (rows) => {
      const g = Array.isArray(rows) && rows[0];
      if (!g) { fail('Hra neexistuje nebo byla odstraněna.'); return; }
      const res = await fetch(SB_URL + '/storage/v1/object/public/games/' + g.path.split('/').map(encodeURIComponent).join('/'));
      if (!res.ok) { fail('Hru se nepodařilo načíst.'); return; }
      mount(await res.text(), g.title);
      fetch(SB_URL + '/rest/v1/rpc/add_play', { method: 'POST', headers: { ...h, Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ gid: id }) }).catch(() => {});
    })
    .catch(() => fail('Nepodařilo se spojit se serverem. Zkontroluj internet.'));
})();
