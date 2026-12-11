/**
 * http.js — Serveur Web commun à toutes les applications (remplace doGet/doPost du script Google).
 *
 * Même protocole qu'Apps Script, pour que le site change le moins possible :
 *   POST /api   corps JSON { action, ... }  (Content-Type text/plain accepté : aucune requête « preflight »)
 *   GET  /api?action=ping                    (seulement les actions sans NIP ni jeton, liste actionsGet)
 *   GET  /api/sante                          (surveillance : vérifie aussi la base de données)
 * Réponse : toujours HTTP 200 + JSON { ok: true, ... } ou { ok: false, error: '…' }, comme avant.
 */
import http from 'node:http';
import { ErreurApp, MESSAGE_GENERIQUE } from './erreurs.js';

const TAILLE_MAX = 1024 * 1024;         // 1 Mo par requête
const LIMITE_PAR_MINUTE = 3000;         // par adresse IP (toute une école peut partager une seule adresse)

export function creerServeur({ nom, bd, traiter, actionsGet = ['ping'], origines = [] }) {
  /** Traite une requête déjà décodée (utilisé aussi par les tests, sans réseau). */
  async function appeler(req) {
    if (!req || typeof req !== 'object' || Array.isArray(req)) return { ok: false, error: 'Requête invalide.' };
    try {
      return await bd.transaction((t) => traiter(req, t));
    } catch (err) {
      if (err instanceof ErreurApp) return { ok: false, error: err.message };
      console.error(`[${nom}] erreur dans « ${String(req.action).slice(0, 30)} » :`, err);
      return { ok: false, error: MESSAGE_GENERIQUE };
    }
  }

  const compteurs = new Map();
  setInterval(() => compteurs.clear(), 60000).unref();
  function tropDeRequetes(ip) {
    const n = (compteurs.get(ip) || 0) + 1;
    compteurs.set(ip, n);
    return n > LIMITE_PAR_MINUTE;
  }

  function repondre(res, code, obj, origine) {
    const corps = JSON.stringify(obj);
    const entetes = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    if (origine && origines.includes(origine)) { entetes['Access-Control-Allow-Origin'] = origine; entetes.Vary = 'Origin'; }
    res.writeHead(code, entetes);
    res.end(corps);
  }

  const serveur = http.createServer(async (req, res) => {
    const debut = Date.now();
    const url = new URL(req.url, 'http://localhost');
    const origine = req.headers.origin;
    // Caddy (sur la même machine) transmet la vraie adresse du visiteur.
    const ip = req.socket.remoteAddress === '127.0.0.1' || req.socket.remoteAddress === '::1'
      ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'local' : req.socket.remoteAddress;
    if (tropDeRequetes(ip)) return repondre(res, 429, { ok: false, error: 'Trop de requêtes. Réessaie dans une minute.' }, origine);

    const chemin = url.pathname.replace(/\/+$/, '');
    if (chemin === '/api/sante') {
      try { await bd.q('select 1'); return repondre(res, 200, { ok: true, app: nom }); }
      catch (e) { return repondre(res, 503, { ok: false, error: 'Base de données injoignable.' }); }
    }
    if (chemin !== '/api') return repondre(res, 404, { ok: false, error: 'Adresse inconnue.' }, origine);

    if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': origines.includes(origine) ? origine : 'null', 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type' }); return res.end(); }
    if (req.method === 'GET') {
      const action = url.searchParams.get('action');
      if (!actionsGet.includes(action)) return repondre(res, 200, { ok: false, error: 'Action non permise par lien.' }, origine);
      return repondre(res, 200, await appeler({ action }), origine);
    }
    if (req.method !== 'POST') return repondre(res, 405, { ok: false, error: 'Méthode non permise.' }, origine);

    let taille = 0; const morceaux = [];
    try {
      for await (const m of req) { taille += m.length; if (taille > TAILLE_MAX) throw new Error('trop gros'); morceaux.push(m); }
    } catch (e) { return repondre(res, 413, { ok: false, error: 'Requête trop volumineuse.' }, origine); }
    let corps;
    try { corps = JSON.parse(Buffer.concat(morceaux).toString('utf8')); } catch (e) { return repondre(res, 200, { ok: false, error: 'Requête invalide.' }, origine); }
    const rep = await appeler(corps);
    repondre(res, 200, rep, origine);
    // Journal minimal (Loi 25) : action, durée, résultat. Jamais le contenu (NIP, jetons).
    if (process.env.JOURNAL_REQUETES !== 'non') console.log(`${String(corps && corps.action).slice(0, 30)} ${Date.now() - debut}ms ${rep.ok ? 'ok' : 'refus'}`);
  });
  serveur.headersTimeout = 15000;
  serveur.requestTimeout = 30000;
  return { serveur, appeler };
}

/** Démarre l'écoute (127.0.0.1 seulement : Caddy est la seule porte d'entrée) et l'arrêt propre. */
export function demarrer({ nom, serveur, bd, cache, port = Number(process.env.PORT) }) {
  if (!port) throw new Error('PORT manquant (voir infra/app.env.exemple).');
  serveur.listen(port, process.env.HOTE || '127.0.0.1', () => console.log(`[${nom}] prêt sur le port ${port}`));
  if (cache) setInterval(() => cache.menage().catch(() => {}), 10 * 60000).unref();
  const arreter = () => { console.log(`[${nom}] arrêt…`); serveur.close(() => bd.fermer().then(() => process.exit(0))); setTimeout(() => process.exit(0), 8000).unref(); };
  process.on('SIGTERM', arreter);
  process.on('SIGINT', arreter);
}
