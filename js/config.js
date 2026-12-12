/* ============================================================
   CONFIGURATION — le seul fichier à modifier après le déploiement
   ============================================================ */

// Adresse de l'application Web Google Apps Script DU HUB (elle se termine par /exec).
// Utilisée quand le site est servi par GitHub Pages (ancienne installation, avec la feuille Google).
// Le hub n'a pas de mode local : son rôle est de connaître les écoles, les groupes et les comptes.
export const GOOGLE_SCRIPT_URL = "https://script.google.com/macros/s/AKfycby77x0xgmvDebShVmWYo4colEDFffJxsukulnLlhrqVPY-T8Kw9D0sG-9uVM_ockZjEPA/exec";

// Serveur ecolenum.ca (VPS au Québec, PostgreSQL). Sur secondaire.ecolenum.ca, l'API est à la même adresse : /api.
export const DOMAINE_VPS = 'ecolenum.ca';
export const URL_VPS = 'https://secondaire.ecolenum.ca/';

// Bascule : mettre à true APRÈS la migration des données. La copie GitHub Pages renvoie alors vers le VPS,
// pour que plus personne n'écrive dans la feuille Google. Retour en arrière : remettre false (et exporter les données vers la feuille).
export const BASCULE_VPS = true;

const HOTE = typeof location === 'undefined' ? '' : location.hostname;
export const SUR_VPS = HOTE === DOMAINE_VPS || HOTE.endsWith('.' + DOMAINE_VPS);
if (!SUR_VPS && BASCULE_VPS && HOTE.endsWith('github.io')) {
  location.replace(URL_VPS + location.pathname.split('/').slice(2).join('/') + location.hash); // /hub-eleves/enseignant.html → /enseignant.html
  // On arrête ici : sans cela, la page lancerait ses appels au serveur et Safari afficherait « Load failed » le temps de partir.
  await new Promise(() => {});
}

/** Adresse utilisée par le site pour parler au serveur. */
export const API_URL = SUR_VPS ? '/api' : GOOGLE_SCRIPT_URL;

export const CONFIG = {
  NOM_APP: "Hub d'entraînement",
  SOUS_TITRE: 'Toutes tes applications, une seule connexion',
};

// Environnement de test (testhub / testalgebre.ecolenum.ca) : bandeau orange et onglet [TEST]. Aucun effet en production.
if (typeof document !== 'undefined' && location.hostname.startsWith('test')) {
  const marquer = () => {
    if (!document.title.startsWith('[TEST]')) document.title = '[TEST] ' + document.title;
    if (document.getElementById('bandeau-test')) return;
    const b = document.createElement('div');
    b.id = 'bandeau-test';
    b.textContent = 'ENVIRONNEMENT DE TEST — données fictives';
    b.style.cssText = 'position:sticky;top:0;z-index:99999;background:#e8590c;color:#fff;font:700 14px/1.2 system-ui,sans-serif;text-align:center;padding:6px;letter-spacing:.05em';
    document.body.prepend(b);
  };
  if (document.body) marquer(); else document.addEventListener('DOMContentLoaded', marquer);
}
