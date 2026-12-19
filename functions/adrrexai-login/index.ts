// VidRift – „Přihlásit přes AdrrexAI“ (OpenID Connect, Authorization Code + PKCE).
// AdrrexAI (Supabase projekt bhctohcxewromvhvbyyt) je poskytovatel identity. VidRift je veřejný klient bez client secretu.
// Tok: GET ?start → přesměrování na AdrrexAI; GET ?code&state (návrat) → ověření, výměna kódu, ověření ID tokenu přes JWKS
// → jednorázový lístek pro VidRift; POST {action:'redeem'|'signup'} → token pro přihlášení do VidRiftu.
// Heslo AdrrexAI tahle funkce nikdy nevidí. Tokeny AdrrexAI se nikam neukládají (použije se jen sub/e-mail/jméno).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { createRemoteJWKSet, jwtVerify } from 'npm:jose@5.9.6';

const ISSUER = 'https://bhctohcxewromvhvbyyt.supabase.co/auth/v1';
const SELF = 'https://okcnditfcurqegbeshqc.supabase.co/functions/v1/adrrexai-login';
const APP = 'https://vidriftvideo.netlify.app';
const ORIGINS = [APP, 'http://localhost:8098'];
const CLIENT_ID = Deno.env.get('ADRREXAI_CLIENT_ID') || 'ee4a4c7e-bab9-4b33-a478-3da1e38a0a0e'; // veřejný klient (PKCE), secret nemá
const COOKIE = 'vr_axl';
const PENDING_MS = 10 * 60_000;   // na souhlas má uživatel 10 minut
const TICKET_MS = 10 * 60_000;    // lístek (u prvního přihlášení i vyplnění formuláře) platí 10 minut

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

// endpointy se berou z discovery dokumentu, ne z hlavy
let disco: { authorization_endpoint: string; token_endpoint: string; jwks_uri: string; issuer: string } | null = null;
let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;
async function discovery() {
  if (disco) return disco;
  const r = await fetch(ISSUER + '/.well-known/openid-configuration');
  if (!r.ok) throw new Error('discovery_failed');
  const d = await r.json();
  if (d.issuer !== ISSUER) throw new Error('issuer_mismatch');
  disco = d; jwks = createRemoteJWKSet(new URL(d.jwks_uri));
  return d;
}

const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const rand = (n = 32) => b64u(crypto.getRandomValues(new Uint8Array(n)));
const sha256 = async (s: string) => b64u(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))));
function cookieOf(req: Request, name: string) {
  const m = (req.headers.get('cookie') ?? '').split(/;\s*/).find((c) => c.startsWith(name + '='));
  return m ? decodeURIComponent(m.slice(name.length + 1)) : '';
}
const setCookie = (v: string, maxAge: number) =>
  `${COOKIE}=${encodeURIComponent(v)}; Path=/functions/v1/adrrexai-login; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
// zpět do VidRiftu – jen chybový kód nebo jednorázový lístek, nikdy token
const back = (q: Record<string, string>, clear = true) => new Response(null, {
  status: 303,
  headers: { Location: `${APP}/#/adrrexai?${new URLSearchParams(q)}`, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', ...(clear ? { 'Set-Cookie': setCookie('', 0) } : {}) },
});
const safeReturn = (r: string | null) => (r && /^#\/[\w\-/]{0,80}$/.test(r) ? r : '#/videa');

async function start(req: Request, url: URL) {
  if (!CLIENT_ID) return back({ e: 'not_configured' });
  const d = await discovery();
  const state = rand(), verifier = rand(48), nonce = rand(), bind = rand();
  await admin.from('adrrexai_pending').delete().lt('created_at', new Date(Date.now() - PENDING_MS).toISOString());
  const ins = await admin.from('adrrexai_pending').insert({ state, bind_hash: await sha256(bind), verifier, nonce, return_to: safeReturn(url.searchParams.get('return')) });
  if (ins.error) throw new Error('db');
  const auth = new URL(d.authorization_endpoint);
  auth.search = new URLSearchParams({
    response_type: 'code', client_id: CLIENT_ID, redirect_uri: SELF, scope: 'openid email profile',
    state, nonce, code_challenge: await sha256(verifier), code_challenge_method: 'S256',
  }).toString();
  return new Response(null, { status: 303, headers: { Location: auth.toString(), 'Set-Cookie': setCookie(bind, PENDING_MS / 1000), 'Cache-Control': 'no-store' } });
}

async function callback(req: Request, url: URL) {
  const state = url.searchParams.get('state') ?? '';
  const err = url.searchParams.get('error');
  // stav je jednorázový: hned ho smažeme a vezmeme si, co v něm bylo
  const { data: p } = state ? await admin.from('adrrexai_pending').delete().eq('state', state).select().maybeSingle() : { data: null };
  if (!p) return back({ e: err === 'access_denied' ? 'denied' : 'bad_state' });
  const bind = cookieOf(req, COOKIE);
  if (!bind || (await sha256(bind)) !== p.bind_hash) return back({ e: 'bad_state' }); // návrat do jiného prohlížeče / podvržený požadavek
  if (Date.now() - new Date(p.created_at).getTime() > PENDING_MS) return back({ e: 'expired' });
  if (err) return back({ e: err === 'access_denied' ? 'denied' : 'provider' });
  const code = url.searchParams.get('code');
  if (!code) return back({ e: 'provider' });

  const d = await discovery();
  const tr = await fetch(d.token_endpoint, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: SELF, client_id: CLIENT_ID, code_verifier: p.verifier }),
  });
  const tj = await tr.json().catch(() => ({}));
  if (!tr.ok || !tj.id_token) {
    console.warn('token', tr.status, tj.error, tj.error_description);
    return back({ e: tj.error === 'invalid_grant' ? 'expired' : 'provider' });
  }
  let claims: Record<string, unknown>;
  try {
    ({ payload: claims } = await jwtVerify(tj.id_token, jwks!, { issuer: ISSUER, audience: CLIENT_ID, algorithms: ['ES256', 'RS256'], clockTolerance: 30 }));
  } catch (e) { console.warn('id_token', e instanceof Error ? e.message : e); return back({ e: 'bad_token' }); }
  if (claims.nonce !== p.nonce || typeof claims.sub !== 'string' || !claims.sub) return back({ e: 'bad_token' });
  // tokeny AdrrexAI dál nepotřebujeme a nikam je neukládáme

  const sub = claims.sub as string;
  const email = typeof claims.email === 'string' ? claims.email.slice(0, 200) : null;
  const name = typeof claims.name === 'string' ? claims.name.slice(0, 60) : null;
  const { data: link } = await admin.from('adrrexai_links').select('user_id').eq('sub', sub).maybeSingle();
  const ticket = rand();
  await admin.from('adrrexai_tickets').delete().lt('created_at', new Date(Date.now() - TICKET_MS).toISOString());
  const ti = await admin.from('adrrexai_tickets').insert({ ticket_hash: await sha256(ticket), sub, email, name, user_id: link?.user_id ?? null });
  if (ti.error) throw new Error('db');
  return back({ t: ticket, n: link ? '0' : '1', r: p.return_to ?? '#/videa' });
}

// jednorázový lístek → přihlašovací token VidRiftu (hashed token pro verifyOtp; prohlížeč si z něj udělá session)
async function sessionFor(userId: string) {
  const { data: u } = await admin.auth.admin.getUserById(userId);
  if (!u?.user?.email) throw new HttpError(400, 'no_user');
  const { data, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email: u.user.email });
  if (error || !data?.properties?.hashed_token) throw new Error('link');
  return { token_hash: data.properties.hashed_token, type: 'magiclink' };
}
class HttpError extends Error { constructor(public status: number, msg: string) { super(msg); } }
async function takeTicket(ticket: unknown, consume: boolean) {
  if (typeof ticket !== 'string' || !/^[\w-]{20,100}$/.test(ticket)) throw new HttpError(400, 'bad_ticket');
  const h = await sha256(ticket);
  const q = consume ? admin.from('adrrexai_tickets').delete().eq('ticket_hash', h).select().maybeSingle()
    : admin.from('adrrexai_tickets').select().eq('ticket_hash', h).maybeSingle();
  const { data: t } = await q;
  if (!t || Date.now() - new Date(t.created_at).getTime() > TICKET_MS) throw new HttpError(400, 'expired');
  return t;
}

async function post(body: any) {
  if (body.action === 'info') { // první přihlášení: VidRift ukáže formulář s předvyplněným jménem
    const t = await takeTicket(body.ticket, false);
    return { new: !t.user_id, name: t.name ?? '' };
  }
  if (body.action === 'redeem') {
    const t = await takeTicket(body.ticket, false);
    if (!t.user_id) throw new HttpError(400, 'needs_signup');
    await admin.from('adrrexai_tickets').delete().eq('ticket_hash', t.ticket_hash);
    return await sessionFor(t.user_id);
  }
  if (body.action === 'signup') {
    const t = await takeTicket(body.ticket, false);
    if (t.user_id) throw new HttpError(400, 'already_linked');
    const { data: again } = await admin.from('adrrexai_links').select('user_id').eq('sub', t.sub).maybeSingle();
    if (again) throw new HttpError(400, 'already_linked');
    // vlastní interní e-mail: účet je spárovaný jen podle sub, ne podle e-mailu (nejde tak převzít cizí účet VidRiftu)
    const internal = `ax-${(await sha256(t.sub)).slice(0, 32).toLowerCase()}@adrrexai.vidrift.invalid`;
    const { data: cu, error } = await admin.auth.admin.createUser({
      email: internal, email_confirm: true,
      user_metadata: {
        username: String(body.username ?? ''), display_name: String(body.display_name ?? t.name ?? '').slice(0, 40),
        birth_date: String(body.birth_date ?? ''), parent_email: String(body.parent_email ?? ''),
        provider: 'adrrexai', adrrexai_email: t.email,
      },
    });
    if (error || !cu?.user) {
      const m = String(error?.message ?? '');
      const known = ['username_taken', 'invalid_username', 'bad_birth_date', 'too_young', 'parent_email_required', 'age_not_confirmed'].find((k) => m.includes(k));
      console.warn('signup', m);
      throw new HttpError(400, known ?? 'signup_failed');
    }
    const ln = await admin.from('adrrexai_links').insert({ sub: t.sub, user_id: cu.user.id });
    if (ln.error) { await admin.auth.admin.deleteUser(cu.user.id); throw new HttpError(400, 'already_linked'); }
    await admin.from('adrrexai_tickets').delete().eq('ticket_hash', t.ticket_hash);
    return await sessionFor(cu.user.id);
  }
  throw new HttpError(400, 'bad_action');
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const origin = req.headers.get('Origin') ?? '';
  const cors = { 'Access-Control-Allow-Origin': ORIGINS.includes(origin) ? origin : APP, 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin' };
  try {
    if (req.method === 'GET' && url.searchParams.has('start')) return await start(req, url);
    if (req.method === 'GET' && (url.searchParams.has('code') || url.searchParams.has('error') || url.searchParams.has('state'))) return await callback(req, url);
    if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
    if (req.method === 'POST') {
      if (!ORIGINS.includes(origin)) return Response.json({ error: 'bad_origin' }, { status: 403, headers: cors });
      return Response.json(await post(await req.json()), { headers: { ...cors, 'Cache-Control': 'no-store' } });
    }
    return new Response('Not found', { status: 404 });
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    const msg = e instanceof HttpError ? e.message : 'server';
    if (!(e instanceof HttpError)) console.error(e);
    if (req.method === 'GET') return back({ e: msg === 'server' ? 'provider' : msg });
    return Response.json({ error: msg }, { status, headers: cors });
  }
});
