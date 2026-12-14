// Relais Vercel : reçoit { siren, interlocuteur, email, telephone } depuis la page,
// relit la fiche de l'entreprise dans l'API Recherche d'entreprises (les infos Sirene
// ne peuvent donc pas être modifiées par l'utilisateur), puis appelle l'API Service
// de Flexio avec le token Bearer.
// Le token n'est jamais dans le code : il est lu dans la variable d'environnement FLEXIO_BEARER.
//
// Variables d'environnement (Vercel > Settings > Environment Variables) :
//   FLEXIO_BEARER      (obligatoire) token de la connexion "API_IN recherche entreprises"
//   FLEXIO_URL         (facultatif)  URL du point d'entrée Flexio (valeur par défaut ci-dessous)
//   ALLOWED_ORIGINS    (facultatif)  origines autorisées en plus du site lui-même, séparées par des virgules
//   RECHERCHE_API_URL  (facultatif)  URL de l'API Recherche d'entreprises (pour les tests)
//
// Paramètres envoyés à Flexio (à déclarer dans le déclencheur, séparés par des ';') :
//   siren;siret;nom;adresse;code_postal;ville;forme_juridique;naf;activite;
//   date_creation;categorie;effectif;tva;interlocuteur;email;telephone

const NATURES_JURIDIQUES = require('../natures-juridiques.json');
const CODES_NAF = require('../codes-naf.json');

const DEFAULT_FLEXIO_URL =
  'https://api.flexio.io/customer/sync/pegase-expert-demo/rechercheEntreprises/contact';
const DEFAULT_RECHERCHE_API_URL = 'https://recherche-entreprises.api.gouv.fr/search';
const TIMEOUT_MS = 10000;

const CATEGORIES = { PME: 'PME', ETI: 'ETI', GE: 'Grande entreprise' };
const TRANCHES = {
  NN: 'Pas de salarié', '00': '0 salarié', '01': '1 ou 2 salariés', '02': '3 à 5 salariés', '03': '6 à 9 salariés',
  11: '10 à 19 salariés', 12: '20 à 49 salariés', 21: '50 à 99 salariés', 22: '100 à 199 salariés',
  31: '200 à 249 salariés', 32: '250 à 499 salariés', 41: '500 à 999 salariés', 42: '1 000 à 1 999 salariés',
  51: '2 000 à 4 999 salariés', 52: '5 000 à 9 999 salariés', 53: '10 000 salariés et plus'
};

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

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

// Retourne un message d'erreur, ou null si les données saisies sont valides
function validate(d) {
  if (!d) return 'Données illisibles.';
  if (!/^\d{9}$/.test(d.siren)) return 'SIREN invalide.';
  if (d.interlocuteur.length > 100 || /[\u0000-\u001f]/.test(d.interlocuteur)) return "Nom de l'interlocuteur invalide.";
  if (!d.email && !d.telephone) return 'Renseignez au moins un email ou un téléphone.';
  if (d.email && (d.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email))) return "L'adresse email n'est pas valide.";
  if (d.telephone) {
    const digits = d.telephone.replace(/\D/g, '');
    if (!/^\+?[0-9 .()-]+$/.test(d.telephone) || digits.length < 10 || digits.length > 15) return "Le numéro de téléphone n'est pas valide.";
  }
  return null;
}

function clean(label) { return label ? String(label).replace(/&nbsp;/g, ' ').trim() : ''; }

function formatDate(iso) {
  const p = (iso || '').split('-');
  return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : (iso || '');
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

// Relit la fiche de l'entreprise par son SIREN
async function fetchCompany(siren) {
  const url = new URL(process.env.RECHERCHE_API_URL || DEFAULT_RECHERCHE_API_URL);
  url.searchParams.set('q', siren);
  url.searchParams.set('minimal', 'true');
  url.searchParams.set('include', 'siege,tva');
  let r;
  try {
    r = await fetchWithTimeout(url, { headers: { Accept: 'application/json' } });
  } catch (e) {
    throw new HttpError(504, "Le service de recherche d'entreprises ne répond pas.");
  }
  if (r.status === 429) throw new HttpError(503, 'Trop de demandes en peu de temps. Réessayez dans quelques secondes.');
  if (!r.ok) throw new HttpError(502, "Le service de recherche d'entreprises a répondu avec le code " + r.status + '.');
  const data = await r.json();
  const company = (data.results || []).find((x) => x.siren === siren);
  if (!company) throw new HttpError(404, 'Entreprise introuvable pour le SIREN ' + siren + '.');
  return company;
}

// Adresse sans le code postal ni la ville (envoyés à part). Même règle que dans index.html.
function adresseVoie(s) {
  const a = (s.adresse || '').trim();
  if (!s.code_postal) return a;
  const i = (' ' + a + ' ').lastIndexOf(' ' + s.code_postal + ' ');
  return i < 0 ? a : a.slice(0, i).trim();
}

// Construit les paramètres envoyés à Flexio
function buildFlexioParams(c, input) {
  const s = c.siege || {};
  return {
    siren: c.siren,
    siret: s.siret || '',
    nom: c.nom_complet || '',
    adresse: adresseVoie(s),
    code_postal: s.code_postal || '',
    ville: s.libelle_commune || s.libelle_commune_etranger || '',
    forme_juridique: clean(NATURES_JURIDIQUES[c.nature_juridique]) || c.nature_juridique || '',
    naf: c.activite_principale || '',
    activite: clean(CODES_NAF[c.activite_principale]),
    date_creation: formatDate(c.date_creation),
    categorie: CATEGORIES[c.categorie_entreprise] || c.categorie_entreprise || '',
    effectif: TRANCHES[c.tranche_effectif_salarie] || '',
    tva: (c.tva || [])[0] || '',
    interlocuteur: input.interlocuteur,
    email: input.email,
    telephone: input.telephone
  };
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
  const input = body && {
    siren: String(body.siren || '').trim(),
    interlocuteur: String(body.interlocuteur || '').trim(),
    email: String(body.email || '').trim(),
    telephone: String(body.telephone || '').trim()
  };
  const err = validate(input);
  if (err) return send(res, 400, { ok: false, error: err });

  try {
    const company = await fetchCompany(input.siren);
    const params = buildFlexioParams(company, input);

    // Le déclencheur Flexio attend les champs en paramètres de requête
    const url = new URL(process.env.FLEXIO_URL || DEFAULT_FLEXIO_URL);
    Object.keys(params).forEach((k) => url.searchParams.set(k, params[k]));

    let r;
    try {
      r = await fetchWithTimeout(url, { method: 'POST', headers: { Authorization: 'Bearer ' + token } });
    } catch (e) {
      throw new HttpError(504, e && e.name === 'AbortError' ? 'Flexio ne répond pas (délai dépassé).' : 'Flexio est injoignable.');
    }
    if (r.ok) return send(res, 200, { ok: true });
    console.error('Flexio a répondu', r.status);
    throw new HttpError(502, r.status === 401 || r.status === 403
      ? 'Flexio a refusé le token (vérifiez FLEXIO_BEARER).'
      : 'Flexio a répondu avec le code ' + r.status + '.');
  } catch (e) {
    if (e instanceof HttpError) return send(res, e.status, { ok: false, error: e.message });
    console.error('Erreur inattendue', e && e.message);
    return send(res, 500, { ok: false, error: 'Erreur interne du relais.' });
  }
};
