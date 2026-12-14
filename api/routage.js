// Relais Vercel : renvoie les lignes de l'annuaire de la facturation électronique
// (API « Annuaire G2B » de l'AIFE, via PISTE) pour un SIREN : code routage, suffixe,
// SIRET, identifiant d'adressage et statut de la plateforme de réception.
// Les identifiants ne sont jamais dans le code : ils sont lus dans les variables d'environnement.
//
// Variables d'environnement (Vercel > Settings > Environment Variables) :
//   PISTE_CLIENT_ID      (obligatoire) Client ID de l'application PISTE
//   PISTE_CLIENT_SECRET  (obligatoire) Secret de l'application PISTE
//   CPRO_TECH_LOGIN      (facultatif)  compte technique Chorus Pro, envoyé dans l'en-tête cpro-account
//   CPRO_TECH_PASSWORD   (facultatif)  mot de passe de ce compte technique
//   PISTE_OAUTH_URL      (facultatif)  URL du jeton (sandbox par défaut)
//   ANNUAIRE_API_URL     (facultatif)  URL de l'API Annuaire G2B (sandbox par défaut)
//   ALLOWED_ORIGINS      (facultatif)  origines autorisées en plus du site lui-même, séparées par des virgules

const DEFAULT_OAUTH_URL = 'https://sandbox-oauth.piste.gouv.fr/api/oauth/token';
const DEFAULT_ANNUAIRE_URL = 'https://sandbox-api.piste.gouv.fr/g2b/annuaire/v1';
const TIMEOUT_MS = 10000;
const LIMITE = 50;

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function originAllowed(req) {
  const origin = req.headers.origin;
  if (!origin) return false;
  let originHost;
  try { originHost = new URL(origin).host; } catch (e) { return false; }
  if (originHost === req.headers.host) return true;
  const extra = (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  return extra.includes(origin);
}

function readBody(req) {
  if (req.body && typeof req.body === 'object') return Promise.resolve(req.body);
  if (typeof req.body === 'string') {
    try { return Promise.resolve(JSON.parse(req.body)); } catch (e) { return Promise.resolve(null); }
  }
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; if (raw.length > 10000) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(raw || '{}')); } catch (e) { resolve(null); } });
    req.on('error', () => resolve(null));
  });
}

async function fetchWithTimeout(url, options) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// Court extrait de la réponse d'erreur de l'API, pour le diagnostic (jamais de secret dedans)
async function errorDetail(r) {
  try {
    const t = (await r.text()).replace(/\s+/g, ' ').trim();
    return t ? ' Détail : ' + t.slice(0, 200) : '';
  } catch (e) { return ''; }
}

// Jeton OAuth2 PISTE, gardé en mémoire jusqu'à une minute avant son expiration
let cachedToken = null;

async function getToken() {
  if (cachedToken && cachedToken.expiresAt > Date.now()) return cachedToken.value;
  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: process.env.PISTE_CLIENT_ID,
    client_secret: process.env.PISTE_CLIENT_SECRET,
    scope: 'openid'
  });
  let r;
  try {
    r = await fetchWithTimeout(process.env.PISTE_OAUTH_URL || DEFAULT_OAUTH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body
    });
  } catch (e) {
    throw new HttpError(504, 'PISTE ne répond pas (jeton).');
  }
  if (!r.ok) {
    console.error('PISTE jeton : code', r.status);
    throw new HttpError(502, r.status === 400 || r.status === 401
      ? 'PISTE a refusé les identifiants (vérifiez PISTE_CLIENT_ID et PISTE_CLIENT_SECRET).'
      : 'PISTE a répondu avec le code ' + r.status + ' (jeton).');
  }
  const data = await r.json();
  if (!data.access_token) throw new HttpError(502, 'PISTE n\'a pas renvoyé de jeton.');
  const ttl = Math.max(0, (Number(data.expires_in) || 3600) - 60) * 1000;
  cachedToken = { value: data.access_token, expiresAt: Date.now() + ttl };
  return cachedToken.value;
}

function cproAccount() {
  const login = process.env.CPRO_TECH_LOGIN;
  const password = process.env.CPRO_TECH_PASSWORD;
  if (!login || !password) return null;
  return Buffer.from(login + ':' + password, 'utf8').toString('base64');
}

async function callAnnuaire(siren, token) {
  const base = (process.env.ANNUAIRE_API_URL || DEFAULT_ANNUAIRE_URL).replace(/\/+$/, '');
  const url = base + '/siren/code-insee:' + siren + '?limite=' + LIMITE + '&ignorer=0';
  const headers = { Authorization: 'Bearer ' + token, Accept: 'application/json' };
  const account = cproAccount();
  if (account) headers['cpro-account'] = account;
  try {
    return await fetchWithTimeout(url, { headers });
  } catch (e) {
    throw new HttpError(504, e && e.name === 'AbortError' ? "L'annuaire ne répond pas (délai dépassé)." : "L'annuaire est injoignable.");
  }
}

function mapLigne(l) {
  return {
    identifiantAdressage: l.identifiantAdressage || '',
    siret: l.siret || '',
    codeRoutage: l.identifiantRoutage || '',
    suffixe: l.suffixeAdressage || '',
    statutPlateforme: l.statutPlateforme || ''
  };
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return send(res, 405, { ok: false, error: 'Méthode non autorisée.' });
  }
  if (!originAllowed(req)) return send(res, 403, { ok: false, error: 'Origine non autorisée.' });
  if (!process.env.PISTE_CLIENT_ID || !process.env.PISTE_CLIENT_SECRET) {
    return send(res, 503, { ok: false, error: "Annuaire non configuré (PISTE_CLIENT_ID / PISTE_CLIENT_SECRET manquants)." });
  }

  const body = await readBody(req);
  const siren = body ? String(body.siren || '').trim() : '';
  if (!/^\d{9}$/.test(siren)) return send(res, 400, { ok: false, error: 'SIREN invalide.' });

  try {
    let r = await callAnnuaire(siren, await getToken());
    if (r.status === 401) {
      // Jeton expiré ou révoqué : on en redemande un, une seule fois
      cachedToken = null;
      r = await callAnnuaire(siren, await getToken());
    }
    if (r.status === 404) return send(res, 200, { ok: true, total: 0, lignes: [] });
    if (!r.ok) {
      const detail = await errorDetail(r);
      console.error('Annuaire : code', r.status, detail);
      throw new HttpError(502, (r.status === 401 || r.status === 403
        ? "L'annuaire a refusé l'accès (code " + r.status + ').'
        : "L'annuaire a répondu avec le code " + r.status + '.') + detail);
    }
    const data = await r.json();
    const bloc = (data && data.lignesAnnuaire) || {};
    const items = Array.isArray(bloc.items) ? bloc.items : [];
    return send(res, 200, { ok: true, total: Number(bloc.nombreTotal) || items.length, lignes: items.map(mapLigne) });
  } catch (e) {
    if (e instanceof HttpError) return send(res, e.status, { ok: false, error: e.message });
    console.error('Erreur inattendue', e && e.message);
    return send(res, 500, { ok: false, error: 'Erreur interne du relais.' });
  }
};
