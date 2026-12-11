// Relais Vercel : reçoit { siren, nom, email, telephone } depuis la page,
// vérifie les données, puis appelle l'API Service de Flexio avec le token Bearer.
// Le token n'est jamais dans le code : il est lu dans la variable d'environnement FLEXIO_BEARER.
//
// Variables d'environnement (Vercel > Settings > Environment Variables) :
//   FLEXIO_BEARER    (obligatoire) token de la connexion "API_IN recherche entreprises"
//   FLEXIO_URL       (facultatif)  URL du point d'entrée Flexio (valeur par défaut ci-dessous)
//   ALLOWED_ORIGINS  (facultatif)  origines autorisées en plus du site lui-même, séparées par des virgules

const DEFAULT_FLEXIO_URL =
  'https://pegase-expert-demo.flexio.io/customer/sync/pegase-expert-demo/rechercheEntreprises/contact';
const TIMEOUT_MS = 10000;

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

// N'accepte que les appels venant du site lui-même (ou d'une origine listée dans ALLOWED_ORIGINS)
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

// Retourne un message d'erreur, ou null si les données sont valides
function validate(d) {
  if (!d) return 'Données illisibles.';
  if (!/^\d{9}$/.test(d.siren)) return 'SIREN invalide.';
  if (!d.nom || d.nom.length > 200) return 'Raison sociale invalide.';
  if (!d.email && !d.telephone) return 'Renseignez au moins un email ou un téléphone.';
  if (d.email && (d.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email))) return "L'adresse email n'est pas valide.";
  if (d.telephone) {
    const digits = d.telephone.replace(/\D/g, '');
    if (!/^\+?[0-9 .()-]+$/.test(d.telephone) || digits.length < 10 || digits.length > 15) return "Le numéro de téléphone n'est pas valide.";
  }
  return null;
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return send(res, 405, { ok: false, error: 'Méthode non autorisée.' });
  }
  if (!originAllowed(req)) return send(res, 403, { ok: false, error: 'Origine non autorisée.' });

  const token = process.env.FLEXIO_BEARER;
  if (!token) return send(res, 500, { ok: false, error: 'Relais mal configuré (FLEXIO_BEARER manquant).' });

  const body = await readBody(req);
  const data = body && {
    siren: String(body.siren || '').trim(),
    nom: String(body.nom || '').trim(),
    email: String(body.email || '').trim(),
    telephone: String(body.telephone || '').trim()
  };
  const err = validate(data);
  if (err) return send(res, 400, { ok: false, error: err });

  // Le déclencheur Flexio attend les champs en paramètres de requête : siren;nom;email;telephone
  const url = new URL(process.env.FLEXIO_URL || DEFAULT_FLEXIO_URL);
  Object.keys(data).forEach((k) => url.searchParams.set(k, data[k]));

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token },
      signal: controller.signal
    });
    if (r.ok) return send(res, 200, { ok: true });
    console.error('Flexio a répondu', r.status);
    const msg = r.status === 401 || r.status === 403
      ? 'Flexio a refusé le token (vérifiez FLEXIO_BEARER).'
      : 'Flexio a répondu avec le code ' + r.status + '.';
    return send(res, 502, { ok: false, error: msg });
  } catch (e) {
    console.error('Appel Flexio impossible', e && e.name);
    return send(res, 504, { ok: false, error: e && e.name === 'AbortError' ? 'Flexio ne répond pas (délai dépassé).' : 'Flexio est injoignable.' });
  } finally {
    clearTimeout(timer);
  }
};
