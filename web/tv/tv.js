/* VidRift pro TV: Samsung (Tizen) a LG (webOS) neumí .apk – tam rovnou nabídneme webovou verzi. */
(() => {
  'use strict';
  const ua = navigator.userAgent;
  const noApk = /Tizen|Web0S|WebOS|NetCast|SMART-TV|SmartTV|Hisense|VIDAA|Roku|AppleTV|Xbox|PlayStation/i.test(ua) && !/Android/i.test(ua);
  const dl = document.getElementById('dl'), web = document.getElementById('web');
  if (noApk) {
    dl.hidden = true;
    document.getElementById('steps').hidden = true;
    document.getElementById('lead').textContent = 'Tvoje televize neinstaluje aplikace pro Android, ale VidRift v ní běží přímo v prohlížeči.';
    web.classList.add('pri');
    document.getElementById('note').textContent = 'Tip: VidRift jde mít i jako aplikaci s ikonkou – návod je níž. 👇';
    if (/Tizen/i.test(ua)) document.getElementById('samsung').classList.add('hl');
  } else {
    document.getElementById('note').textContent = 'Když se nic nestáhne, tvoje TV nemá povolené stahování. Klikni na „Spustit VidRift hned“ – funguje to i bez stažení.';
  }
  (noApk ? web : dl).focus();
  // ovládání šipkami nahoru/dolů mezi tlačítky
  const btns = () => [dl, web].filter((b) => !b.hidden);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const list = btns(), i = list.indexOf(document.activeElement);
    const n = list[Math.max(0, Math.min(list.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
    if (n) { e.preventDefault(); n.focus(); }
  });
})();
