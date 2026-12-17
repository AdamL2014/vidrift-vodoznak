/* Starší prohlížeče (Android 9, TV krabičky): doplnění chybějících funkcí */
(function () {
  if (!Object.fromEntries) Object.fromEntries = function (it) { var o = {}; Array.from(it).forEach(function (p) { o[p[0]] = p[1]; }); return o; };
  if (!Array.prototype.flat) Object.defineProperty(Array.prototype, 'flat', { configurable: true, writable: true, value: function (d) { d = d === undefined ? 1 : Number(d); return d < 1 ? Array.prototype.slice.call(this) : Array.prototype.reduce.call(this, function (a, x) { return a.concat(Array.isArray(x) ? x.flat(d - 1) : x); }, []); } });
  if (typeof globalThis === 'undefined') window.globalThis = window;
})();
/* VidRift – přepínač jazyka CZ / EN. Aplikace je psaná česky; v angličtině se texty na stránce překládají podle slovníku. */
/* TV a konzole: rozložení jako na PC, zmenšené/zvětšené na velikost obrazovky (nastaví se hned, ať nic neproblikne) */
(function () {
  var tv = false;
  try { tv = localStorage.getItem('vr-tv') === '1'; } catch (_) { /* bez úložiště */ }
  if (!tv) return;
  document.documentElement.classList.add('tv');
  var m = document.querySelector('meta[name="viewport"]');
  if (m) m.setAttribute('content', 'width=1280, viewport-fit=cover');
})();
(() => {
  'use strict';
  let lang = 'en';
  try { lang = localStorage.getItem('vr-lang') || 'en'; } catch (_) { /* bez úložiště: angličtina */ }
  if (lang !== 'cs' && lang !== 'en') lang = 'en';
  document.documentElement.lang = lang;

  const D = {
    'Zadej kód z obrazovky TV': 'Enter the code shown on your TV',
    'Aktualizace aplikace': 'App update',
    'Naskenovat QR z televize': 'Scan the QR code on your TV', 'nebo opiš kód:': 'or type the code:', 'Naskenuj QR kód z televize': 'Scan the QR code on your TV',
    'Namiř telefon na QR kód na televizi': 'Point your phone at the QR code on the TV', 'Tohle není QR z VidRiftu na televizi.': 'This is not a VidRift TV QR code.',
    'Potvrdit a přihlásit televizi': 'Confirm and sign in TV', ' Naskenuj QR kód na televizi': ' Scan the QR code on the TV', 'QR kód načten ✅': 'QR code scanned ✅',
    'Naskenovat QR': 'Scan QR', 'Kamera nejde – stačí opsat kód níž.': 'Camera unavailable – just type the code below.', ' Pro potvrzení opiš kód z televize': ' To confirm, type the code shown on the TV',
    'Kód nesedí s QR kódem. Opiš přesně kód, který je na televizi.': 'The code does not match the QR code. Type exactly the code shown on the TV.',
    '🔄 AKTUALIZACE APLIKACE': '🔄 APP UPDATES', 'Verze aplikace: ': 'App version: ', 'Zkontrolovat aktualizace': 'Check for updates',
    'Aplikace hledá novou verzi sama při každém otevření a na telefonu pošle oznámení.': 'The app checks for a new version every time it opens and sends a notification on your phone.',
    'Klepni pro přeskočení': 'Tap to skip', 'Intro při spuštění.': 'Intro on startup.', 'Video s logem VidRiftu.': 'Video with the VidRift logo.',
    'Více': 'More', 'Nahrát video': 'Upload video', 'Video, film nebo Short': 'Video, film or Short', 'Chat s ostatními': 'Chat with others',
    'Tvůrci na VidRiftu': 'Creators on VidRift', 'Tvoje videa a koncepty': 'Your videos and drafts', 'Účet, přehrávání, aplikace': 'Account, playback, apps',
    'Nainstalovat': 'Install', 'VidRift jako aplikace': 'VidRift as an app', 'Seznam': 'My list', 'V seznamu': 'In my list', 'Trailer': 'Trailer', 'Více info': 'More info',
    'Návod: Samsung TV jako aplikace': 'Guide: Samsung TV app',
    "Novinky": "Notifications",
    "Žádné novinky. Odebírej kanály a uvidíš tu jejich nová videa. 🔔": "No news. Subscribe to channels to see their new videos here. 🔔",
    "Náhled videa při najetí myší.": "Video preview on hover.",
    "Na počítači se po chvilce pustí tichá ukázka.": "On a computer a silent preview plays after a moment.",
    "Můj seznam": "My List",
    "V mém seznamu": "In My List",
    "Přidáno do Mého seznamu.": "Added to My List.",
    "Odebráno z Mého seznamu.": "Removed from My List.",
    "Filmy, trailery a videa od lidí z VidRiftu.": "Movies, trailers and videos from VidRift people.",
    "Předchozí": "Previous",
    "Další": "Next",
    "Doporučené": "Featured",
    "1) Na televizi otevři prohlížeč a jdi na adresu:": "1) On your TV open the browser and go to:",
    "Klikni na „Stáhnout VidRift do TV“, nainstaluj a otevři. Samsung a LG spustí VidRift rovnou v prohlížeči. Když tvoje TV nemá prohlížeč, pošli video z telefonu tlačítkem „Odeslat na TV“.": "Click “Download VidRift to TV”, install and open it. Samsung and LG run VidRift right in the browser. If your TV has no browser, send videos from your phone with “Cast to TV”.",
    "Naskenuj telefonem = stáhne se aplikace do mobilu": "Scan with your phone = get the app on your phone",
    "Stránka nenalezena": "Page not found",
    "Ztratil ses v Riftu": "Lost in the Rift",
    "Tahle stránka neexistuje, nebo ji pohltila trhlina v prostoru. Zkus to jinudy.": "This page does not exist, or a rift in space swallowed it. Try another way.",
    "Zpět domů": "Back home",
    "Zahrát si hru": "Play a game",
    "Kdo vstupuje do Riftu?": "Who is entering the Rift?",
    "Na jednom účtu můžou být nejvýš 2 profily.": "An account can have at most 2 profiles.",
    "Na jednom účtu můžou být 2 profily: tvůj hlavní a jeden další. Každý má vlastní historii a doporučení.": "An account can have 2 profiles: your main one and one more. Each has its own history and recommendations.",
    "Přihlásit televizi": "Sign in TV",
    "Přihlas televizi telefonem": "Sign in your TV with your phone",
    "Na telefonu se přihlas do VidRiftu.": "Sign in to VidRift on your phone.",
    "Fotoaparátem naskenuj QR kód.": "Scan the QR code with your camera.",
    "Na telefonu klepni na „Přihlásit televizi“.": "Tap “Sign in TV” on your phone.",
    "Nebo na telefonu otevři vidriftvideo.netlify.app/#/tv a zadej kód:": "Or open vidriftvideo.netlify.app/#/tv on your phone and enter the code:",
    "Připravuji kód…": "Preparing code…",
    "Čekám na telefon… Kód platí 10 minut.": "Waiting for your phone… The code is valid for 10 minutes.",
    "Kód vypršel, dělám nový…": "Code expired, making a new one…",
    "Přihlašuji…": "Signing in…",
    "Televize je přihlášená! 📺": "TV signed in! 📺",
    "Televize je přihlášená!": "TV signed in!",
    "Za pár sekund se na ní objeví tvůj účet.": "Your account will appear on it in a few seconds.",
    "Kód z televize": "Code from TV",
    "Kód má 6 znaků.": "The code has 6 characters.",
    "Kód vypršel nebo neexistuje. Na televizi se ukáže nový.": "The code expired or does not exist. A new one will appear on the TV.",
    "Tenhle kód už byl použitý.": "This code was already used.",
    "Přihlásíš svůj účet na televizi, kterou máš právě před sebou. Potvrď jen, když kód vidíš na své televizi.": "You will sign your account in on the TV in front of you. Only confirm if you see the code on your own TV.",
    "// SIGNÁL ZACHYCEN": "// SIGNAL ACQUIRED",
    "Tvoje videa. Tvoje hry. Tvůj rift.": "Your videos. Your games. Your rift.",
    "🎬 Filmy, trailery a Shorts": "🎬 Movies, trailers and Shorts",
    "🎮 Hry, které si postavíš z bloků": "🎮 Games you build from blocks",
    "💬 Chat podle země a tématu": "💬 Chat by country and topic",
    "🆓 Zdarma, od 10 let": "🆓 Free, ages 10+",
    "> VSTUP DO RIFTU": "> ENTER THE RIFT",
    "Jsem na televizi (QR)": "I’m on a TV (QR)",
    "Filmy, Shorts, hry a chat jsou jen pro přihlášené.": "Movies, Shorts, games and chat are for signed-in users.",
    "Naskenuj telefonem = stáhne se aplikace": "Scan with your phone = download the app",
    "1) Stáhni aplikaci do televize (Android TV / Google TV)": "1) Get the app on your TV (Android TV / Google TV)",
    "Na televizi si z Google Play nainstaluj aplikaci „Downloader“.": "On your TV, install the “Downloader” app from Google Play.",
    "V Downloaderu napiš adresu ": "In Downloader type the address ",
    "Potvrď instalaci. VidRift se objeví mezi aplikacemi na TV.": "Confirm the install. VidRift appears among your TV apps.",
    "2) Přihlas televizi telefonem": "2) Sign in the TV with your phone",
    "Na televizi se ukáže QR kód. Naskenuješ ho telefonem, na kterém jsi přihlášený, a je to. Žádné psaní hesla ovladačem.": "A QR code appears on the TV. Scan it with your signed-in phone and you’re done. No typing passwords with a remote.",
    "Přihlásit tuto televizi přes QR": "Sign in this TV with QR",
    "Mám kód z televize": "I have a code from a TV",
    "Přidávám vodoznak… 0 %": "Adding watermark… 0 %",
    'Více informací': 'More info', 'Připravovaný film': 'Upcoming movie',
    'Upravit připravovaný film': 'Edit upcoming movie', 'Uložit změny': 'Save changes', 'Upravit': 'Edit', 'Upravit video': 'Edit video', 'Spustit VidRift': 'Start VidRift', 'Plakát je nahraný. Vyber nový, jestli ho chceš změnit.': 'Poster uploaded. Choose a new one to change it.',
    'Celý kanál': 'Full channel',
    "Doporučeno pro tebe": "Recommended for you",
    "Další videa": "Up next",
    "Zatím tu nic dalšího není.": "Nothing else yet.",
    "Kdo se dívá?": "Who’s watching?",
    "Spravovat profily": "Manage profiles",
    "Přidat profil": "Add profile",
    "Nový profil": "New profile",
    "Upravit profil": "Edit profile",
    "Jméno profilu": "Profile name",
    "Barva": "Colour",
    "Smazat profil": "Delete profile",
    "Profil smazán.": "Profile deleted.",
    "Můžeš mít nejvýš 5 profilů.": "You can have up to 5 profiles.",
    "Účet a profily": "Account & profiles",
    "Přehrávání": "Playback",
    "Doporučení a historie": "Recommendations & history",
    "Stáhnout a zařízení": "Download & devices",
    "Vzhled a jazyk": "Look & language",
    "O VidRiftu": "About VidRift",
    "PROFILY": "PROFILES",
    "Až 5 profilů na jednom účtu, jako na Netflixu. Každý profil má vlastní historii a doporučení.": "Up to 5 profiles per account, like Netflix. Each has its own history and recommendations.",
    "Přepnout profil": "Switch profile",
    "Klikni na profil a upravíš ho.": "Click a profile to edit it.",
    "Automaticky pustit další video.": "Autoplay next video.",
    "Po skončení za 5 sekund.": "5 seconds after the end.",
    "INTRO A ZVUK": "INTRO & SOUND",
    "Intro před každým videem.": "Intro before every video.",
    "Krátké logo VidRift se zvukem.": "Short VidRift logo with sound.",
    "Intro při spuštění aplikace.": "Intro when the app starts.",
    "Velká animace VidRift.": "Big VidRift animation.",
    "Zvuk intra.": "Intro sound.",
    "🔊 Přehrát zvuk": "🔊 Play sound",
    "ALGORITMUS": "ALGORITHM",
    "Doporučovat podle toho, co sleduju.": "Recommend based on what I watch.",
    "Řada „Doporučeno pro tebe“ a „Další videa“ v přehrávači.": "The “Recommended for you” row and “Up next” in the player.",
    "Jak to funguje: víc ukazuje kategorie a kanály, které sleduješ, oblíbená a nová videa. Dokoukaná videa jdou dolů. Všechno se počítá jen ve tvém zařízení.": "How it works: it shows more of the categories and channels you watch, plus popular and new videos. Finished videos go down. Everything is computed on your device.",
    "Jen v tomto zařízení a jen pro aktuální profil.": "Only on this device and only for the current profile.",
    "Odebrat z historie": "Remove from history",
    "📱 MOBIL (ANDROID)": "📱 PHONE (ANDROID)",
    "Stáhni si VidRift jako aplikaci (.apk). Po stažení ji otevři a povol instalaci z tohoto zdroje.": "Download VidRift as an app (.apk). Open it after downloading and allow installs from this source.",
    "Stáhnout VidRift.apk": "Download VidRift.apk",
    "📲 IPHONE A POČÍTAČ": "📲 IPHONE & COMPUTER",
    "Nainstaluj VidRift přímo z prohlížeče. Otevře se v okně jako aplikace.": "Install VidRift straight from the browser. It opens in its own window.",
    "Nainstalovat aplikaci": "Install app",
    "📺 TELEVIZE": "📺 TV",
    "Nejjednodušší: pusť video v telefonu a klepni na „Odeslat na TV“ (Chromecast / Google TV, stejná Wi-Fi).": "Easiest: play a video on your phone and tap “Cast to TV” (Chromecast / Google TV, same Wi-Fi).",
    "Android TV / Google TV: aplikaci VidRift.apk nainstaluješ i do televize (přes aplikaci „Downloader“). Nebo otevři v prohlížeči televize adresu vidriftvideo.netlify.app/?tv=1.": "Android TV / Google TV: you can install VidRift.apk on the TV too (with the “Downloader” app). Or open vidriftvideo.netlify.app/?tv=1 in the TV browser.",
    "TV režim na tomto zařízení.": "TV mode on this device.",
    "Větší písmo a ovládání šipkami na dálkovém ovladači.": "Bigger text and arrow-key navigation for the remote.",
    "VZHLED": "LOOK",
    "Klidný režim.": "Calm mode.",
    "Videa chrání vodoznak a odkazy, které po pár hodinách přestanou fungovat.": "Videos are protected by a watermark and links that expire after a few hours.",
    "Zpět na VidRift": "Back to VidRift",
    'Videa': 'Videos', 'Hry': 'Games', 'Kanály': 'Channels', 'Kanál': 'Channel', 'Zprávy': 'Chat', 'Domů': 'Home', 'Studio': 'Studio',
    'Nastavení': 'Settings', 'VidRift Studio': 'VidRift Studio', 'Můj kanál': 'My channel', 'Odhlásit se': 'Sign out', 'Odhlášeno.': 'Signed out.',
    'Hledat': 'Search', 'Hledat…': 'Search…', 'Hledat videa…': 'Search videos…', 'Hledat kanály…': 'Search channels…', 'Hledat hry…': 'Search games…',
    'Hledat ve svých videích…': 'Search your videos…', 'Hledání vypnuto': 'Search off', 'Nainstalovat': 'Install', 'Nahrát video': 'Upload video',
    'Přihlásit': 'Sign in', 'Přihlásit se': 'Sign in', 'Přihlášení': 'Sign in', 'Vytvořit účet': 'Create account', 'Nový účet': 'New account',
    'FÉROVÁ PRAVIDLA': 'FAIR RULES', 'Smaže se jen porušující video, nikdy celý kanál. Vždy varování a právo na odvolání.': 'Only the violating video is removed, never a whole channel. Always a warning and the right to appeal.',
    'Vše': 'All', 'Hudba': 'Music', 'Tvorba': 'Creative', 'Zábava': 'Fun', 'Vzdělávání': 'Learning', 'Kategorie': 'Category', 'Typ': 'Type',
    'Nejnovější': 'New releases', 'Filmy': 'Movies', 'Trailery a teasery': 'Trailers & teasers', 'Připravujeme': 'Coming soon', 'PŘIPRAVUJEME': 'COMING SOON',
    'Top 10 na VidRiftu': 'Top 10 on VidRift', 'Pokračovat ve sledování': 'Continue watching', 'NOVĚ NA VIDRIFTU': 'NEW ON VIDRIFT',
    'FILM': 'MOVIE', 'OFICIÁLNÍ TRAILER': 'OFFICIAL TRAILER', 'TEASER': 'TEASER', 'Již brzy': 'Coming soon',
    'Video': 'Video', 'Celý film': 'Full movie', 'Trailer (oficiální)': 'Trailer (official)', 'Teaser': 'Teaser',
    'Nejnovější videa od lidí z VidRiftu. Žádný algoritmus, prostě podle času.': 'The latest videos from VidRift people. No algorithm, just by time.',
    'Všechny kanály na VidRiftu. Každý účet je zároveň kanál.': 'All channels on VidRift. Every account is also a channel.',
    'Přehrát': 'Play', 'Přehrát trailer': 'Play trailer', 'Zavřít': 'Close', 'Odeslat na TV': 'Cast to TV', 'Sdílet': 'Share', 'To se mi líbí': 'Like',
    'Odebrat To se mi líbí': 'Unlike', 'Nahlásit': 'Report', 'Smazat': 'Delete', 'Zrušit': 'Cancel', 'Uložit': 'Save', 'Uloženo.': 'Saved.',
    'Rozumím': 'Got it', 'Odeslat': 'Send', 'Komentáře': 'Comments', 'KOMENTÁŘE': 'COMMENTS', 'Zpráva': 'Message', 'Normální': 'Normal',
    'Originál': 'Original', 'Jen originál': 'Original only', 'Originál + 480p': 'Original + 480p', '480p · šetří data': '480p · saves data',
    'Název': 'Title', 'Popis': 'Description', 'Zveřejnit video': 'Publish video', 'Klepni a vyber video': 'Tap to choose a video',
    'Nahrávám… nezavírej stránku.': 'Uploading… keep this page open.', 'Dokončuji…': 'Finishing…', 'Připravuji nahrání…': 'Preparing upload…',
    'MP4 (nejlepší), WebM nebo MOV. Větší než 720p se samo zmenší na 720p.': 'MP4 (best), WebM or MOV. Bigger than 720p is shrunk to 720p.',
    'Svislé video do 3 minut.': 'Vertical video up to 3 minutes.', 'Je to Short.': 'It is a Short.', 'Je to Short. ': 'It is a Short. ',
    'Nahráním potvrzuješ, že video je tvoje nebo ho smíš zveřejnit a neporušuje zákon.': 'By uploading you confirm the video is yours or you may publish it and it is legal.',
    'Přidat připravovaný film (zatím bez videa)': 'Add an upcoming movie (no video yet)', 'Připravovaný film': 'Upcoming movie',
    'Název filmu': 'Movie title', 'O čem film bude': 'What the movie is about', 'Datum premiéry (nepovinné)': 'Release date (optional)', 'Vybrat plakát': 'Choose poster',
    'Plakát: JPG, PNG nebo WebP, nejvýš 2 MB. Nejlépe na výšku (2 : 3).': 'Poster: JPG, PNG or WebP, max 2 MB. Portrait works best (2:3).',
    'Trailer nebo teaser (nahraj ho nejdřív jako video typu Trailer)': 'Trailer or teaser (upload it first as a Trailer video)', '— bez traileru —': '— no trailer —',
    'Přidat do Připravujeme': 'Add to Coming soon', 'Film je v sekci Připravujeme! 🎬': 'The movie is in Coming soon! 🎬', 'Smazáno.': 'Deleted.',
    'Přihlas se a můžeš pokračovat': 'Sign in to continue', 'Filmy, videa, Shorts, chat a hry jsou jen pro přihlášené. Je to zdarma.': 'Movies, videos, Shorts, chat and games are for signed-in users. It is free.',
    'Pro sledování se přihlas. Je to zdarma.': 'Sign in to watch. It is free.', 'Nejdřív se přihlas.': 'Please sign in first.',
    'Vítej na VidRiftu': 'Welcome to VidRift', 'Filmy, videa, Shorts, hry a chat. Zdarma, od 10 let.': 'Movies, videos, Shorts, games and chat. Free, ages 10+.',
    'Souhlasím s ': 'I accept the ', 'podmínkami používání': 'Terms of Use', ' a pravidly VidRiftu.': ' and the VidRift rules.', 'Jen se rozhlédnout': 'Just browse',
    'Na filmy, Shorts, hry a chat se musíš přihlásit.': 'You need to sign in for movies, Shorts, games and chat.', 'Podmínky používání': 'Terms of Use',
    'VidRift je zdarma a je pro lidi od 10 let. Kdo má méně než 15 let, potřebuje souhlas rodiče a nemůže psát do chatu.': 'VidRift is free and for people aged 10+. Under 15 you need a parent’s consent and cannot write in chat.',
    'Nahrávej jen to, co je tvoje nebo to smíš zveřejnit.': 'Only upload what is yours or what you are allowed to publish.',
    'Nic nelegálního, žádné šikanování, žádné cizí osobní údaje.': 'Nothing illegal, no bullying, no other people’s personal data.',
    'Porušující obsah se smaže. Nikdy se nesmaže celý kanál. Vždy dostaneš varování a můžeš se odvolat.': 'Violating content is removed. A whole channel is never removed. You always get a warning and can appeal.',
    'Hry běží v uzavřeném okně a nemají přístup k tvému účtu.': 'Games run in a sealed window and cannot access your account.',
    'Datum narození nikdo jiný neuvidí. Historie sledování zůstává jen ve tvém zařízení.': 'Nobody else sees your birth date. Watch history stays on your device only.',
    'JAZYK / LANGUAGE': 'LANGUAGE / JAZYK', 'Jazyk aplikace': 'App language', 'APLIKACE': 'APP', 'ÚČET': 'ACCOUNT', 'PŘEHRÁVÁNÍ': 'PLAYBACK', 'O VIDRIFTU': 'ABOUT VIDRIFT',
    'AUTOMATICKÉ PŘEHRÁVÁNÍ': 'AUTOPLAY', 'HISTORIE SLEDOVÁNÍ': 'WATCH HISTORY', 'Úvodní intro.': 'Startup intro.', 'Animace VidRift při spuštění.': 'VidRift animation on launch.',
    'Spustit video hned po otevření.': 'Start videos right away.', 'Jako na YouTube.': 'Like on YouTube.', 'Pokračovat, kde jsem skončil.': 'Resume where I left off.',
    'Video naskočí tam, kde jsi přestal.': 'The video jumps to where you stopped.', 'Výchozí rychlost přehrávání': 'Default playback speed',
    'Ukládat historii.': 'Save history.', 'Jen v tomto zařízení. Díky ní funguje řada „Pokračovat ve sledování“.': 'This device only. It powers the “Continue watching” row.',
    'Historie je prázdná.': 'History is empty.', 'Vymazat historii': 'Clear history', 'Historie vymazána.': 'History cleared.',
    'Stáhnout aplikaci': 'Get the app', 'Nainstaluj si VidRift na plochu telefonu nebo počítače. Otevře se v okně jako aplikace, bez lišty prohlížeče.': 'Install VidRift on your phone or computer. It opens in its own window like an app.',
    '✅ VidRift máš nainstalovaný jako aplikaci.': '✅ VidRift is installed as an app.', 'Kvalita videa': 'Video quality', 'Automaticky (podle internetu)': 'Auto (based on connection)',
    'Vždy nejlepší kvalita': 'Always best quality', 'Šetřit data (480p)': 'Save data (480p)', 'Uloženo. Platí od dalšího videa.': 'Saved. Applies from the next video.',
    'Klidný režim. ': 'Calm mode. ', 'Vypne blikání a pohyblivé efekty.': 'Turns off flicker and motion effects.', 'Registrovat': 'Sign up',
    'VidRift je zdarma, od 10 let. Smaže se jen porušující obsah, nikdy celý kanál. Vždy varování a právo na odvolání.': 'VidRift is free, ages 10+. Only violating content is removed, never a whole channel. Always a warning and the right to appeal.',
    'Na TV: telefon a televize ve stejné Wi-Fi → v přehrávači „Odeslat na TV“.': 'To TV: phone and TV on the same Wi-Fi → “Cast to TV” in the player.',
    'Na TV: telefon a televize musí být ve stejné Wi-Fi. Pak klepni na „Odeslat na TV“.': 'To TV: phone and TV must be on the same Wi-Fi. Then tap “Cast to TV”.',
    '💬 Chat: odemčený.': '💬 Chat: unlocked.', '🔒 Chat: psát můžeš od 15 let. Číst můžeš už teď.': '🔒 Chat: you can write from age 15. You can read now.',
    '🔒 Psát do chatu jde od 15 let. Číst můžeš.': '🔒 Writing in chat is 15+. You can read.', 'Chat je od 15 let. 🔒': 'Chat is 15+. 🔒',
    'Datum narození': 'Date of birth', 'VidRift je od 10 let. Datum neuvidí nikdo jiný.': 'VidRift is for ages 10+. Nobody else sees the date.',
    'E-mail rodiče (pod 15 let povinný)': 'Parent’s e-mail (required under 15)', 'Je ti méně než 15 let, proto musí s účtem souhlasit rodič. Chat bude zamčený do 15 let.': 'You are under 15, so a parent must agree. Chat stays locked until 15.',
    'Heslo (aspoň 8 znaků)': 'Password (at least 8 characters)', 'Jméno kanálu (adresa)': 'Channel name (address)', 'Zobrazované jméno': 'Display name',
    'Bude v adrese kanálu jako @jmeno. Jen a–z, 0–9 a _.': 'Shown in your channel address as @name. Only a–z, 0–9 and _.',
    'Souhlasím s pravidly: nic nelegálního, žádné cizí osobní údaje, žádné šikanování. Porušující obsah se smaže.': 'I accept the rules: nothing illegal, no personal data of others, no bullying. Violating content is removed.',
    'Vítej zpátky! 👋': 'Welcome back! 👋', 'Účet je hotový. Vítej na VidRiftu! 🎉': 'Your account is ready. Welcome to VidRift! 🎉', 'Špatný e-mail nebo heslo.': 'Wrong e-mail or password.',
    'Potvrď e-mail': 'Confirm your e-mail', 'Shorts': 'Shorts', 'Music': 'Music', 'Hry od lidí z VidRiftu. Nahraj vlastní .html hru, nebo si ji poskládej z bloků.': 'Games by VidRift people. Upload your own .html game or build one from blocks.',
    'Nahrát hru (.html)': 'Upload game (.html)', 'Vytvořit hru z bloků': 'Build a game from blocks', 'Nahrát hru': 'Upload game', 'Zveřejnit hru': 'Publish game',
    'Editor her': 'Game editor', 'Vyzkoušet': 'Try it', 'Vymazat vše': 'Clear all', 'ZVEŘEJNIT': 'PUBLISH', 'Název hry': 'Game title', 'Zveřejnit na VidRift': 'Publish on VidRift',
    'Guma': 'Eraser', 'Zem': 'Ground', 'Cihla': 'Brick', 'Mince': 'Coin', 'Nepřítel': 'Enemy', 'Bodáky': 'Spikes', 'Start': 'Start', 'Cíl': 'Goal', 'Z bloků': 'Blocks',
    'Vyber blok a klikej do plochy. Potřebuješ Start ▶ a Cíl ★. Ovládání hry: šipky / A D, skok mezerník nebo W.': 'Pick a block and click the grid. You need Start ▶ and Goal ★. Controls: arrows / A D, jump with Space or W.',
    'Zatím tu nic není': 'Nothing here yet', 'Zatím žádné hry': 'No games yet', 'Zatím žádné kanály': 'No channels yet', 'Zatím žádná videa': 'No videos yet',
    'Nic nenalezeno': 'Nothing found', 'Zkus jiný filtr nebo hledání.': 'Try another filter or search.', 'Buď první, kdo na VidRift nahraje video!': 'Be the first to upload a video to VidRift!',
    'Nejsi přihlášený': 'You are not signed in', 'Studio je místo pro správu tvého kanálu. Přihlas se.': 'Studio is where you manage your channel. Sign in.',
    'Výběr místnosti': 'Choose a room', 'Lidé v místnosti': 'People in the room', 'Napiš zprávu do místnosti…': 'Write a message…', 'Pro psaní se přihlas': 'Sign in to write',
    'Veřejné místnosti podle země a tématu. Žádné soukromé zprávy, píšeš s lidmi v místnosti.': 'Public rooms by country and topic. No private messages, you chat with people in the room.',
    'Doporučené video': 'Featured', 'Posunout doleva': 'Scroll left', 'Posunout doprava': 'Scroll right', 'Načítám': 'Loading', 'Načítám…': 'Loading…',
    'Video se ještě načítá, zkus to za chvilku.': 'The video is still loading, try again in a moment.', 'Přehrává se na televizi.': 'Playing on TV.',
    'Nenalezeno žádné zařízení v síti.': 'No device found on the network.', 'Odeslání se nepodařilo.': 'Casting failed.', 'Výběr zařízení byl zrušen.': 'Device selection cancelled.',
    'Video neexistuje nebo bylo odstraněno.': 'The video does not exist or was removed.', 'Nepodařilo se spojit se serverem. Zkontroluj internet.': 'Could not reach the server. Check your internet.',
    'Něco se pokazilo': 'Something went wrong', 'Odkaz zkopírován.': 'Link copied.', 'Nahlášeno. Díky! 🛡️': 'Reported. Thanks! 🛡️'
  };
  for (const k of Object.keys(D)) { const t = k.trim(); if (t !== k && D[t] == null) D[t] = D[k].trim(); }
  const P = [
    [/^před (\d+) (týdny|týdnem)$/, (m, n) => n + ' weeks ago'], [/^před (\d+) dny$/, (m, n) => n + ' days ago'], [/^před dnem$/, () => '1 day ago'],
    [/^před (\d+) hodinami$/, (m, n) => n + ' hours ago'], [/^před hodinou$/, () => '1 hour ago'], [/^před (\d+) minutami$/, (m, n) => n + ' minutes ago'],
    [/^před minutou$/, () => '1 minute ago'], [/^před (\d+) měsíci$/, (m, n) => n + ' months ago'], [/^před měsícem$/, () => '1 month ago'],
    [/^před týdnem$/, () => '1 week ago'], [/^před (\d+) lety$/, (m, n) => n + ' years ago'], [/^před rokem$/, () => '1 year ago'], [/^právě teď$/, () => 'just now']
  ];
  const W = [[/zhlédnutí/g, 'views'], [/odběratelů|odběratelé|odběratel/g, 'subscribers'], [/hraní/g, 'plays'], [/ tis\./g, 'K'], [/ mil\./g, 'M'],
    [/před (\d+) týdny/g, '$1 weeks ago'], [/před (\d+) dny/g, '$1 days ago'], [/před (\d+) měsíci/g, '$1 months ago'], [/před (\d+) hodinami/g, '$1 hours ago'],
    [/před týdnem/g, '1 week ago'], [/před dnem/g, '1 day ago'], [/před měsícem/g, '1 month ago'], [/právě teď/g, 'just now'],
    [/Premiéra /g, 'Release '], [/ (den|dny|dní) do premiéry · /g, ' days to release · '], [/ · za (\d+) (den|dny|dní)/g, ' · in $1 days'], [/^Přehrát: /, 'Play: '], [/^Hrát: /, 'Play: '], [/^Novinky: /, 'Notifications: '], [/^Přidávám vodoznak… /, 'Adding watermark… '], [/^Další video za 5 s: /, 'Next video in 5 s: '], [/videí/g, 'videos']];
  const tr = (s) => {
    if (!s) return s;
    const t = s.trim();
    if (!t) return s;
    if (D[t] != null) return s.replace(t, D[t]);
    for (const [re, fn] of P) { const m = t.match(re); if (m) return s.replace(t, fn(...m)); }
    let o = s;
    for (const [re, to] of W) o = o.replace(re, to);
    return o;
  };
  const ATTR = ['placeholder', 'aria-label', 'title'];
  const walk = (root) => {
    if (root.nodeType === 3) { const v = tr(root.nodeValue); if (v !== root.nodeValue) root.nodeValue = v; return; }
    if (root.nodeType !== 1 || root.tagName === 'SCRIPT' || root.tagName === 'STYLE' || root.closest && root.closest('[data-no-i18n],.vt,.hero-t,.desc,.msg .txt,.cm .txt,.cname,.nl-t,.upc-t,.stitle')) return;
    for (const a of ATTR) if (root.hasAttribute && root.hasAttribute(a)) { const v = tr(root.getAttribute(a)); if (v !== root.getAttribute(a)) root.setAttribute(a, v); }
    for (const c of root.childNodes) walk(c);
  };
  if (lang === 'en') {
    const start = () => {
      walk(document.body);
      new MutationObserver((ms) => {
        for (const m of ms) {
          if (m.type === 'characterData') walk(m.target);
          else if (m.type === 'attributes') walk(m.target);
          else m.addedNodes.forEach(walk);
        }
      }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTR });
      const tt = document.querySelector('title');
      new MutationObserver(() => { const v = document.title.replace(/^([^–]+) – VidRift$/, (m, a) => tr(a.trim()) + ' – VidRift'); if (v !== document.title) document.title = v; }).observe(tt, { childList: true });
    };
    if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  }
  window.VR_I18N = {
    lang,
    t: (s) => (lang === 'en' ? tr(s) : s),
    set(l) { try { localStorage.setItem('vr-lang', l); } catch (_) { /* bez úložiště */ } if (l !== lang) location.reload(); }
  };
})();
