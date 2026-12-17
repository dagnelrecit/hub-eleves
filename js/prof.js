/**
 * prof.js — Espace enseignant et administrateur du hub (enseignant.html).
 * Identifiant + NIP. Onglets : Mes applications, Groupes, Élèves, Écoles*, Enseignants*, En ligne*, Statistiques*, Applications*, Mon compte (* administrateur).
 */
import * as O from './outils.js';
import { surveillerMisesAJour } from './maj.js';

const { h, escapeHtml: e, toast, deuxClics, session } = O;
const app = document.getElementById('app');
const T = { token: null, session: null, groupes: [], apps: [], mesApps: [], matieres: [], ecoles: [], enseignants: [], catalogue: [], tab: 'apps' };
{ const v = session.get('hub:ens'); if (v) { T.token = v.token; T.session = v.session; } }

O.initApparence(document.getElementById('btnTheme'), document.getElementById('btnLecture'));
surveillerMisesAJour();

const apiT = (action, data = {}, delai) => O.api(action, { token: T.token, ...data }, delai);
const admin = () => T.session && T.session.role === 'admin';
const nomEcole = (id) => (T.ecoles.find((x) => x.id === id) || {}).nom || O.nomEcole(id);
function nomGroupe(g) { const [ec, num] = String(g).split('-'); return `${nomEcole(ec)} · ${num}`; }
const nomMatiere = (cle) => (T.matieres.find((m) => m.cle === cle) || {}).nom || cle;
const caseMatieres = (liste, choisies = [], nom = 'matieres') => `<span class="matieres-cases">${liste.map((m) => `<label><input type="checkbox" name="${nom}" value="${e(m.cle)}" ${choisies.includes(m.cle) ? 'checked' : ''}> ${e(m.nom)}</label>`).join('')}</span>`;
const lireCases = (racine, nom = 'matieres') => [...racine.querySelectorAll(`input[name="${nom}"]:checked`)].map((c) => c.value);

function majEntete() {
  const qui = document.getElementById('qui'), out = document.getElementById('btnDeconnexion');
  const connecte = !!T.session;
  qui.hidden = !connecte; out.hidden = !connecte;
  if (connecte) qui.textContent = `${admin() ? '🛡️' : '🧑‍🏫'} ${T.session.nom}`;
  out.onclick = async () => {
    if (T.token) { try { await apiT('logout'); } catch (err) { /* rien */ } }
    session.del('hub:ens'); T.token = null; T.session = null; vueConnexion();
  };
}

/* ================= Connexion ================= */
function vueConnexion() {
  majEntete();
  app.innerHTML = `
    <form class="card login-card narrow" id="fNip" autocomplete="on">
      <div style="font-size:2.4rem" aria-hidden="true">🔐</div>
      <h1>Espace enseignant</h1>
      <p class="muted">Connecte-toi avec ton identifiant et ton NIP.</p>
      <label class="field"><span>Identifiant</span><input id="inId" autocomplete="username" autocapitalize="off" spellcheck="false" placeholder="ex. dcyr"></label>
      <label class="field"><span>NIP</span><input id="inNip" class="nip-input" type="password" inputmode="numeric" maxlength="12" autocomplete="current-password"></label>
      <p class="form-error" id="err" role="alert"></p>
      <button class="btn btn-primary btn-lg" id="btnNip">Entrer</button>
      <p class="aide" style="margin-top:.8rem">Pas de compte? <button type="button" class="link" id="lienDemande">Demander un compte enseignant</button></p>
    </form>`;
  app.querySelector('#lienDemande').onclick = vueDemande;
  const f = app.querySelector('#fNip');
  f.querySelector('#inId').focus();
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const id = f.querySelector('#inId').value.trim(), nip = f.querySelector('#inNip').value.trim();
    const btn = f.querySelector('#btnNip'); btn.disabled = true;
    try {
      const r = await O.api('login', { identifiant: id, pin: nip });
      T.token = r.token; T.session = r.session;
      session.set('hub:ens', { token: T.token, session: T.session });
      T.tab = 'apps';
      charger();
    } catch (err) { f.querySelector('#err').textContent = err.serveur ? err.message : 'Impossible de joindre le serveur.'; btn.disabled = false; }
  });
}

/* ================= Demande de compte ================= */
async function vueDemande() {
  app.innerHTML = `
    <form class="card login-card narrow" id="fDemande" autocomplete="off">
      <div style="font-size:2.4rem" aria-hidden="true">🧑‍🏫</div>
      <h1>Demander un compte</h1>
      <p class="muted small">Ta demande sera envoyée à l'administrateur. Tu pourras te connecter dès qu'elle sera approuvée.</p>
      <label class="field"><span>Ton nom (visible par l'administrateur)</span><input name="nom" maxlength="60" placeholder="ex. Mme Tremblay" required></label>
      <label class="field"><span>École</span><select name="ecole" required><option value="">Chargement…</option></select></label>
      <div class="field"><span>Matière(s) que tu enseignes</span><div id="casesMatieres" class="matieres-cases">Chargement…</div></div>
      <label class="field"><span>Identifiant de connexion</span><input name="identifiant" maxlength="20" autocapitalize="off" spellcheck="false" placeholder="ex. mtremblay" required>
        <small>2 à 20 caractères : lettres minuscules, chiffres, point ou tiret.</small></label>
      <div class="field-row">
        <label class="field"><span>NIP (4 à 8 chiffres)</span><input name="pin" type="password" inputmode="numeric" maxlength="8" required></label>
        <label class="field"><span>Confirme ton NIP</span><input name="pin2" type="password" inputmode="numeric" maxlength="8" required></label>
      </div>
      <label class="field"><span>Ton courriel <em>(facultatif)</em></span><input name="courriel" type="email" maxlength="120" placeholder="pour être avisé·e de l'approbation"></label>
      <p class="form-error" id="err" role="alert"></p>
      <button class="btn btn-primary btn-lg" id="btnEnvoyer">Envoyer ma demande</button>
      <p class="aide" style="margin-top:.8rem"><button type="button" class="link" id="retour">← Retour à la connexion</button></p>
    </form>`;
  const f = app.querySelector('#fDemande');
  f.querySelector('#retour').onclick = vueConnexion;
  try {
    const rep = await O.api('getSchools', {}, 10000);
    f.ecole.innerHTML = rep.ecoles.length ? '<option value="">— Choisis ton école —</option>' + rep.ecoles.map((x) => `<option value="${e(x.id)}">${e(x.nom)}</option>`).join('') : '<option value="">Aucune école n\'est encore créée</option>';
    f.querySelector('#casesMatieres').innerHTML = (rep.matieres || []).map((m) => `<label><input type="checkbox" name="matieres" value="${e(m.cle)}"> ${e(m.nom)}</label>`).join('') || 'Aucune matière disponible.';
  } catch (x) { f.querySelector('#err').textContent = 'Impossible de joindre le serveur.'; }
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const d = Object.fromEntries(new FormData(f));
    const err = f.querySelector('#err');
    if (d.pin !== d.pin2) { err.textContent = 'Les deux NIP ne sont pas identiques.'; return; }
    const matieres = lireCases(f);
    if (!matieres.length) { err.textContent = 'Coche au moins une matière.'; return; }
    const btn = f.querySelector('#btnEnvoyer'); btn.disabled = true; btn.textContent = 'Envoi…';
    try {
      await O.api('teacherSignup', { nom: d.nom, ecole: d.ecole, identifiant: d.identifiant.trim().toLowerCase(), pin: d.pin, courriel: d.courriel, matieres });
      app.innerHTML = `<div class="card login-card narrow"><div style="font-size:2.4rem" aria-hidden="true">📨</div><h1>Demande envoyée!</h1>
        <p>L'administrateur a été avisé. Dès que ta demande sera approuvée, tu pourras te connecter avec l'identifiant <b>${e(d.identifiant.trim().toLowerCase())}</b> et ton NIP${d.courriel ? ' (tu recevras aussi un courriel)' : ''}.</p>
        <button class="btn btn-primary" id="ok">Retour à la connexion</button></div>`;
      app.querySelector('#ok').onclick = vueConnexion;
    } catch (ex) { err.textContent = ex.message; btn.disabled = false; btn.textContent = 'Envoyer ma demande'; }
  });
}

/* ================= Chargement ================= */
async function charger() {
  majEntete();
  app.innerHTML = '<div class="card loading">Chargement…</div>';
  try {
    const [grp, mes, ens, cat] = await Promise.all([apiT('listGroups'), apiT('myApps'), admin() ? apiT('listTeachers') : null, admin() ? apiT('listApps') : null]);
    T.groupes = grp.groupes || []; T.apps = grp.apps || []; T.matieres = grp.matieres || []; T.ecoles = grp.ecoles || [];
    T.mesApps = mes.apps || [];
    T.enseignants = ens ? ens.enseignants : (grp.enseignants || []);
    T.catalogue = cat ? cat.apps : [];
    vueTableau();
  } catch (err) {
    if (err.serveur && /session expirée/i.test(err.message)) { session.del('hub:ens'); T.session = null; T.token = null; toast(err.message, 'warn'); vueConnexion(); return; }
    app.innerHTML = `<div class="card"><p class="form-error">Impossible de charger les données : ${e(err.message)}</p><button class="btn btn-primary" id="re">Réessayer</button></div>`;
    app.querySelector('#re').onclick = charger;
  }
}

const ONGLETS = [
  ['apps', '📚 Mes applications'], ['groupes', '🏫 Groupes'], ['eleves', '🎓 Élèves'],
  ['ecoles', '🏛️ Écoles', 'admin'], ['enseignants', '🧑‍🏫 Enseignants', 'admin'], ['enligne', '🟢 En ligne', 'admin'], ['stats', '📊 Statistiques', 'admin'], ['catalogue', '📦 Applications', 'admin'], ['compte', '⚙️ Mon compte'],
];
function vueTableau() {
  const attente = T.enseignants.filter((x) => x.enAttente);
  app.innerHTML = `
    <div class="teacher-head">
      <div><p class="eyebrow">Espace enseignant</p><h1>Bonjour ${e(T.session.nom)}</h1></div>
      <button class="btn btn-ghost" id="btnActualiser">↻ Actualiser</button>
    </div>
    <nav class="tabs" role="tablist">${ONGLETS.filter(([, , cond]) => !cond || admin()).map(([id, lib]) => {
      const n = id === 'enseignants' ? attente.length : 0;
      return `<button role="tab" data-tab="${id}" aria-selected="${T.tab === id}" class="${T.tab === id ? 'active' : ''}">${lib}${n ? ` <span class="compteur">${n}</span>` : ''}</button>`; }).join('')}</nav>
    ${admin() && T.tab !== 'enseignants' && attente.length ? `<p class="mode-local">📨 ${attente.length} demande(s) de compte enseignant en attente : <button class="link" id="voirDemandes">voir les demandes</button></p>` : ''}
    ${admin() && T.tab !== 'catalogue' && T.catalogue.some((a) => a.actif && !a.configuree) ? `<p class="mode-local">⚠️ Une application n'a pas encore d'adresse : <button class="link" id="voirCatalogue">ouvrir l'onglet Applications</button></p>` : ''}
    <div id="corps"></div>`;
  app.querySelector('#btnActualiser').onclick = charger;
  const vd = app.querySelector('#voirDemandes'); if (vd) vd.onclick = () => { T.tab = 'enseignants'; vueTableau(); };
  const vc = app.querySelector('#voirCatalogue'); if (vc) vc.onclick = () => { T.tab = 'catalogue'; vueTableau(); };
  app.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { T.tab = b.dataset.tab; vueTableau(); }; });
  ({ apps: ongletApps, groupes: ongletGroupes, eleves: ongletEleves, ecoles: ongletEcoles, enseignants: ongletEnseignants, enligne: ongletEnLigne, stats: ongletStats, catalogue: ongletCatalogue, compte: ongletCompte })[T.tab]();
}

/* ---------- 📚 Mes applications : ouvrir l'espace enseignant d'une application ---------- */
function ongletApps() {
  const corps = document.getElementById('corps');
  const matieres = O.parMatiere(T.mesApps);
  corps.innerHTML = `
    <p class="muted">Ouvre l'espace enseignant d'une application : tu y arrives déjà connecté·e, avec seulement tes groupes. Pour revenir, utilise le bouton « Hub » de l'application.</p>
    ${matieres.length ? matieres.map((m) => `<h2 class="titre-section">${e(m.nom)}</h2><div class="app-grid">${m.apps.map((a) => `
      <button class="app-card" data-app="${e(a.id)}" ${a.configuree ? '' : 'disabled'}><span class="app-icone" aria-hidden="true">${e(a.icone)}</span>
        <span><b>${e(a.nom)}</b><small>${e(a.description)}</small>${a.configuree ? '' : '<small class="tag">Adresse à configurer</small>'}</span></button>`).join('')}</div>`).join('')
      : `<div class="card"><p>Aucune matière n'est associée à ton compte. ${admin() ? 'Ajoute d\'abord des applications dans l\'onglet 📦 Applications.' : 'Demande à l\'administrateur d\'ajouter une matière à ton compte.'}</p></div>`}`;
  corps.querySelectorAll('[data-app]').forEach((b) => {
    b.onclick = async () => {
      corps.querySelectorAll('[data-app]').forEach((x) => { x.disabled = true; });
      try { const r = await apiT('launchTeacher', { app: b.dataset.app }); O.ouvrirApplication(r.url, r.token); }
      catch (err) { toast(err.message, 'err', 4000); corps.querySelectorAll('[data-app]').forEach((x) => { x.disabled = false; }); }
    };
  });
}

/* ---------- 🏫 Groupes : un groupe peut avoir un enseignant par matière ---------- */
function ongletGroupes() {
  const corps = document.getElementById('corps');
  const actives = T.ecoles.filter((x) => x.actif);
  const proprios = (matiere) => [{ identifiant: 'admin', nom: 'Administrateur' }, ...T.enseignants.filter((x) => x.actif && (!matiere || (x.matieres || []).includes(matiere)))];
  const enseigne = (id, matiere) => id === 'admin' || ((T.enseignants || []).find((x) => x.identifiant === id) || { matieres: [] }).matieres.includes(matiere);
  // Matières que l'on pourrait ajouter à un groupe (affichées une seule fois par groupe : sur sa première ligne)
  const premiereLigne = {};
  const manquantes = (g) => {
    if (premiereLigne[g.groupe]) return [];
    premiereLigne[g.groupe] = true;
    const deja = T.groupes.filter((x) => x.groupe === g.groupe).map((x) => x.matiere);
    return T.matieres.filter((m) => !deja.includes(m.cle));
  };
  corps.innerHTML = `
    <form class="card form-inline" id="fGroupe">
      <h2>Créer un groupe</h2>
      ${actives.length && T.matieres.length ? `
      <label>École<select name="ecole" required>${actives.map((x) => `<option value="${e(x.id)}">${e(x.nom)}</option>`).join('')}</select></label>
      <label>Numéro<input name="numero" inputmode="numeric" maxlength="4" placeholder="201" required></label>
      <div class="choix-matieres" role="group" aria-label="Matières"><span>Matières</span><div class="chips-ligne">${T.matieres.map((m) => `<label class="chip"><input type="checkbox" name="matiere" value="${e(m.cle)}" checked><span>${e(m.nom)}</span></label>`).join('')}</div></div>
      ${admin() ? `<label>Enseignant<select name="proprietaire">${proprios().map((p) => `<option value="${e(p.identifiant)}">${e(p.nom)}</option>`).join('')}</select></label>` : ''}
      <button class="btn btn-primary">Créer</button>
      <p class="muted small">Les élèves entrent ce numéro avec leurs initiales. Un même groupe peut avoir un enseignant par matière (ex. le 201 en mathématique et en français) : les élèves gardent le même code et le même NIP. ${admin() ? 'L\'enseignant choisi reçoit les matières cochées qu\'il enseigne; change ensuite l\'enseignant de chaque matière dans le tableau ci-dessous.' : ''} « + Matière » ajoute une matière à un groupe existant. Toutes les applications de la matière sont offertes au départ; tu peux en retirer dans le tableau.</p>`
      : `<p class="mode-local">${admin() ? 'Crée d\'abord une école (onglet 🏛️ Écoles).' : 'Aucune école active ou aucune matière associée à ton compte : demande à l\'administrateur.'}</p>`}
    </form>
    <div class="card"><h2>${admin() ? 'Tous les groupes' : 'Mes groupes'}</h2>
      ${T.groupes.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Groupe</th><th>Matière</th><th>Enseignant</th><th>Élèves</th><th>Code de classe</th><th>Applications offertes</th><th></th></tr></thead><tbody>
      ${T.groupes.slice().sort((a, b) => (a.groupe + a.matiere).localeCompare(b.groupe + b.matiere)).map((g) => {
        const apps = T.apps.filter((a) => a.matiere === g.matiere && a.actif);
        return `<tr data-g="${e(g.groupe)}" data-m="${e(g.matiere)}">
        <td><b>${e(nomGroupe(g.groupe))}</b> <span class="muted small">${e(g.groupe)}</span></td>
        <td>${e(g.matiereNom)}</td>
        <td>${admin() ? `<select data-reattribuer>${proprios(g.matiere).map((p) => `<option value="${e(p.identifiant)}" ${p.identifiant === g.enseignant ? 'selected' : ''}>${e(p.nom)}</option>`).join('')}</select>` : e(g.nomEnseignant)}</td>
        <td>${g.eleves}</td>
        <td><button class="link code-classe" data-voircode="${e(g.groupe)}" title="Gérer dans l'onglet 🎓 Élèves">${e(g.codeClasse || '')}</button>${g.inscriptions === false ? ' <span title="Inscriptions fermées">🔒</span>' : ''}${g.libre ? ' <span class="muted small">(libre)</span>' : ''}</td>
        <td>${apps.length > 1 ? `<span class="app-chips">${apps.map((a) => `<label><input type="checkbox" data-appcase="${e(a.id)}" ${g.applications === '*' || g.applications.includes(a.id) ? 'checked' : ''}> ${e(a.icone)} ${e(a.nom)}</label>`).join('')}</span>` : apps.map((a) => `${e(a.icone)} ${e(a.nom)}`).join(', ') || '<span class="muted">—</span>'}</td>
        <td class="actions-cell">${manquantes(g).map((m) => `<button class="btn btn-sm btn-ghost" data-ajoutmatiere="${e(m.cle)}" data-groupe="${e(g.groupe)}" data-proprio="${e(enseigne(g.enseignant, m.cle) ? g.enseignant : 'admin')}" title="Mêmes élèves, mêmes codes et NIP">+ ${e(m.nom)}</button>`).join('')}<button class="btn btn-sm btn-ghost danger" data-supprimer>Supprimer</button></td></tr>`; }).join('')}
      </tbody></table></div>` : '<p class="muted">Aucun groupe pour l\'instant.</p>'}
      <p class="muted small">« Supprimer » retire ce groupe pour cette matière. Quand le groupe n'a plus aucune matière, les comptes (NIP) des élèves sont aussi retirés. Les résultats restent dans chaque application : exporte-les ou efface-les là-bas au besoin.</p>
    </div>`;
  const f = corps.querySelector('#fGroupe');
  if (f.querySelector('[name=numero]')) f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const fd = new FormData(f);
    const d = Object.fromEntries(fd);
    const mats = fd.getAll('matiere');
    if (!mats.length) { toast('Coche au moins une matière.', 'err'); return; }
    // Le 201 est le même groupe dans chaque matière : on le crée d'un coup pour chaque matière cochée.
    const faites = [], erreurs = [];
    for (const matiere of mats) {
      try { await apiT('createGroup', { ...d, matiere }); faites.push(matiere); } catch (err) { erreurs.push(err.message); }
    }
    if (faites.length) toast(`Groupe ${d.numero} créé (${faites.map((m) => (T.matieres.find((x) => x.cle === m) || {}).nom || m).join(', ')}).`, 'ok');
    if (erreurs.length) toast(erreurs.join(' '), 'err', 6000);
    charger();
  });
  // Admin : un enseignant ne reçoit que les matières qu'il enseigne (les autres pastilles sont désactivées)
  const selProprio = f.querySelector('[name=proprietaire]');
  if (selProprio) selProprio.onchange = () => f.querySelectorAll('[name=matiere]').forEach((cb) => {
    const ok = enseigne(selProprio.value, cb.value);
    cb.disabled = !ok; cb.checked = ok; cb.closest('label').classList.toggle('chip-off', !ok);
  });
  // Ajouter une matière à un groupe qui existe déjà (mêmes élèves, mêmes codes et NIP)
  corps.querySelectorAll('[data-ajoutmatiere]').forEach((b) => {
    b.onclick = async () => {
      const [ecole, numero] = b.dataset.groupe.split('-');
      try { await apiT('createGroup', { ecole, numero, matiere: b.dataset.ajoutmatiere, ...(admin() ? { proprietaire: b.dataset.proprio } : {}) }); toast('Matière ajoutée au groupe.', 'ok'); charger(); }
      catch (err) { toast(err.message, 'err', 5000); }
    };
  });
  corps.querySelectorAll('[data-voircode]').forEach((b) => { b.onclick = () => { T.groupeEleves = b.dataset.voircode; T.tab = 'eleves'; vueTableau(); }; });
  const cle = (b) => { const tr = b.closest('tr'); return { groupe: tr.dataset.g, matiere: tr.dataset.m }; };
  corps.querySelectorAll('[data-reattribuer]').forEach((sel) => { sel.onchange = async () => { try { await apiT('reassignGroup', { ...cle(sel), proprietaire: sel.value }); toast('Groupe réattribué.', 'ok'); charger(); } catch (err) { toast(err.message, 'err'); } }; });
  corps.querySelectorAll('[data-appcase]').forEach((cb) => {
    cb.onchange = async () => {
      const tr = cb.closest('tr');
      const toutes = [...tr.querySelectorAll('[data-appcase]')], cochees = toutes.filter((x) => x.checked).map((x) => x.dataset.appcase);
      if (!cochees.length) { cb.checked = true; toast('Garde au moins une application.', 'warn'); return; }
      try { await apiT('setGroupApps', { ...cle(cb), applications: cochees.length === toutes.length ? '*' : cochees }); toast('Applications du groupe mises à jour.', 'ok'); }
      catch (err) { cb.checked = !cb.checked; toast(err.message, 'err'); }
    };
  });
  corps.querySelectorAll('[data-supprimer]').forEach((b) => deuxClics(b, async () => { const r = await apiT('deleteGroup', cle(b)); toast(r.comptes ? `Groupe supprimé (${r.comptes} compte(s) élève retiré(s)).` : 'Groupe supprimé.', 'ok'); charger(); }, 'Supprimer vraiment?'));
}

/* ---------- 🎓 Élèves : code de classe, liste par groupe, numéros séquentiels, NIP, retraits ---------- */
/** Le code de classe en très gros, à projeter au tableau (Échap ou clic pour fermer). */
function projeterCode(groupe, code) {
  const d = document.createElement('div');
  d.className = 'projection-code'; d.tabIndex = 0; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Code de classe');
  d.innerHTML = `<p>${e(nomGroupe(groupe))} : code de classe</p><p class="projection-valeur">${e(code)}</p><p class="small">Va sur ${e(location.host)}, entre ton groupe et tes initiales, puis ce code.</p><p class="small muted">Clique ou appuie sur Échap pour fermer.</p>`;
  const fermer = () => { d.remove(); document.removeEventListener('keydown', touche); };
  const touche = (ev) => { if (ev.key === 'Escape') fermer(); };
  d.onclick = fermer; document.addEventListener('keydown', touche);
  document.body.append(d); d.focus();
}
function ongletEleves() {
  const corps = document.getElementById('corps');
  const groupes = [...new Set(T.groupes.map((g) => g.groupe))].sort();
  if (!groupes.length) { corps.innerHTML = '<div class="card"><p class="muted">Crée d\'abord un groupe (onglet 🏫 Groupes).</p></div>'; return; }
  if (!groupes.includes(T.groupeEleves)) T.groupeEleves = groupes[0];
  corps.innerHTML = `
    <div class="card form-inline">
      <label>Groupe<select id="selGroupe">${groupes.map((g) => `<option value="${e(g)}" ${g === T.groupeEleves ? 'selected' : ''}>${e(nomGroupe(g))} (${e(g)})</option>`).join('')}</select></label>
      <button class="btn btn-ghost" id="btnImprimer" type="button">🖨️ Imprimer la liste</button>
      <p class="muted small">Donne à chaque élève le numéro de ta liste de classe : les applications affichent ensuite « n° 12 · ESL-201-DL » et classent les élèves dans cet ordre. Les numéros sont les tiens : un·e collègue du même groupe a sa propre numérotation.</p>
    </div>
    <div id="listeEleves"><p class="muted">Chargement…</p></div>`;
  corps.querySelector('#selGroupe').onchange = (ev) => { T.groupeEleves = ev.target.value; chargerEleves(); };
  corps.querySelector('#btnImprimer').onclick = () => window.print();
  chargerEleves();
}
async function chargerEleves() {
  const zone = document.getElementById('listeEleves');
  try { afficherEleves(await apiT('listStudents', { groupe: T.groupeEleves })); }
  catch (err) { zone.innerHTML = ''; toast(err.message, 'err'); }
}
function afficherEleves(r) {
  const zone = document.getElementById('listeEleves');
  const L = r.eleves;
  const sansNum = L.filter((x) => !x.numero).length;
  const R = r.retires || [];
  zone.innerHTML = `<div class="card carte-code-classe">
      <div><p class="muted small">Code de classe du groupe ${e(r.groupe)}</p><p class="code-classe-grand">${e(r.codeClasse)}</p></div>
      <div class="form-inline">
        <button class="btn btn-sm btn-ghost" id="btnProjeter" type="button">📽️ Afficher en grand</button>
        <button class="btn btn-sm btn-ghost" id="btnNouveauCode" type="button">🔄 Nouveau code</button>
        <label class="chip"><input type="checkbox" id="cbInscriptions" ${r.inscriptions ? 'checked' : ''}><span>Inscriptions ouvertes</span></label>
        <label class="chip" title="Pour un groupe ouvert à tous (ex. HOME) : les élèves s'inscrivent sans code"><input type="checkbox" id="cbLibre" ${r.libre ? 'checked' : ''}><span>Inscription libre (sans code)</span></label>
      </div>
      <p class="muted small">Les élèves entrent ce code à leur <b>première connexion</b> (et quand tu réinitialises leur NIP). Ceux qui ont déjà un compte n'en ont pas besoin. Change le code s'il circule hors de la classe; ferme les inscriptions quand tout le groupe est inscrit. Le code est le même pour toutes les matières du groupe.</p>
    </div>
    <div class="card"><h2>${e(nomGroupe(r.groupe))} · ${L.length} élève(s)</h2>
    ${L.length ? `
    <div class="form-inline">
      <button class="btn btn-sm btn-ghost" id="btnSuite" ${sansNum ? '' : 'disabled'}>Numéroter les ${sansNum || ''} élève(s) sans numéro (à la suite)</button>
      <button class="btn btn-sm btn-ghost" id="btnAlpha">Tout renuméroter (ordre alphabétique des initiales)</button>
    </div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>N°</th><th>Élève</th><th>Compte</th><th>Dernière connexion</th><th></th></tr></thead><tbody>
    ${L.map((x) => `<tr data-code="${e(x.code)}">
      <td><input class="num-eleve" type="number" min="1" max="999" inputmode="numeric" value="${x.numero || ''}" aria-label="Numéro de ${e(x.code)}" style="width:4.5em"></td>
      <td><b>${e(x.initiales)}</b> <span class="muted small">${e(x.code)}</span></td>
      <td>${x.nipDefini ? '🔑 NIP défini' : '⚠️ aucun NIP (en choisira un à sa prochaine connexion)'}</td>
      <td>${x.derniereConnexion ? e(O.fmtDate(x.derniereConnexion)) : '<span class="muted">jamais</span>'}</td>
      <td class="actions-cell">${x.nipDefini ? '<button class="btn btn-sm btn-ghost" data-reset>Réinitialiser le NIP</button>' : ''}<button class="btn btn-sm btn-ghost danger" data-retirer>Retirer du groupe</button></td></tr>`).join('')}
    </tbody></table></div>
    <p class="form-error" id="errNum" role="alert"></p>
    <button class="btn btn-primary" id="btnSauverNum">Enregistrer les numéros</button>
    <p class="muted small">Les élèves apparaissent ici après leur première connexion au hub. Réinitialiser un NIP garde toute la progression : l'élève en choisit un nouveau à sa prochaine connexion (avec le code de classe).
      « Retirer du groupe » (élève parti ou inscrit par erreur) bloque son compte et le cache des listes et des statistiques des applications; ses résultats sont conservés et tu peux le restaurer.</p>`
    : '<p class="muted">Aucun·e élève ne s\'est encore connecté·e dans ce groupe.</p>'}
    ${R.length ? `<details class="retires"><summary>Élèves retirés (${R.length})</summary>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Élève</th><th>Retiré le</th><th>Par</th><th></th></tr></thead><tbody>
      ${R.map((x) => `<tr data-code="${e(x.code)}"><td><b>${e(x.initiales)}</b> <span class="muted small">${e(x.code)}</span></td><td>${e(O.fmtDate(x.retireLe))}</td><td>${e(x.retirePar)}</td>
        <td class="actions-cell"><button class="btn btn-sm btn-ghost" data-restaurer>Restaurer</button>${admin() ? '<button class="btn btn-sm btn-ghost danger" data-purger>Supprimer définitivement</button>' : ''}</td></tr>`).join('')}
      </tbody></table></div>
      ${admin() ? '<p class="muted small">« Supprimer définitivement » efface le compte et toutes ses données dans chaque application (résultats, minitests, progression). Impossible à annuler.</p>' : ''}</details>` : ''}</div>`;
  zone.querySelector('#btnProjeter').onclick = () => projeterCode(r.groupe, r.codeClasse);
  deuxClics(zone.querySelector('#btnNouveauCode'), async () => {
    try { const x = await apiT('newClassCode', { groupe: r.groupe }); toast(`Nouveau code : ${x.codeClasse}. L'ancien ne fonctionne plus.`, 'ok', 5000); chargerEleves(); }
    catch (err) { toast(err.message, 'err'); }
  }, 'Changer le code?');
  zone.querySelector('#cbLibre').onchange = async (ev) => {
    try { const x = await apiT('setRegistration', { groupe: r.groupe, libre: ev.target.checked }); toast(x.libre ? 'Inscription libre : aucun code demandé dans ce groupe.' : 'Le code de classe est de nouveau exigé.', 'ok', 4000); }
    catch (err) { ev.target.checked = !ev.target.checked; toast(err.message, 'err'); }
  };
  zone.querySelector('#cbInscriptions').onchange = async (ev) => {
    try { const x = await apiT('setRegistration', { groupe: r.groupe, ouvertes: ev.target.checked }); toast(x.inscriptions ? 'Inscriptions ouvertes.' : 'Inscriptions fermées : aucun nouveau compte dans ce groupe.', 'ok'); }
    catch (err) { ev.target.checked = !ev.target.checked; toast(err.message, 'err'); }
  };
  zone.querySelectorAll('[data-restaurer]').forEach((b) => { b.onclick = async () => {
    try { await apiT('restoreStudent', { code: b.closest('tr').dataset.code }); toast('Élève restauré (redonne-lui son numéro au besoin).', 'ok'); chargerEleves(); }
    catch (err) { toast(err.message, 'err'); }
  }; });
  zone.querySelectorAll('[data-purger]').forEach((b) => deuxClics(b, async () => {
    const r2 = await apiT('purgeStudent', { code: b.closest('tr').dataset.code }, 120000);
    toast(`Élève supprimé définitivement (${r2.supprimees} donnée(s) effacée(s) dans les applications).`, 'ok', 5000); chargerEleves();
  }, 'Effacer tout? Irréversible'));
  zone.querySelectorAll('[data-retirer]').forEach((b) => deuxClics(b, async () => {
    try { await apiT('removeStudent', { code: b.closest('tr').dataset.code }); toast('Élève retiré du groupe. Tu peux le restaurer plus bas.', 'ok'); chargerEleves(); }
    catch (err) { toast(err.message, 'err'); }
  }, 'Retirer vraiment?'));
  if (!L.length) return;
  const champs = () => [...zone.querySelectorAll('tr[data-code]')].map((tr) => ({ code: tr.dataset.code, input: tr.querySelector('.num-eleve') }));
  zone.querySelector('#btnSuite').onclick = () => {
    const cs = champs(); let max = Math.max(0, ...cs.map((c) => Number(c.input.value) || 0));
    cs.filter((c) => !c.input.value).sort((a, b) => a.code.localeCompare(b.code)).forEach((c) => { c.input.value = ++max; });
    toast('Numéros proposés : vérifie puis enregistre.', 'info');
  };
  zone.querySelector('#btnAlpha').onclick = () => {
    champs().sort((a, b) => a.code.localeCompare(b.code)).forEach((c, i) => { c.input.value = i + 1; });
    toast('Numéros proposés par ordre alphabétique des initiales : ajuste au besoin selon ta liste, puis enregistre.', 'info', 4500);
  };
  zone.querySelector('#btnSauverNum').onclick = async () => {
    const numeros = {}; champs().forEach((c) => { numeros[c.code] = c.input.value === '' ? null : Number(c.input.value); });
    const err = zone.querySelector('#errNum'); err.textContent = '';
    try { afficherEleves(await apiT('saveNumbers', { groupe: r.groupe, numeros })); toast('Numéros enregistrés.', 'ok'); }
    catch (x) { err.textContent = x.message; }
  };
  zone.querySelectorAll('[data-reset]').forEach((b) => deuxClics(b, async () => {
    await apiT('resetStudentPin', { code: b.closest('tr').dataset.code }); toast('NIP réinitialisé : l\'élève en choisira un nouveau.', 'ok'); chargerEleves();
  }, 'Réinitialiser vraiment?'));
}

/* ---------- 🏛️ Écoles (administrateur) ---------- */
function ongletEcoles() {
  const corps = document.getElementById('corps');
  corps.innerHTML = `
    <form class="card form-inline" id="fEcole"><h2>Ajouter une école</h2>
      <label>Code court<input name="id" maxlength="6" placeholder="ESL" style="text-transform:uppercase" required></label>
      <label>Nom visible par les élèves<input name="nom" maxlength="80" placeholder="École secondaire du Lac" required></label>
      <button class="btn btn-primary">Ajouter</button>
      <p class="muted small">Le code (2 à 6 lettres ou chiffres) fait partie du code des élèves (ex. ESL-201-DL) : il ne change plus. Le nom peut être modifié.</p>
    </form>
    <div class="card"><h2>Écoles</h2>
      ${T.ecoles.length ? `<table class="tbl"><thead><tr><th>Code</th><th>Nom</th><th>Groupes</th><th>Active</th><th></th></tr></thead><tbody>
      ${T.ecoles.map((x) => `<tr><td><code class="code">${e(x.id)}</code></td>
        <td><input class="inline-input" data-renommer="${e(x.id)}" value="${e(x.nom)}" maxlength="80"></td><td>${x.groupes}</td>
        <td><label class="switch"><input type="checkbox" data-active="${e(x.id)}" ${x.actif ? 'checked' : ''}><span>${x.actif ? 'oui' : 'non'}</span></label></td>
        <td>${x.groupes ? '' : `<button class="btn btn-sm btn-ghost danger" data-suppr="${e(x.id)}">Supprimer</button>`}</td></tr>`).join('')}
      </tbody></table>` : '<p class="muted">Aucune école. Ajoute tes écoles avant de créer des groupes.</p>'}
    </div>`;
  corps.querySelector('#fEcole').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const d = Object.fromEntries(new FormData(ev.target));
    try { await apiT('saveSchool', { nouveau: true, id: d.id.toUpperCase(), nom: d.nom }); toast('École ajoutée.', 'ok'); charger(); } catch (err) { toast(err.message, 'err'); }
  });
  corps.querySelectorAll('[data-renommer]').forEach((inp) => { inp.onchange = async () => { try { await apiT('saveSchool', { id: inp.dataset.renommer, nom: inp.value }); toast('Nom modifié.', 'ok'); } catch (err) { toast(err.message, 'err'); } }; });
  corps.querySelectorAll('[data-active]').forEach((cb) => { cb.onchange = async () => { try { await apiT('saveSchool', { id: cb.dataset.active, actif: cb.checked }); charger(); } catch (err) { toast(err.message, 'err'); } }; });
  corps.querySelectorAll('[data-suppr]').forEach((b) => deuxClics(b, async () => { await apiT('deleteSchool', { id: b.dataset.suppr }); toast('École supprimée.', 'ok'); charger(); }));
}

/* ---------- 🟢 En ligne (administrateur) : élèves actifs dans les 10 dernières minutes, toutes applications ---------- */
let minuterieEnLigne = null;
function ongletEnLigne() {
  const corps = document.getElementById('corps');
  corps.innerHTML = '<div class="card"><p class="muted">Recherche des élèves en ligne…</p></div>';
  const depuis = (iso) => { const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000)); return m < 1 ? 'à l\'instant' : `il y a ${m} min`; };
  const groupeDe = (code) => String(code).split('-').slice(0, 2).join('-');
  const tableau = (eleves) => `<table class="tbl"><thead><tr><th>Code</th><th>Groupe</th><th>Dernière activité</th></tr></thead><tbody>
    ${eleves.map((x) => `<tr><td><code class="code">${e(x.code)}</code></td><td>${e(nomGroupe(groupeDe(x.code)))}</td><td>${e(depuis(x.vu))}</td></tr>`).join('')}</tbody></table>`;
  const charger = async () => {
    if (T.tab !== 'enligne' || !document.getElementById('corps')) { clearInterval(minuterieEnLigne); minuterieEnLigne = null; return; }
    let r;
    try { r = await apiT('onlineNow', {}, 30000); } catch (err) { corps.innerHTML = `<div class="card"><p class="muted">${e(err.message)}</p></div>`; return; }
    if (T.tab !== 'enligne') return;
    const actives = r.apps.filter((a) => a.eleves.length).sort((a, b) => b.eleves.length - a.eleves.length);
    const enPanne = r.apps.filter((a) => a.erreur);
    corps.innerHTML = `
      <div class="card"><h2>🟢 ${r.total} élève${r.total > 1 ? 's' : ''} en ligne</h2>
        <p class="muted small">Actifs dans les ${r.minutes} dernières minutes (connexion ou activité). Mis à jour à ${new Date(r.le).toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' })}, actualisé chaque minute. Rien n'est conservé.</p>
        <p>${r.apps.map((a) => `<span class="pastille">${e(a.nom)} : <strong>${a.erreur ? '?' : a.eleves.length}</strong></span>`).join(' · ')}${r.hub.length ? ` · <span class="pastille">Page d'accueil : <strong>${r.hub.length}</strong></span>` : ''}</p>
        ${enPanne.length ? `<p class="muted small">⚠️ Sans réponse : ${enPanne.map((a) => `${e(a.nom)} (${e(a.erreur)})`).join(', ')}. Une application pas encore mise à jour répond « Action inconnue ».</p>` : ''}
      </div>
      ${actives.map((a) => `<div class="card"><h2>${e(a.nom)} · ${a.eleves.length}</h2>${tableau(a.eleves)}</div>`).join('')}
      ${r.hub.length ? `<div class="card"><h2>Connexions à la page d'accueil · ${r.hub.length}</h2>${tableau(r.hub)}</div>` : ''}
      ${!r.total ? '<div class="card"><p class="muted">Personne en ce moment.</p></div>' : ''}`;
  };
  charger();
  clearInterval(minuterieEnLigne);
  minuterieEnLigne = setInterval(charger, 60000);
}

/* ---------- 📊 Statistiques (administrateur) : utilisation par jour, toutes applications ---------- */
let periodeStats = 30;
function ongletStats() {
  const corps = document.getElementById('corps');
  corps.innerHTML = '<div class="card"><p class="muted">Calcul des statistiques…</p></div>';
  const duree = (min) => (min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}` : `${min} min`);
  const dateFr = (j) => new Date(j + 'T12:00:00').toLocaleDateString('fr-CA', { weekday: 'short', day: 'numeric', month: 'short' });
  (async () => {
    let r;
    try { r = await apiT('usageStats', { jours: periodeStats }, 60000); } catch (err) { corps.innerHTML = `<div class="card"><p class="muted">${e(err.message)}</p></div>`; return; }
    if (T.tab !== 'stats') return;
    const apps = r.apps.filter((a) => !a.erreur || r.lignes.some((l) => a.id in l.apps));
    const max = Math.max(1, ...r.lignes.map((l) => l.eleves ?? Object.values(l.apps).reduce((x, y) => x + y, 0)));
    const val = (v) => (v === null || v === undefined ? '—' : v);
    const tuile = (n, lib) => `<div class="card" style="flex:1;min-width:10rem;margin:0"><p style="font-size:1.8rem;font-weight:800;margin:0">${n}</p><p class="muted small" style="margin:0">${lib}</p></div>`;
    corps.innerHTML = `
      <div class="card"><h2>📊 Utilisation</h2>
        <p><label>Période <select id="periode">${[7, 30, 90, 365].map((n) => `<option value="${n}" ${n === periodeStats ? 'selected' : ''}>${n} derniers jours</option>`).join('')}</select></label>
          <button class="btn btn-sm btn-ghost" id="csvStats">⬇️ CSV</button></p>
        <div style="display:flex;gap:.8rem;flex-wrap:wrap">
          ${tuile(r.resume.eleves7, 'élèves différents, 7 derniers jours')}${tuile(r.resume.eleves30, 'élèves différents, 30 derniers jours')}
          ${tuile(duree(r.resume.minutes), 'temps actif total sur la période')}${tuile(r.resume.joursActifs, 'jours avec activité')}
        </div>
        <p class="muted small">Un élève compte une seule fois par jour, même s'il utilise plusieurs applications. Le temps actif est celui où l'élève touche, clique ou tape (pas une page laissée ouverte). Les statistiques commencent à la mise en ligne de cet onglet. Le détail par élève est effacé après 35 jours : au-delà, seuls les totaux par application restent (« — » pour les élèves différents).</p>
        ${r.apps.filter((a) => a.erreur).length ? `<p class="muted small">⚠️ Sans réponse : ${r.apps.filter((a) => a.erreur).map((a) => `${e(a.nom)} (${e(a.erreur)})`).join(', ')}.</p>` : ''}
      </div>
      <div class="card" style="overflow-x:auto">${r.lignes.length ? `<table class="tbl"><thead><tr><th>Jour</th><th>Élèves différents</th><th>Groupes actifs</th><th>Temps actif</th><th>Inscriptions</th>${apps.map((a) => `<th>${e(a.nom)}</th>`).join('')}</tr></thead><tbody>
        ${r.lignes.map((l) => { const n = l.eleves ?? Object.values(l.apps).reduce((x, y) => x + y, 0);
          return `<tr><td style="white-space:nowrap">${e(dateFr(l.jour))}</td>
          <td><span style="display:inline-block;height:.7em;width:${Math.round((n / max) * 6)}rem;background:var(--primary);border-radius:3px;margin-right:.4rem"></span>${val(l.eleves)}</td>
          <td>${val(l.groupes)}</td><td>${duree(l.minutes)}</td><td>${l.inscriptions || ''}</td>${apps.map((a) => `<td>${l.apps[a.id] || ''}</td>`).join('')}</tr>`; }).join('')}
      </tbody></table>` : '<p class="muted">Aucune activité enregistrée pour cette période.</p>'}</div>`;
    corps.querySelector('#periode').onchange = (ev) => { periodeStats = Number(ev.target.value); ongletStats(); };
    corps.querySelector('#csvStats').onclick = () => {
      const tete = ['jour', 'eleves_differents', 'groupes_actifs', 'minutes_actives', 'inscriptions', ...apps.map((a) => a.nom)];
      const csv = [tete, ...r.lignes.map((l) => [l.jour, l.eleves ?? '', l.groupes ?? '', l.minutes, l.inscriptions, ...apps.map((a) => l.apps[a.id] || 0)])]
        .map((ligne) => ligne.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\r\n');
      const lien = document.createElement('a');
      lien.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
      lien.download = `statistiques-${r.lignes[0]?.jour || 'vide'}.csv`; lien.click(); setTimeout(() => URL.revokeObjectURL(lien.href), 5000);
    };
  })();
}

/* ---------- 🧑‍🏫 Enseignants (administrateur) ---------- */
function ongletEnseignants() {
  const corps = document.getElementById('corps');
  const attente = T.enseignants.filter((x) => x.enAttente);
  const comptes = T.enseignants.filter((x) => !x.enAttente);
  corps.innerHTML = `
    ${attente.length ? `<div class="card demandes"><h2>📨 Demandes en attente (${attente.length})</h2>
      <table class="tbl"><thead><tr><th>Nom</th><th>Identifiant</th><th>École indiquée</th><th>Matières</th><th>Courriel</th><th>Demandé le</th><th></th></tr></thead><tbody>
      ${attente.map((x) => `<tr data-id="${e(x.identifiant)}"><td><b>${e(x.nom)}</b></td><td><code>${e(x.identifiant)}</code></td><td>${e(x.ecole)}</td>
        <td>${caseMatieres(T.matieres, x.matieres)}</td><td>${e(x.courriel) || '<span class="muted">—</span>'}</td><td class="muted">${O.fmtDate(x.creeLe)}</td>
        <td class="actions-cell"><button class="btn btn-sm btn-primary" data-approuver>✓ Approuver</button><button class="btn btn-sm btn-ghost danger" data-refuser>Refuser</button></td></tr>`).join('')}
      </tbody></table><p class="muted small">Approuver active le compte avec les matières cochées${attente.some((x) => x.courriel) ? ' et envoie un courriel à l\'enseignant s\'il en a donné un' : ''}. Refuser supprime la demande.</p></div>` : ''}
    <form class="card form-inline" id="fEns"><h2>Ajouter un enseignant</h2>
      <label>Nom<input name="nom" maxlength="60" placeholder="Mme Roy" required></label>
      <label>Identifiant<input name="identifiant" maxlength="20" placeholder="mroy" autocapitalize="off" required></label>
      <label>NIP de départ<input name="pin" inputmode="numeric" maxlength="8" placeholder="4 à 8 chiffres" required></label>
      <label>Matières ${caseMatieres(T.matieres, [])}</label>
      <button class="btn btn-primary">Ajouter</button>
      <p class="muted small">Un seul compte par enseignant, même s'il enseigne plusieurs matières : coche-les ici. Chaque enseignant ne voit que ses groupes.</p>
    </form>
    <div class="card"><h2>Comptes enseignants</h2>
      ${comptes.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Nom</th><th>Identifiant</th><th>Matières</th><th>Groupes</th><th>Actif</th><th>Nouveau NIP</th><th></th></tr></thead><tbody>
      ${comptes.map((x) => `<tr data-id="${e(x.identifiant)}"><td>${e(x.nom)}</td><td><code>${e(x.identifiant)}</code></td>
        <td>${caseMatieres(T.matieres, x.matieres)}</td>
        <td>${(x.groupes || []).length ? e((x.groupes || []).join(', ')) : '—'}</td>
        <td><label class="switch"><input type="checkbox" data-actif="${e(x.identifiant)}" ${x.actif ? 'checked' : ''}><span>${x.actif ? 'oui' : 'non'}</span></label></td>
        <td><form class="mini-form" data-nip="${e(x.identifiant)}"><input name="pin" inputmode="numeric" maxlength="8" placeholder="NIP"><button class="btn btn-sm btn-ghost">OK</button></form></td>
        <td>${(x.groupes || []).length ? '' : `<button class="btn btn-sm btn-ghost danger" data-suppr="${e(x.identifiant)}">Supprimer</button>`}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted">Aucun compte enseignant pour l\'instant.</p>'}
    </div>`;
  corps.querySelector('#fEns').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = ev.target, d = Object.fromEntries(new FormData(f));
    try { await apiT('saveTeacher', { nouveau: true, nom: d.nom, pin: d.pin, identifiant: d.identifiant.toLowerCase(), matieres: lireCases(f) }); toast('Compte créé.', 'ok'); charger(); } catch (err) { toast(err.message, 'err'); }
  });
  corps.querySelectorAll('tr[data-id]').forEach((tr) => {
    if (tr.closest('.demandes')) return;
    tr.querySelectorAll('input[name="matieres"]').forEach((cb) => { cb.onchange = async () => {
      try { await apiT('saveTeacher', { identifiant: tr.dataset.id, matieres: lireCases(tr) }); toast('Matières modifiées.', 'ok'); } catch (err) { cb.checked = !cb.checked; toast(err.message, 'err'); } }; });
  });
  corps.querySelectorAll('[data-actif]').forEach((cb) => { cb.onchange = async () => { try { await apiT('saveTeacher', { identifiant: cb.dataset.actif, actif: cb.checked }); charger(); } catch (err) { toast(err.message, 'err'); } }; });
  corps.querySelectorAll('form[data-nip]').forEach((f) => f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try { await apiT('saveTeacher', { identifiant: f.dataset.nip, pin: f.pin.value.trim() }); toast('Nouveau NIP enregistré.', 'ok'); f.reset(); } catch (err) { toast(err.message, 'err'); }
  }));
  corps.querySelectorAll('[data-suppr]').forEach((b) => deuxClics(b, async () => { await apiT('deleteTeacher', { identifiant: b.dataset.suppr }); toast('Compte supprimé.', 'ok'); charger(); }));
  corps.querySelectorAll('[data-approuver]').forEach((b) => { b.onclick = async () => {
    const tr = b.closest('tr'); b.disabled = true;
    try { await apiT('saveTeacher', { identifiant: tr.dataset.id, matieres: lireCases(tr), actif: true }); toast('Compte approuvé : l\'enseignant peut maintenant se connecter.', 'ok'); charger(); } catch (err) { toast(err.message, 'err'); b.disabled = false; } }; });
  corps.querySelectorAll('[data-refuser]').forEach((b) => deuxClics(b, async () => { await apiT('deleteTeacher', { identifiant: b.closest('tr').dataset.id }); toast('Demande refusée.', 'ok'); charger(); }, 'Refuser vraiment?'));
}

/* ---------- 📦 Applications (administrateur) : le catalogue ---------- */
function ongletCatalogue() {
  const corps = document.getElementById('corps');
  const champs = (a) => `
      <label>Icône<input name="icone" maxlength="4" value="${e(a.icone || '📘')}" style="width:4rem"></label>
      <label>Nom<input name="nom" maxlength="60" value="${e(a.nom || '')}" required></label>
      <label>Clé de la matière<input name="matiere" maxlength="12" value="${e(a.matiere || '')}" placeholder="math" required style="width:7rem"></label>
      <label>Nom de la matière<input name="matiereNom" maxlength="40" value="${e(a.matiereNom || '')}" placeholder="Mathématique"></label>
      <label style="flex:1 1 100%">Description<input name="description" maxlength="160" value="${e(a.description || '')}"></label>
      <label style="flex:1 1 100%">Adresse de l'application (https://…)<input name="url" value="${e(a.url || '')}" placeholder="https://moncompte.github.io/algebre-sec2/"></label>
      <label style="flex:1 1 100%">Adresse de l'espace enseignant <em>(vide = enseignant.html dans l'application)</em><input name="urlEns" value="${e(a.urlEns || '')}"></label>
      <label>Ordre<input name="ordre" type="number" min="1" max="99" value="${e(a.ordre || '')}" style="width:5rem"></label>
      <label class="switch" style="flex-direction:row;align-items:center"><input type="checkbox" name="actif" ${a.actif === false ? '' : 'checked'}><span>Active</span></label>`;
  corps.innerHTML = `
    <p class="muted">Le catalogue décide des applications offertes. Une nouvelle application demande ici une ligne, plus le branchement décrit dans le README (secret + quelques lignes de code).</p>
    ${T.catalogue.map((a) => `<form class="card form-inline" data-app="${e(a.id)}"><h2>${e(a.icone)} ${e(a.nom)} <code>${e(a.id)}</code> ${a.configuree ? '' : '<span class="tag" style="color:var(--mid)">adresse à configurer</span>'}</h2>${champs(a)}
      <button class="btn btn-primary">Enregistrer</button><button type="button" class="btn btn-ghost danger" data-suppr="${e(a.id)}">Retirer du catalogue</button></form>`).join('')}
    <form class="card form-inline" id="fNouvelle"><h2>Ajouter une application</h2>
      <label>Identifiant<input name="id" maxlength="20" placeholder="fractions" autocapitalize="off" required style="width:9rem"></label>${champs({})}
      <button class="btn btn-primary">Ajouter</button></form>`;
  const lire = (f) => { const d = Object.fromEntries(new FormData(f)); d.actif = f.querySelector('[name=actif]').checked; d.ordre = Number(d.ordre) || undefined; return d; };
  corps.querySelectorAll('form[data-app]').forEach((f) => {
    f.addEventListener('submit', async (ev) => { ev.preventDefault(); try { await apiT('saveApp', { ...lire(f), id: f.dataset.app }); toast('Application enregistrée.', 'ok'); charger(); } catch (err) { toast(err.message, 'err'); } });
    deuxClics(f.querySelector('[data-suppr]'), async () => { await apiT('deleteApp', { id: f.dataset.app }); toast('Application retirée.', 'ok'); charger(); }, 'Retirer vraiment?');
  });
  corps.querySelector('#fNouvelle').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try { await apiT('saveApp', { ...lire(ev.target), id: ev.target.id.value.trim().toLowerCase(), nouveau: true }); toast('Application ajoutée.', 'ok'); charger(); } catch (err) { toast(err.message, 'err'); }
  });
}

/* ---------- ⚙️ Mon compte ---------- */
function ongletCompte() {
  const corps = document.getElementById('corps');
  const long = admin();
  corps.innerHTML = `
    <form class="card form-inline" id="fMonNip"><h2>Changer mon NIP</h2>
      <label>Nouveau NIP ${long ? '(10 à 12 chiffres)' : '(4 à 8 chiffres)'}<input name="n1" type="password" inputmode="numeric" maxlength="${long ? 12 : 8}" required></label>
      <label>Confirme<input name="n2" type="password" inputmode="numeric" maxlength="${long ? 12 : 8}" required></label>
      <button class="btn btn-primary">Enregistrer</button>
      <p class="muted small">Ce NIP sert pour le hub et pour toutes les applications.</p></form>`;
  const f = corps.querySelector('#fMonNip');
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (f.n1.value !== f.n2.value) { toast('Les deux NIP ne sont pas identiques.', 'err'); return; }
    try { await apiT('changePin', { nouveau: f.n1.value }); toast('NIP modifié.', 'ok'); f.reset(); } catch (err) { toast(err.message, 'err'); }
  });
}

/* ================= Démarrage ================= */
if (T.token && T.session) charger(); else vueConnexion();
