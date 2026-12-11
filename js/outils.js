/**
 * outils.js — Communication avec le script du hub, stockage local et petits outils DOM
 * (partagé par l'espace élève et l'espace enseignant).
 */
import { API_URL } from './config.js';

/* ---------- Stockage local sécuritaire ---------- */
export const store = {
  get(k, def) { try { const v = localStorage.getItem(k); return v == null ? def : JSON.parse(v); } catch (e) { return def; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* plein ou bloqué */ } },
  del(k) { try { localStorage.removeItem(k); } catch (e) { /* bloqué */ } },
};
export const prefs = { get: (n, d) => store.get('hub:pref:' + n, d), set: (n, v) => store.set('hub:pref:' + n, v) };
export const session = {
  get(k) { try { return JSON.parse(sessionStorage.getItem(k) || 'null'); } catch (e) { return null; } },
  set(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* bloqué */ } },
  del(k) { try { sessionStorage.removeItem(k); } catch (e) { /* bloqué */ } },
};

/* ---------- API ---------- */
// '/api' sur le serveur ecolenum.ca; sinon l'URL du script Google (…/exec).
export const urlConfiguree = () => typeof API_URL === 'string' && (API_URL === '/api' || /^https:\/\/script\.google(usercontent)?\.com\//.test(API_URL));

export async function api(action, donnees = {}, delaiMs = 15000) {
  if (!urlConfiguree()) throw new Error("L'adresse du serveur n'est pas configurée (js/config.js).");
  const ctrl = new AbortController();
  const minuterie = setTimeout(() => ctrl.abort(), delaiMs);
  try {
    // POST en text/plain : évite la requête « preflight » CORS que Apps Script ne gère pas (le serveur ecolenum l'accepte aussi).
    const rep = await fetch(API_URL, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ action }, donnees)), signal: ctrl.signal, redirect: 'follow',
    });
    const json = await rep.json();
    if (!json.ok) { const err = new Error(json.error || 'Erreur du serveur'); err.serveur = true; throw err; }
    return json;
  } finally { clearTimeout(minuterie); }
}

/**
 * Ouvre une application dans CET onglet, avec le jeton signé dans la partie « # » de l'adresse :
 * cette partie n'est jamais envoyée à un serveur (ni GitHub, ni Google, ni le VPS) et l'application l'efface aussitôt.
 */
export function ouvrirApplication(url, jeton) {
  const u = String(url || '');
  if (!/^https:\/\//.test(u)) throw new Error("Adresse d'application invalide.");
  // retour= : adresse du hub, pour que le bouton « ← Hub » de l'application sache où revenir (même après un rechargement).
  const retour = location.href.split(/[?#]/)[0].replace(/[^/]*$/, '');
  location.href = u.split('#')[0] + '#hub=' + encodeURIComponent(jeton) + '&retour=' + encodeURIComponent(retour);
}

/* ---------- Codes élèves et écoles ---------- */
export const RX_CODE = /^([A-Z0-9]{2,6})-(\d{1,4})-([A-Z]{2,4}\d?)$/;
export function decouperCode(code) {
  const m = RX_CODE.exec(String(code || ''));
  return m ? { code, ecole: m[1], numero: m[2], initiales: m[3], groupe: m[1] + '-' + m[2] } : null;
}
let ECOLES = store.get('hub:ecoles', []);
export const ecoles = () => ECOLES;
export const nomEcole = (id) => (ECOLES.find((e) => e.id === id) || {}).nom || id;
export function codeAffiche(code) {
  const c = decouperCode(code);
  return c ? nomEcole(c.ecole) + ' · ' + c.numero + '-' + c.initiales : code;
}
export async function chargerEcoles() {
  try {
    const rep = await api('getSchools', {}, 8000);
    ECOLES = rep.ecoles || [];
    store.set('hub:ecoles', ECOLES);
  } catch (e) { /* hors ligne : liste en cache */ }
  return ECOLES;
}

/* ---------- Affichage ---------- */
export function escapeHtml(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
export function h(tag, attrs = {}, html = '') {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== false && v !== null && v !== undefined) el.setAttribute(k, v === true ? '' : v);
  }
  if (html) el.innerHTML = html;
  return el;
}
export function toast(msg, kind = 'info', ms = 2600) {
  let box = document.getElementById('toasts');
  if (!box) { box = h('div', { id: 'toasts', 'aria-live': 'polite' }); document.body.appendChild(box); }
  const t = h('div', { class: `toast toast-${kind}` }, escapeHtml(msg));
  box.appendChild(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 400); }, ms);
}
export function fmtDate(iso) {
  const d = new Date(iso);
  return isNaN(d) ? '' : d.toLocaleDateString('fr-CA');
}

export function initApparence(btnTheme, btnLecture) {
  const html = document.documentElement;
  const appliquer = () => {
    const sombre = prefs.get('theme', window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') === 'dark';
    html.dataset.theme = sombre ? 'dark' : 'light';
    html.dataset.lecture = prefs.get('lecture', false) ? 'on' : 'off';
    if (btnTheme) { btnTheme.textContent = sombre ? '☀️' : '🌙'; btnTheme.setAttribute('aria-label', sombre ? 'Mode clair' : 'Mode sombre'); }
    if (btnLecture) btnLecture.setAttribute('aria-pressed', String(prefs.get('lecture', false)));
  };
  if (btnTheme) btnTheme.onclick = () => { prefs.set('theme', html.dataset.theme === 'dark' ? 'light' : 'dark'); appliquer(); };
  if (btnLecture) btnLecture.onclick = () => { prefs.set('lecture', !prefs.get('lecture', false)); appliquer(); };
  appliquer();
}

/** Bouton à confirmer en deux clics (pas de boîte de dialogue). */
export function deuxClics(btn, action, texte = 'Confirmer?') {
  let arme = false, minuterie;
  const libelle = btn.textContent;
  btn.addEventListener('click', async () => {
    if (!arme) { arme = true; btn.textContent = texte; btn.classList.add('arme'); minuterie = setTimeout(() => { arme = false; btn.textContent = libelle; btn.classList.remove('arme'); }, 4000); return; }
    clearTimeout(minuterie); btn.disabled = true;
    try { await action(); } catch (err) { toast(err.message, 'err'); btn.disabled = false; btn.textContent = libelle; btn.classList.remove('arme'); arme = false; }
  });
}

/** Groupe par matière : { matiere, nom, apps: [...] } dans l'ordre d'apparition. */
export function parMatiere(apps) {
  const m = [];
  apps.forEach((a) => {
    let g = m.find((x) => x.matiere === a.matiere);
    if (!g) { g = { matiere: a.matiere, nom: a.matiereNom || a.matiere, apps: [] }; m.push(g); }
    g.apps.push(a);
  });
  return m;
}
