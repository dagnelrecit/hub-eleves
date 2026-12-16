/**
 * eleve.js — Hub élève : une seule connexion (école, groupe, initiales, NIP), puis le choix de la matière
 * et de l'application. Le jeton remis à l'application est signé par le hub.
 */
import { CONFIG } from './config.js';
import * as O from './outils.js';
import { surveillerMisesAJour } from './maj.js';

const { store, session, h, escapeHtml: e } = O;
const app = document.getElementById('app');
const state = { code: null, apps: [], etapeNip: null };
const COULEURS = ['var(--m1)', 'var(--m2)', 'var(--m3)', 'var(--m4)', 'var(--m5)'];

O.initApparence(document.getElementById('btnTheme'), document.getElementById('btnLecture'));
surveillerMisesAJour();

const jeton = (code) => store.get('hub:jeton:' + code, null);
const codesRecents = () => store.get('hub:codes', []).filter((c) => O.RX_CODE.test(c));

function majEntete() {
  const badge = document.getElementById('studentBadge'), out = document.getElementById('btnChanger');
  badge.hidden = out.hidden = !state.code;
  if (state.code) badge.textContent = O.codeAffiche(state.code);
  out.onclick = deconnecter;
}
function deconnecter() {
  state.code = null; state.apps = [];
  session.del('hub:session');
  viewLogin();
}

/* ================= Connexion ================= */
async function viewLogin() {
  majEntete();
  const codes = codesRecents();
  app.innerHTML = `
    <section class="login-wrap">
      <div class="login-hero">
        <h1>Salut! Prêt·e à t'entraîner?</h1>
        <p>Connecte-toi <b>une seule fois</b> : tu choisis ensuite ta matière et ton application.</p>
        <ul class="hero-list">
          <li><b>Un seul code</b> et un seul NIP pour toutes tes applications</li>
          <li><b>Ta progression</b> te suit sur tous tes appareils</li>
        </ul>
      </div>
      <div class="card login-card">
        <h2>Connexion</h2>
        <p class="muted small">Choisis ton école, puis entre ton numéro de groupe et tes initiales. Utilise <b>toujours le même code</b>.</p>
        <form id="loginForm" autocomplete="off" novalidate>
          <div id="etapeCode">
            <label class="field"><span>École</span><select id="inEcole"><option value="">— Choisis ton école —</option>${O.ecoles().map((x) => `<option value="${e(x.id)}" ${x.id === O.prefs.get('ecole', '') ? 'selected' : ''}>${e(x.nom)}</option>`).join('')}</select></label>
            <p class="form-error" id="aucuneEcole" hidden>Aucune école n'est encore créée. Ton enseignant·e doit d'abord la faire ajouter.</p>
            <div class="field-row">
              <label class="field"><span>Groupe</span><input id="inGroupe" inputmode="numeric" maxlength="4" placeholder="201"></label>
              <label class="field"><span>Initiales</span><input id="inInitiales" maxlength="5" placeholder="DL" autocapitalize="characters" style="text-transform:uppercase"></label>
            </div>
            <p class="aide">Ton code : <b id="apercuCode">—</b>. Si un ou une élève de ton groupe a les mêmes initiales, ajoute un chiffre (ex. DL2).</p>
            <button class="btn btn-primary btn-lg" type="submit" id="btnContinuer">Continuer →</button>
          </div>
          <div id="etapeNip" hidden>
            <p id="nipTitre" class="nip-titre"></p>
            <label class="field" id="champCodeClasse"><span>Code de classe (donné par ton enseignant·e)</span><input id="inCodeClasse" maxlength="8" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ex. K7M3Q" style="text-transform:uppercase;letter-spacing:.15em"></label>
            <label class="field"><span>NIP (4 chiffres)</span><input id="inNip" class="nip-input" type="password" inputmode="numeric" maxlength="4"></label>
            <label class="field" id="champNip2"><span>Confirme ton NIP</span><input id="inNip2" class="nip-input" type="password" inputmode="numeric" maxlength="4"></label>
            <button class="btn btn-primary btn-lg" type="submit" id="btnEntrer">Entrer</button>
            <div class="actions spread">
              <button type="button" class="btn btn-ghost btn-sm" id="btnRetourCode">← Ce n'est pas moi</button>
              <button type="button" class="btn btn-ghost btn-sm" id="btnNipOublie">NIP oublié?</button>
            </div>
          </div>
          <p class="form-error" id="loginError" role="alert"></p>
        </form>
        ${codes.length ? `<div class="anciens-codes"><p class="muted small">Déjà utilisé sur cet appareil (ton NIP sera demandé) :</p>${codes.map((c) => `<span class="puce-code"><button type="button" data-code="${e(c)}">${e(O.codeAffiche(c))}</button><button type="button" class="retirer" data-retirer="${e(c)}" aria-label="Retirer ce code de cet appareil">✕</button></span>`).join('')}</div>` : ''}
        <p class="privacy">🔒 Aucun nom n'est enregistré : seulement ton groupe et tes initiales (Loi 25).</p>
        ${O.urlConfiguree() ? '' : '<p class="mode-local">⚠️ L\'adresse du serveur n\'est pas configurée dans <code>js/config.js</code> (voir le README).</p>'}
      </div>
    </section>`;
  const $ = (id) => document.getElementById(id);
  const err = (msg, champ) => { $('loginError').textContent = msg; if (champ) { champ.focus(); if (champ.select) champ.select(); } };
  const lireCode = () => {
    const ec = $('inEcole').value, g = $('inGroupe').value.replace(/\D/g, ''), i = $('inInitiales').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    return { ec, g, i, code: ec && g && i ? `${ec}-${g}-${i}` : '' };
  };
  const montrer = (etape, mode) => {
    $('etapeCode').hidden = etape !== 'code';
    $('etapeNip').hidden = etape !== 'nip';
    $('loginError').textContent = '';
    if (etape === 'nip') {
      const premiere = mode === 'register', nom = e(O.codeAffiche(state.etapeNip.code));
      $('nipTitre').innerHTML = premiere
        ? `Première connexion pour <b>${nom}</b> 🎉<br>${state.etapeNip.libre ? 'C' : 'Entre le <b>code de classe</b>, puis c'}hoisis un NIP de 4 chiffres. <b>Garde-le secret</b> : il protège ta progression.`
        : `Bon retour, <b>${nom}</b>!<br>Entre ton NIP.`;
      $('champNip2').hidden = !premiere; $('champCodeClasse').hidden = !premiere || state.etapeNip.libre; $('inNip').value = ''; $('inNip2').value = ''; $('inCodeClasse').value = ''; $('btnNipOublie').hidden = premiere;
      (premiere && !state.etapeNip.libre ? $('inCodeClasse') : $('inNip')).focus();
    }
  };
  async function validerCode(codeImpose) {
    let code = codeImpose;
    if (!code) {
      const { ec, g, i, code: c } = lireCode();
      if (!ec) return err('Choisis ton école.', $('inEcole'));
      if (!/^\d{1,4}$/.test(g)) return err('Entre ton numéro de groupe (des chiffres seulement).', $('inGroupe'));
      if (!/^[A-Z]{2,4}\d?$/.test(i)) return err('Entre 2 à 4 initiales (lettres), suivies au besoin d\'un chiffre.', $('inInitiales'));
      code = c; O.prefs.set('ecole', ec);
    }
    const btn = $('btnContinuer'); btn.disabled = true; btn.textContent = 'Vérification…';
    try {
      const r = await O.api('studentCheck', { code }, 10000);
      if (!r.groupeExiste) throw Object.assign(new Error('Ce groupe n\'existe pas dans cette école. Vérifie le numéro avec ton enseignant·e.'), { serveur: true });
      if (r.retire) throw Object.assign(new Error('Ce compte a été retiré du groupe. Si c\'est une erreur, vois avec ton enseignant·e.'), { serveur: true });
      state.etapeNip = { code, mode: r.nipDefini ? 'login' : 'register', libre: !!r.codeLibre };
      montrer('nip', state.etapeNip.mode);
    } catch (x) { err(x.serveur ? x.message : 'Impossible de joindre le serveur. Vérifie ta connexion Internet.', $('inGroupe')); }
    finally { btn.disabled = false; btn.textContent = 'Continuer →'; }
  }
  async function validerNip() {
    const nip = $('inNip').value.trim();
    if (!/^\d{4}$/.test(nip)) return err('Ton NIP contient exactement 4 chiffres.', $('inNip'));
    const { code, mode } = state.etapeNip;
    const codeClasse = $('inCodeClasse').value.trim();
    if (mode === 'register' && !codeClasse && !state.etapeNip.libre) return err('Entre le code de classe donné par ton enseignant·e.', $('inCodeClasse'));
    if (mode === 'register' && $('inNip2').value.trim() !== nip) return err('Les deux NIP ne sont pas identiques.', $('inNip2'));
    const btn = $('btnEntrer'); btn.disabled = true; btn.textContent = 'Connexion…';
    try {
      const r = await O.api(mode === 'register' ? 'studentRegister' : 'studentLogin', mode === 'register' ? { code, pin: nip, codeClasse } : { code, pin: nip }, 15000);
      store.set('hub:jeton:' + code, r.token);
      const codes = codesRecents().filter((c) => c !== code); codes.unshift(code); store.set('hub:codes', codes.slice(0, 8));
      state.code = code; state.apps = r.apps || [];
      session.set('hub:session', code);
      viewAccueil();
    } catch (x) { err(x.serveur ? x.message : 'Impossible de joindre le serveur. Réessaie dans un instant.', x.serveur && /code de classe|inscriptions/i.test(x.message) ? $('inCodeClasse') : $('inNip')); }
    finally { btn.disabled = false; btn.textContent = 'Entrer'; }
  }
  $('loginForm').addEventListener('input', () => { const c = lireCode().code; $('apercuCode').textContent = c ? O.codeAffiche(c) : '—'; $('loginError').textContent = ''; });
  $('loginForm').addEventListener('submit', (ev) => { ev.preventDefault(); if (!$('etapeNip').hidden) validerNip(); else validerCode(); });
  $('btnRetourCode').onclick = () => { state.etapeNip = null; montrer('code'); $('inGroupe').focus(); };
  $('btnNipOublie').onclick = () => err('Demande à ton enseignant·e de réinitialiser ton NIP. Ta progression sera conservée.');
  app.querySelector('.anciens-codes')?.addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.retirer) { store.set('hub:codes', codesRecents().filter((c) => c !== b.dataset.retirer)); store.del('hub:jeton:' + b.dataset.retirer); viewLogin(); return; }
    const c = O.decouperCode(b.dataset.code);
    $('inEcole').value = c.ecole; $('inGroupe').value = c.numero; $('inInitiales').value = c.initiales;
    validerCode(b.dataset.code);
  });
  O.chargerEcoles().then((liste) => {
    const sel = $('inEcole'); if (!sel) return;
    $('aucuneEcole').hidden = liste.length > 0;
    const actuel = sel.value || O.prefs.get('ecole', '');
    sel.innerHTML = '<option value="">— Choisis ton école —</option>' + liste.map((x) => `<option value="${e(x.id)}" ${x.id === actuel ? 'selected' : ''}>${e(x.nom)}</option>`).join('');
  });
}

/* ================= Accueil : matières et applications ================= */
function viewAccueil() {
  majEntete();
  const matieres = O.parMatiere(state.apps);
  app.innerHTML = `
    <div class="home-head"><div><p class="eyebrow">Bienvenue</p><h1>Qu'est-ce qu'on pratique aujourd'hui?</h1></div></div>
    ${matieres.length ? matieres.map((m, i) => `
      <h2 class="titre-section">${e(m.nom)}</h2>
      <div class="app-grid">${m.apps.map((a) => `
        <button class="app-card" style="--mc:${COULEURS[i % COULEURS.length]}" data-app="${e(a.id)}" ${a.configuree ? '' : 'disabled'}>
          <span class="app-icone" aria-hidden="true">${e(a.icone)}</span>
          <span><b>${e(a.nom)}</b><small>${e(a.description)}</small>${a.configuree ? '' : '<small class="tag">Bientôt disponible</small>'}</span>
        </button>`).join('')}</div>`).join('')
      : '<div class="card"><p>Ton groupe n\'a pas encore d\'application. Demande à ton enseignant·e de cocher celles qu\'il ou elle veut te donner.</p></div>'}
    <p class="muted small" id="msgLancement" role="status"></p>`;
  app.querySelectorAll('[data-app]').forEach((b) => { b.onclick = () => lancer(b); });
}

async function lancer(bouton) {
  const msg = document.getElementById('msgLancement');
  const id = bouton.dataset.app;
  app.querySelectorAll('[data-app]').forEach((b) => { b.disabled = true; });
  msg.textContent = 'Ouverture…';
  try {
    const r = await O.api('studentLaunch', { code: state.code, token: jeton(state.code), app: id }, 15000);
    O.ouvrirApplication(r.url, r.token);
  } catch (x) {
    if (x.serveur && /expir|reconnect/i.test(x.message)) { store.del('hub:jeton:' + state.code); toast('Ta session a expiré : reconnecte-toi.'); return deconnecter(); }
    msg.textContent = x.serveur ? x.message : 'Impossible de joindre le serveur. Vérifie ta connexion Internet.';
    viewAccueilBoutons();
  }
}
function viewAccueilBoutons() { state.apps.forEach((a) => { const b = app.querySelector(`[data-app="${CSS.escape(a.id)}"]`); if (b && a.configuree) b.disabled = false; }); }
const toast = (m) => O.toast(m, 'warn', 4000);

/* ================= Démarrage ================= */
(async () => {
  const code = session.get('hub:session');
  if (code && O.decouperCode(code) && jeton(code)) { // retour depuis une application, dans le même onglet
    state.code = code;
    try {
      const r = await O.api('studentApps', { code, token: jeton(code) }, 12000);
      state.apps = r.apps || [];
      return viewAccueil();
    } catch (x) {
      if (!x.serveur) { // pas de réseau : on ne perd pas la session, on propose de réessayer
        majEntete();
        app.innerHTML = '<div class="card"><h2>Pas de connexion Internet</h2><p>Le hub a besoin d\'Internet pour ouvrir tes applications. Vérifie le réseau, puis réessaie.</p><button class="btn btn-primary" id="reessayer">Réessayer</button></div>';
        document.getElementById('reessayer').onclick = () => location.reload();
        return;
      } /* session expirée : on redemande le NIP */
    }
  }
  state.code = null; session.del('hub:session');
  viewLogin();
})();
