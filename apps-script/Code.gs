/** @OnlyCurrentDoc  (le script n'a accès qu'à CETTE feuille, pas à tes autres fichiers Google) */

/**
 * ============================================================
 *  HUB D'ENTRAÎNEMENT — identité, groupes, accès aux applications
 *  À coller dans : Extensions > Apps Script (depuis une NOUVELLE feuille Google)
 * ============================================================
 *  Le hub est le seul endroit qui connaît les personnes :
 *   - élèves : école + groupe + initiales + NIP (4 chiffres), une seule connexion;
 *   - enseignants : un compte, avec une ou plusieurs MATIÈRES;
 *   - administrateur (identifiant « admin »).
 *  Il connaît aussi les GROUPES (un groupe peut avoir un enseignant par matière)
 *  et le CATALOGUE des applications (onglet « Applications »).
 *
 *  Quand une personne ouvre une application, le hub lui remet un JETON SIGNÉ
 *  (HMAC-SHA256, secret partagé). Chaque application vérifie la signature :
 *  aucun appel entre scripts, aucune nouvelle connexion.
 *  Les résultats et la progression restent dans la feuille de chaque application.
 * ============================================================
 *  Première installation :
 *  1. Colle ce code, enregistre (💾), recharge la feuille : le menu « Hub » apparaît.
 *  2. Menu Hub > « 1. Préparer la feuille ».
 *  3. Menu Hub > « 2. Définir ou changer le NIP administrateur ».
 *  4. Menu Hub > « 3. Afficher le secret des applications » (à coller dans chaque application).
 *  5. Déployer > Nouveau déploiement > Application Web (Exécuter en tant que : Moi / Accès : Tout le monde).
 *  6. Copie l'URL (…/exec) dans js/config.js du site du hub.
 * ============================================================
 */

const F_ECOLES = 'Écoles';
const F_GRP = 'Groupes';
const F_ENS = 'Enseignants';
const F_ELEVES = 'Élèves';
const F_APPS = 'Applications';
const F_RAPPORT = 'Rapport-import';
const E_ECOLES = ['ID (ne pas modifier)', 'Nom', 'Active', 'Créée le'];
const E_GRP = ['Groupe (ÉCOLE-numéro)', 'Matière (clé)', 'Enseignant (identifiant)', 'Applications (* = toutes celles de la matière)', 'Créé le'];
const E_ENS = ['Identifiant', 'Nom', 'Empreinte du NIP (ne pas modifier)', 'Sel (ne pas modifier)', 'Actif', 'Créé le', 'Demande (en attente = à approuver)', 'École indiquée', 'Courriel (facultatif)', 'Matières (clés séparées par des virgules)'];
const E_ELEVES = ['Code', 'Empreinte du NIP (ne pas modifier)', 'Sel (ne pas modifier)', 'Jetons (ne pas modifier)', 'Dernière connexion', 'Créé le'];
const E_APPS = ['ID (ne pas modifier)', 'Matière (clé)', 'Matière (nom)', 'Nom de l\'application', 'Description', 'Icône', 'Adresse de l\'application (élève)', 'Adresse de l\'espace enseignant (vide = enseignant.html)', 'Active', 'Ordre'];
const RX_ECOLE = /^[A-Z0-9]{2,6}$/;
const RX_GROUPE = /^[A-Z0-9]{2,6}-\d{1,4}$/;
const RX_CODE = /^([A-Z0-9]{2,6}-\d{1,4})-[A-Z]{2,4}\d?$/;
const RX_MATIERE = /^[a-z0-9]{2,12}$/;
const RX_APPID = /^[a-z0-9]{2,20}$/;
const DUREE_JETON_ELEVE = 180 * 86400000;      // jeton d'appareil : 180 jours
const DUREE_SESSION = 21600;                   // session enseignant : 6 heures (maximum du cache)
const DUREE_JETON_APP_ELEVE = 12 * 3600000;    // jeton remis à une application (élève) : 12 heures
const DUREE_JETON_APP_ENS = 6 * 3600000;       // jeton remis à une application (enseignant) : 6 heures
const ADMIN = 'admin';
const RX_NIP_ADMIN = /^\d{10,12}$/;
const MAX_ECHECS = 5;
const VERSION_HUB = 1;

/* ================= Menu dans la feuille ================= */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Hub')
    .addItem('1. Préparer la feuille', 'preparerFeuille')
    .addItem('2. Définir ou changer le NIP administrateur', 'definirNip')
    .addItem('3. Afficher le secret des applications', 'afficherSecret')
    .addItem('4. Importer les exports des anciennes applications', 'importerExports')
    .addItem('5. Courriel pour les demandes de comptes', 'definirCourriel')
    .addItem('6. Tester l\'envoi d\'un courriel', 'testerCourriel')
    .addToUi();
}

function preparerFeuille() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const feuilles = [feuille_(F_APPS, E_APPS), feuille_(F_ECOLES, E_ECOLES), feuille_(F_GRP, E_GRP), feuille_(F_ENS, E_ENS), feuille_(F_ELEVES, E_ELEVES)];
  completerEntetes_(feuilles[3], E_ENS);
  feuilles.forEach(function (f) {
    f.setFrozenRows(1);
    f.getRange(1, 1, 1, f.getLastColumn()).setFontWeight('bold').setBackground('#eef0ff');
  });
  if (feuilles[0].getLastRow() < 2) { // catalogue de départ : les trois applications existantes
    [['algebre', 'math', 'Mathématique', 'Algèbre²', 'Entraînement en algèbre — 2e secondaire', '➗', 'https://VOTRE-COMPTE.github.io/algebre-sec2/', '', true, 1],
     ['plume', 'fr', 'Français', 'Plume', 'Grammaire, conjugaison et accords — 5e année à 2e secondaire', '🪶', 'https://VOTRE-COMPTE.github.io/plume-francais/', '', true, 2],
     ['verbes', 'en', 'Anglais', 'Verbes irréguliers', 'Pratique des verbes irréguliers anglais', '🗣️', 'https://VOTRE-COMPTE.github.io/irregular-verbs/', '', true, 3]]
      .forEach(function (r) { feuilles[0].appendRow(r); });
  }
  const defaut = ss.getSheetByName('Feuille 1') || ss.getSheetByName('Sheet1');
  if (defaut && defaut.getLastRow() === 0 && ss.getSheets().length > 5) ss.deleteSheet(defaut);
  SpreadsheetApp.getUi().alert('✅ Feuille du hub prête (Applications, Écoles, Groupes, Enseignants, Élèves).\n\n' +
    'Suite : menu « Hub » > « 2. Définir ou changer le NIP administrateur », puis « 3. Afficher le secret des applications ».\n' +
    'Les adresses des applications (onglet Applications) se modifient aussi dans l\'espace administrateur du site.');
}

function definirNip() {
  const ui = SpreadsheetApp.getUi();
  const r = ui.prompt('NIP administrateur', 'Choisis un NIP de 10 à 12 chiffres (identifiant de connexion : admin).\nÉvite les suites faciles (1234567890, ta date de naissance…).', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  const nip = r.getResponseText().trim();
  if (!RX_NIP_ADMIN.test(nip)) { ui.alert('Le NIP administrateur doit contenir de 10 à 12 chiffres. Recommence.'); return; }
  enregistrerNipAdmin_(nip);
  ui.alert('🔑 NIP administrateur enregistré (chiffré dans les propriétés du script).\nConnexion sur le site : identifiant « admin » + ce NIP.');
}

function afficherSecret() {
  const ui = SpreadsheetApp.getUi();
  const p = PropertiesService.getScriptProperties();
  let s = p.getProperty('HUB_SECRET');
  const neuf = !s;
  if (!s) { s = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''); p.setProperty('HUB_SECRET', s); }
  ui.alert('🔐 Secret des applications' + (neuf ? ' (nouveau)' : '') + '\n\n' + s + '\n\n' +
    'Copie-le, puis colle-le dans chaque application : feuille de l\'application > menu de l\'application > « 🔗 Coller le secret du hub ».\n' +
    '⚠️ Ne le mets jamais dans GitHub ni dans un courriel. Quiconque le connaît peut fabriquer de faux jetons.\n' +
    'Si tu le perds ou qu\'il fuit : change-le dans Paramètres du projet > Propriétés du script (HUB_SECRET), puis recolle-le partout.');
}

function definirCourriel() {
  const ui = SpreadsheetApp.getUi();
  const actuel = courrielAdmin_();
  const r = ui.prompt('Courriel pour les demandes de comptes', 'Adresse qui reçoit un courriel quand un enseignant demande un compte' + (actuel ? ' (actuelle : ' + actuel + ')' : '') + ' :', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  const c = r.getResponseText().trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c)) { ui.alert('Adresse invalide. Recommence.'); return; }
  PropertiesService.getScriptProperties().setProperty('COURRIEL_ADMIN', c);
  ui.alert('📧 Les demandes de comptes seront envoyées à ' + c + '.');
}
function testerCourriel() {
  const ui = SpreadsheetApp.getUi();
  const dest = courrielAdmin_();
  if (!dest) { ui.alert('Aucune adresse trouvée. Utilise le menu « 5. Courriel pour les demandes de comptes ».'); return; }
  try {
    MailApp.sendEmail({ to: dest, subject: 'Hub — courriel d\'essai', body: 'Si tu lis ce message, les avis de demandes de comptes enseignants fonctionnent.', name: 'Hub' });
    ui.alert('📧 Courriel d\'essai envoyé à : ' + dest + '\nCourriels encore permis aujourd\'hui : ' + MailApp.getRemainingDailyQuota());
  } catch (err) {
    ui.alert('❌ Envoi impossible vers ' + dest + '\n\nRaison : ' + err.message);
  }
}
function courrielAdmin_() {
  const p = PropertiesService.getScriptProperties().getProperty('COURRIEL_ADMIN');
  if (p) return p;
  try { return Session.getEffectiveUser().getEmail(); } catch (e) { return ''; }
}
function completerEntetes_(f, entetes) {
  const actuels = f.getRange(1, 1, 1, entetes.length).getValues()[0];
  entetes.forEach(function (h, i) { if (!actuels[i]) f.getRange(1, i + 1).setValue(h); });
}

/* ================= Points d'entrée Web ================= */
function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.action !== 'ping' && p.action !== 'getSchools') return repondre_({ ok: false, error: 'Action non permise par lien.' });
  return repondre_(traiter_({ action: p.action }));
}
function doPost(e) {
  let req = {};
  try { req = JSON.parse(e.postData.contents); } catch (err) { return repondre_({ ok: false, error: 'Requête invalide.' }); }
  return repondre_(traiter_(req));
}
function repondre_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function traiter_(req) {
  try {
    // ---- Actions publiques
    switch (req.action) {
      case 'ping':            return { ok: true, message: 'Le script fonctionne.', app: 'hub', version: VERSION_HUB, secret: !!PropertiesService.getScriptProperties().getProperty('HUB_SECRET') };
      case 'getSchools':      return { ok: true, ecoles: lireEcoles_().filter(function (e) { return e.actif; }).map(function (e) { return { id: e.id, nom: e.nom }; }), matieres: listeMatieres_() };
      case 'studentCheck':    return verifierEleve_(req.code);
      case 'studentRegister': return inscrireEleve_(req.code, req.pin);
      case 'studentLogin':    return connecterEleve_(req.code, req.pin);
      case 'studentApps':     jetonEleve_(req.code, req.token); return { ok: true, apps: appsPubliques_(appsEleve_(codeEleveValide_(req.code).code)) };
      case 'studentLaunch':   return lancerEleve_(req.code, req.token, req.app);
      case 'login':           return connexion_(req.identifiant, req.pin);
      case 'teacherSignup':   return demanderCompte_(req);
    }
    // ---- Actions qui exigent une session enseignant
    const s = session_(req.token);
    switch (req.action) {
      case 'logout':          CacheService.getScriptCache().remove('s_' + req.token); return { ok: true };
      case 'whoami':          return { ok: true, session: s };
      case 'myApps':          return { ok: true, apps: appsPubliques_(appsEnseignant_(s).map(function (a) { return { app: a }; }), true) };
      case 'launchTeacher':   return lancerEnseignant_(s, req.app);
      case 'listGroups':      return groupesPour_(s);
      case 'createGroup':     return creerGroupe_(s, req);
      case 'setGroupApps':    return appsDuGroupe_(s, req.groupe, req.matiere, req.applications);
      case 'deleteGroup':     return supprimerGroupe_(s, req.groupe, req.matiere);
      case 'changePin':       return changerMonNip_(s, req.nouveau);
      case 'studentInfo':     return infoEleve_(s, req.code);
      case 'resetStudentPin': return reinitialiserNipEleve_(s, req.code);
    }
    // ---- Actions réservées à l'administrateur
    if (s.role !== 'admin') throw new Error('Action réservée à l\'administrateur.');
    switch (req.action) {
      case 'reassignGroup':   return reattribuerGroupe_(req.groupe, req.matiere, req.proprietaire);
      case 'listTeachers':    return { ok: true, enseignants: listeEnseignants_() };
      case 'saveTeacher':     return sauverEnseignant_(req);
      case 'deleteTeacher':   return supprimerEnseignant_(req.identifiant);
      case 'saveSchool':      return sauverEcole_(req);
      case 'deleteSchool':    return supprimerEcole_(req.id);
      case 'listApps':        return { ok: true, apps: lireApps_().map(appComplete_) };
      case 'saveApp':         return sauverApp_(req);
      case 'deleteApp':       return supprimerApp_(req.id);
    }
    return { ok: false, error: 'Action inconnue.' };
  } catch (err) {
    return { ok: false, error: String(err && err.message ? err.message : err) };
  }
}

/* ================= Sécurité : NIP, sessions et jetons signés ================= */
function hacher_(texte) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, texte, Utilities.Charset.UTF_8));
}
function nipValide_(nip) { return /^\d{4,8}$/.test(String(nip || '')); }

function reserverEssai_(cle, message) {
  return verrou_(function () {
    const cache = CacheService.getScriptCache();
    const n = Number(cache.get(cle) || 0);
    if (n >= MAX_ECHECS) throw new Error(message);
    cache.put(cle, String(n + 1), 300);
    return n + 1;
  });
}
function alerterAdmin_() {
  const cache = CacheService.getScriptCache();
  if (cache.get('alerte_admin')) return;
  cache.put('alerte_admin', '1', 3600);
  const dest = courrielAdmin_();
  if (dest) envoyerCourriel_(dest, 'Hub — alerte : essais répétés sur le compte administrateur',
    MAX_ECHECS + ' NIP incorrects viennent d\'être entrés pour l\'identifiant « admin » (' +
    Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm') + ').\n\n' +
    'Si ce n\'est pas toi, quelqu\'un essaie peut-être de deviner ton NIP. Le compte est bloqué 5 minutes après chaque série d\'essais.\n' +
    'Par prudence, change ton NIP : dans la feuille, menu « Hub › 2. Définir ou changer le NIP administrateur ».');
}
function enregistrerNipAdmin_(nip) {
  const p = PropertiesService.getScriptProperties();
  const sel = Utilities.getUuid();
  p.setProperty('NIP_SEL', sel);
  p.setProperty('NIP_HASH', hacher_(sel + nip));
  p.setProperty('NIP_ADMIN_LONG', RX_NIP_ADMIN.test(String(nip)) ? 'oui' : '');
}

function secretHub_() {
  const s = PropertiesService.getScriptProperties().getProperty('HUB_SECRET');
  if (!s) throw new Error('Le hub n\'est pas encore configuré (secret manquant). Menu « Hub › 3. Afficher le secret des applications ».');
  return s;
}
/** Jeton signé : base64url(JSON).base64url(HMAC-SHA256). Vérifié par chaque application avec le même secret. */
function signer_(payload) {
  const secret = secretHub_();
  const corps = Utilities.base64EncodeWebSafe(JSON.stringify(payload), Utilities.Charset.UTF_8).replace(/=+$/, '');
  const sig = Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(corps, secret)).replace(/=+$/, '');
  return corps + '.' + sig;
}

function connexion_(identifiant, nip) {
  const id = String(identifiant || '').trim().toLowerCase();
  if (!id) throw new Error('Entre ton identifiant.');
  const cache = CacheService.getScriptCache();
  const cleEchecs = 'echecs_' + id;
  const essai = reserverEssai_(cleEchecs, 'Trop d\'essais pour cet identifiant. Réessaie dans 5 minutes.');
  let session = null;
  if (id === ADMIN) {
    const p = PropertiesService.getScriptProperties();
    const hash = p.getProperty('NIP_HASH');
    if (!hash) throw new Error('Aucun NIP administrateur : dans la feuille, utilise le menu « Hub > Définir ou changer le NIP administrateur ».');
    if (p.getProperty('NIP_ADMIN_LONG') !== 'oui') {
      cache.remove(cleEchecs);
      throw new Error('Le NIP administrateur doit contenir de 10 à 12 chiffres. Dans la feuille Google, utilise le menu « Hub › 2. Définir ou changer le NIP administrateur », puis reconnecte-toi.');
    }
    if (hacher_((p.getProperty('NIP_SEL') || '') + String(nip || '')) === hash) session = { id: ADMIN, role: 'admin', nom: 'Administrateur', matieres: toutesMatieres_() };
  } else {
    const e = trouverEnseignant_(id);
    if (e && hacher_(e.sel + String(nip || '')) === e.hash) {
      if (e.enAttente) throw new Error('Ta demande de compte est en attente d\'approbation par l\'administrateur. Tu pourras te connecter dès qu\'elle sera acceptée.');
      if (e.actif) session = { id: e.identifiant, role: 'enseignant', nom: e.nom, matieres: e.matieres };
    }
  }
  if (!session) {
    if (id === ADMIN && essai >= MAX_ECHECS) alerterAdmin_();
    throw new Error('Identifiant ou NIP incorrect.');
  }
  cache.remove(cleEchecs);
  const jeton = Utilities.getUuid() + Utilities.getUuid().slice(0, 8);
  cache.put('s_' + jeton, JSON.stringify(session), DUREE_SESSION);
  return { ok: true, token: jeton, session: session };
}

function session_(jeton) {
  if (!jeton) throw new Error('Session expirée : reconnecte-toi.');
  const cache = CacheService.getScriptCache();
  const brut = cache.get('s_' + jeton);
  if (!brut) throw new Error('Session expirée : reconnecte-toi.');
  const s = JSON.parse(brut);
  if (s.role === 'enseignant') {
    const e = trouverEnseignant_(s.id);
    if (!e || !e.actif) { cache.remove('s_' + jeton); throw new Error('Session expirée : compte désactivé.'); }
    s.matieres = e.matieres; s.nom = e.nom; // les changements de matières s'appliquent tout de suite
  } else s.matieres = toutesMatieres_();
  cache.put('s_' + jeton, JSON.stringify(s), DUREE_SESSION);
  return s;
}

function changerMonNip_(s, nouveau) {
  if (s.role === 'admin') {
    if (!RX_NIP_ADMIN.test(String(nouveau || ''))) throw new Error('Le NIP administrateur doit contenir de 10 à 12 chiffres.');
    enregistrerNipAdmin_(String(nouveau)); return { ok: true };
  }
  if (!nipValide_(nouveau)) throw new Error('Le NIP doit contenir de 4 à 8 chiffres.');
  definirNipEnseignant_(s.id, String(nouveau));
  return { ok: true };
}

/* ================= Feuilles ================= */
function feuille_(nom, entetes) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let f = ss.getSheetByName(nom);
  if (!f) f = ss.insertSheet(nom);
  if (f.getLastRow() === 0) f.appendRow(entetes);
  return f;
}
function valeurs_(f, nbCol) {
  const n = f.getLastRow();
  return n < 2 ? [] : f.getRange(2, 1, n - 1, nbCol).getValues();
}
function verrou_(fn) {
  const v = LockService.getScriptLock();
  v.waitLock(20000);
  try { return fn(); } finally { v.releaseLock(); }
}
function txt_(v, max) {
  const s = String(v === undefined || v === null ? '' : v).slice(0, max || 300);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}
function vrai_(v) { return v === true || String(v).toUpperCase() === 'TRUE' || String(v).toLowerCase() === 'oui'; }
function faux_(v) { return v === false || String(v).toUpperCase() === 'FALSE' || String(v).toLowerCase() === 'non'; }
function listeCles_(texte) {
  return String(texte || '').split(',').map(function (x) { return x.trim().toLowerCase(); }).filter(function (x, i, a) { return x && a.indexOf(x) === i; });
}

/* ================= Catalogue des applications ================= */
function lireApps_() {
  return valeurs_(feuille_(F_APPS, E_APPS), 10).filter(function (r) { return r[0]; }).map(function (r, i) {
    let url = String(r[6] || '').trim();
    if (url && !/\/$/.test(url)) url += '/';
    return { ligne: i + 2, id: String(r[0]).trim().toLowerCase(), matiere: String(r[1]).trim().toLowerCase(), matiereNom: String(r[2] || r[1]).trim(),
             nom: String(r[3] || r[0]).trim(), description: String(r[4] || ''), icone: String(r[5] || '📘'), url: url, urlEns: String(r[7] || '').trim(),
             actif: !faux_(r[8]), ordre: Number(r[9]) || 99 };
  }).sort(function (a, b) { return a.ordre - b.ordre; });
}
function urlConfiguree_(u) { return /^https:\/\/[^\s]+$/.test(u) && !/VOTRE-COMPTE/i.test(u); }
function appComplete_(a) {
  return { id: a.id, matiere: a.matiere, matiereNom: a.matiereNom, nom: a.nom, description: a.description, icone: a.icone, url: a.url, urlEns: a.urlEns, actif: a.actif, ordre: a.ordre, configuree: urlConfiguree_(a.url) };
}
function toutesMatieres_() {
  const m = [];
  lireApps_().forEach(function (a) { if (m.indexOf(a.matiere) < 0) m.push(a.matiere); });
  return m;
}
function listeMatieres_() {
  const mn = matieresNoms_();
  return Object.keys(mn).map(function (k) { return { cle: k, nom: mn[k] }; });
}
function matieresNoms_() {
  const o = {};
  lireApps_().forEach(function (a) { if (!o[a.matiere]) o[a.matiere] = a.matiereNom; });
  return o;
}
/** Applications visibles par un élève/enseignant : pas de champ interne, juste ce que l'écran affiche. */
function appsPubliques_(liste, avecEns) {
  return liste.map(function (x) {
    const a = x.app;
    return { id: a.id, matiere: a.matiere, matiereNom: a.matiereNom, nom: a.nom, description: a.description, icone: a.icone, configuree: urlConfiguree_(a.url) };
  });
}
function sauverApp_(req) {
  const id = String(req.id || '').trim().toLowerCase();
  if (!RX_APPID.test(id)) throw new Error('Identifiant de l\'application : 2 à 20 lettres minuscules ou chiffres (ex. algebre).');
  const matiere = String(req.matiere || '').trim().toLowerCase();
  if (!RX_MATIERE.test(matiere)) throw new Error('Clé de la matière : 2 à 12 lettres minuscules ou chiffres (ex. math, fr, en).');
  const url = String(req.url || '').trim();
  if (url && !/^https:\/\/[^\s]+$/.test(url)) throw new Error('L\'adresse doit commencer par https://');
  const urlEns = String(req.urlEns || '').trim();
  if (urlEns && !/^https:\/\/[^\s]+$/.test(urlEns)) throw new Error('L\'adresse de l\'espace enseignant doit commencer par https://');
  return verrou_(function () {
    const f = feuille_(F_APPS, E_APPS);
    const a = lireApps_().filter(function (x) { return x.id === id; })[0];
    const matiereNom = String(req.matiereNom || '').trim().slice(0, 40) || (matieresNoms_()[matiere] || matiere);
    const ligne = [id, matiere, txt_(matiereNom, 40), txt_(req.nom || id, 60), txt_(req.description, 160), String(req.icone || '📘').slice(0, 4), url, urlEns,
                   typeof req.actif === 'boolean' ? req.actif : true, Number(req.ordre) || (a ? a.ordre : lireApps_().length + 1)];
    if (req.nouveau) {
      if (a) throw new Error('Cet identifiant d\'application existe déjà.');
      if (!String(req.nom || '').trim()) throw new Error('Entre le nom de l\'application.');
      f.appendRow(ligne); return { ok: true };
    }
    if (!a) throw new Error('Application introuvable.');
    f.getRange(a.ligne, 1, 1, 10).setValues([ligne]);
    return { ok: true };
  });
}
function supprimerApp_(id) {
  id = String(id || '').trim().toLowerCase();
  return verrou_(function () {
    const a = lireApps_().filter(function (x) { return x.id === id; })[0];
    if (!a) throw new Error('Application introuvable.');
    feuille_(F_APPS, E_APPS).deleteRow(a.ligne);
    return { ok: true };
  });
}

/* ================= Enseignants ================= */
function lireEnseignants_() {
  const f = feuille_(F_ENS, E_ENS);
  if (!lireEnseignants_.verifie) { completerEntetes_(f, E_ENS); lireEnseignants_.verifie = true; }
  return valeurs_(f, 10).filter(function (r) { return r[0]; }).map(function (r, i) {
    return { ligne: i + 2, identifiant: String(r[0]).trim().toLowerCase(), nom: String(r[1]), hash: String(r[2]), sel: String(r[3]),
             actif: vrai_(r[4]), creeLe: r[5] instanceof Date ? r[5].toISOString() : String(r[5] || ''),
             enAttente: String(r[6] || '').toLowerCase() === 'en attente', ecole: String(r[7] || ''), courriel: String(r[8] || ''), matieres: listeCles_(r[9]) };
  });
}
function trouverEnseignant_(id) {
  id = String(id || '').toLowerCase();
  return lireEnseignants_().filter(function (e) { return e.identifiant === id; })[0] || null;
}
function listeEnseignants_() {
  const groupes = lireGroupes_();
  return lireEnseignants_().map(function (e) {
    return { identifiant: e.identifiant, nom: e.nom, actif: e.actif, enAttente: e.enAttente, ecole: e.ecole, courriel: e.courriel, creeLe: e.creeLe, matieres: e.matieres,
             groupes: groupes.filter(function (g) { return g.enseignant === e.identifiant; }).map(function (g) { return g.groupe + ' (' + g.matiere + ')'; }) };
  });
}
function definirNipEnseignant_(id, nip) {
  const e = trouverEnseignant_(id);
  if (!e) throw new Error('Enseignant introuvable.');
  const sel = Utilities.getUuid();
  feuille_(F_ENS, E_ENS).getRange(e.ligne, 3, 1, 2).setValues([[hacher_(sel + nip), sel]]);
}
function matieresValides_(liste) {
  const connues = toutesMatieres_();
  const m = (Array.isArray(liste) ? liste : listeCles_(liste)).map(function (x) { return String(x).trim().toLowerCase(); }).filter(function (x, i, a) { return x && a.indexOf(x) === i; });
  m.forEach(function (x) { if (connues.indexOf(x) < 0) throw new Error('Matière inconnue : ' + x + '.'); });
  return m;
}
function sauverEnseignant_(req) {
  const id = String(req.identifiant || '').trim().toLowerCase();
  if (!/^[a-z0-9._-]{2,20}$/.test(id)) throw new Error('Identifiant : 2 à 20 caractères (lettres minuscules, chiffres, point, tiret).');
  if (id === ADMIN) throw new Error('L\'identifiant « admin » est réservé.');
  const nom = String(req.nom || '').trim().slice(0, 60);
  return verrou_(function () {
    const f = feuille_(F_ENS, E_ENS);
    const e = trouverEnseignant_(id);
    if (req.nouveau) {
      if (e) throw new Error('Cet identifiant existe déjà.');
      if (!nom) throw new Error('Entre le nom de l\'enseignant.');
      if (!nipValide_(req.pin)) throw new Error('Le NIP doit contenir de 4 à 8 chiffres.');
      const m = matieresValides_(req.matieres);
      if (!m.length) throw new Error('Coche au moins une matière.');
      const sel = Utilities.getUuid();
      f.appendRow([id, txt_(nom), hacher_(sel + String(req.pin)), sel, true, new Date(), '', '', '', m.join(',')]);
      return { ok: true };
    }
    if (!e) throw new Error('Enseignant introuvable.');
    if (nom) f.getRange(e.ligne, 2).setValue(txt_(nom));
    if (req.matieres !== undefined) {
      const m = matieresValides_(req.matieres);
      if (!m.length && !e.enAttente) throw new Error('Coche au moins une matière.');
      f.getRange(e.ligne, 10).setValue(m.join(','));
    }
    if (typeof req.actif === 'boolean') f.getRange(e.ligne, 5).setValue(req.actif);
    if (req.actif === true && e.enAttente) {
      f.getRange(e.ligne, 7).setValue('approuvée le ' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'));
      if (e.courriel) envoyerCourriel_(e.courriel, 'Hub — ton compte enseignant est activé',
        'Bonjour ' + e.nom + ',\n\nTon compte enseignant a été approuvé.\nIdentifiant : ' + e.identifiant + '\nNIP : celui que tu as choisi lors de ta demande.\n\n' +
        'Connecte-toi à l\'espace enseignant du hub pour créer tes groupes.');
    }
    if (req.pin) { if (!nipValide_(req.pin)) throw new Error('Le NIP doit contenir de 4 à 8 chiffres.'); definirNipEnseignant_(id, String(req.pin)); }
    return { ok: true };
  });
}
function supprimerEnseignant_(id) {
  id = String(id || '').toLowerCase();
  return verrou_(function () {
    const e = trouverEnseignant_(id);
    if (!e) throw new Error('Enseignant introuvable.');
    if (lireGroupes_().some(function (g) { return g.enseignant === id; })) throw new Error('Cet enseignant a encore des groupes : réattribue-les ou supprime-les d\'abord.');
    feuille_(F_ENS, E_ENS).deleteRow(e.ligne);
    return { ok: true };
  });
}

/* ================= Demandes de comptes ================= */
function demanderCompte_(req) {
  const id = String(req.identifiant || '').trim().toLowerCase();
  const nom = String(req.nom || '').trim().replace(/\s+/g, ' ').slice(0, 60);
  const ecole = String(req.ecole || '').trim().toUpperCase();
  const courriel = String(req.courriel || '').trim().slice(0, 120);
  if (!nom) throw new Error('Entre ton nom.');
  if (!/^(?:[\p{L}'’ -]|\.(?= |$))+$/u.test(nom)) throw new Error('Ton nom ne peut contenir que des lettres, des espaces, des tirets et des apostrophes (ex. Mme Tremblay).');
  if (!/^[a-z0-9._-]{2,20}$/.test(id)) throw new Error('Identifiant : 2 à 20 caractères (lettres minuscules, chiffres, point, tiret).');
  if (id === ADMIN) throw new Error('L\'identifiant « admin » est réservé.');
  if (!nipValide_(req.pin)) throw new Error('Le NIP doit contenir de 4 à 8 chiffres.');
  if (courriel && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(courriel)) throw new Error('Adresse courriel invalide.');
  const e = lireEcoles_().filter(function (x) { return x.id === ecole && x.actif; })[0];
  if (!e) throw new Error('Choisis ton école.');
  const matieres = matieresValides_(req.matieres);
  if (!matieres.length) throw new Error('Choisis au moins une matière.');
  const cache = CacheService.getScriptCache();
  verrou_(function () {
    const n = Number(cache.get('demandes_heure') || 0);
    if (n >= 10) throw new Error('Trop de demandes en peu de temps. Réessaie dans une heure.');
    if (trouverEnseignant_(id)) throw new Error('Cet identifiant est déjà utilisé : choisis-en un autre.');
    cache.put('demandes_heure', String(n + 1), 3600);
    const sel = Utilities.getUuid();
    feuille_(F_ENS, E_ENS).appendRow([id, txt_(nom), hacher_(sel + String(req.pin)), sel, false, new Date(), 'en attente', txt_(e.nom), txt_(courriel), matieres.join(',')]);
  });
  const dest = courrielAdmin_();
  if (dest) envoyerCourriel_(dest, 'Hub — nouvelle demande de compte enseignant',
    'Une nouvelle demande de compte enseignant attend ton approbation.\n\n' +
    'Nom : ' + nom + '\nIdentifiant : ' + id + '\nÉcole : ' + e.nom + '\nMatières demandées : ' + matieres.join(', ') + (courriel ? '\nCourriel : ' + courriel : '') +
    '\nDate : ' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm') + '\n\n' +
    'Pour l\'approuver ou la refuser : ouvre toi-même l\'espace enseignant du hub (identifiant admin) › onglet « Enseignants » › Demandes en attente.\n' +
    'Ce courriel ne contient jamais de lien : n\'en suis aucun qui prétendrait venir du hub.');
  return { ok: true };
}
function envoyerCourriel_(dest, sujet, corps) {
  try { MailApp.sendEmail({ to: dest, subject: sujet, body: corps, name: 'Hub' }); return true; }
  catch (err) { console.warn('Courriel non envoyé : ' + err); return false; }
}

/* ================= Écoles ================= */
function lireEcoles_() {
  return valeurs_(feuille_(F_ECOLES, E_ECOLES), 3).filter(function (r) { return r[0]; }).map(function (r, i) {
    return { ligne: i + 2, id: String(r[0]).trim().toUpperCase(), nom: String(r[1]).trim(), actif: !faux_(r[2]) };
  });
}
function sauverEcole_(req) {
  const id = String(req.id || '').trim().toUpperCase();
  if (!RX_ECOLE.test(id)) throw new Error('Code de l\'école : 2 à 6 lettres ou chiffres (ex. SJ, ESM, PDR).');
  const nom = String(req.nom || '').trim().slice(0, 80);
  return verrou_(function () {
    const f = feuille_(F_ECOLES, E_ECOLES);
    const e = lireEcoles_().filter(function (x) { return x.id === id; })[0];
    if (req.nouveau) {
      if (e) throw new Error('Ce code d\'école existe déjà.');
      if (!nom) throw new Error('Entre le nom de l\'école.');
      f.appendRow([id, txt_(nom), true, new Date()]);
      return { ok: true };
    }
    if (!e) throw new Error('École introuvable.');
    if (nom) f.getRange(e.ligne, 2).setValue(txt_(nom));
    if (typeof req.actif === 'boolean') f.getRange(e.ligne, 3).setValue(req.actif);
    return { ok: true };
  });
}
function supprimerEcole_(id) {
  id = String(id || '').trim().toUpperCase();
  return verrou_(function () {
    const e = lireEcoles_().filter(function (x) { return x.id === id; })[0];
    if (!e) throw new Error('École introuvable.');
    if (lireGroupes_().some(function (g) { return g.groupe.indexOf(id + '-') === 0; })) throw new Error('Cette école a encore des groupes : supprime-les d\'abord.');
    feuille_(F_ECOLES, E_ECOLES).deleteRow(e.ligne);
    return { ok: true };
  });
}

/* ================= Groupes : un groupe peut avoir un enseignant par matière ================= */
function lireGroupes_() {
  return valeurs_(feuille_(F_GRP, E_GRP), 5).filter(function (r) { return r[0] !== ''; }).map(function (r, i) {
    const a = String(r[3] || '*').trim();
    return { ligne: i + 2, groupe: String(r[0]).trim().toUpperCase(), matiere: String(r[1]).trim().toLowerCase(), enseignant: String(r[2]).trim().toLowerCase(),
             apps: a === '*' || a === '' ? '*' : listeCles_(a) };
  });
}
function groupeValide_(g) { g = String(g || '').trim().toUpperCase(); if (!RX_GROUPE.test(g)) throw new Error('Groupe invalide.'); return g; }
function matiereValide_(m) {
  m = String(m || '').trim().toLowerCase();
  if (!RX_MATIERE.test(m) || toutesMatieres_().indexOf(m) < 0) throw new Error('Matière invalide.');
  return m;
}
function rangee_(groupe, matiere) {
  return lireGroupes_().filter(function (x) { return x.groupe === groupe && x.matiere === matiere; })[0];
}
function appsActivees_(rang) { // applications actives de la matière que ce groupe peut utiliser
  return lireApps_().filter(function (a) { return a.actif && a.matiere === rang.matiere && (rang.apps === '*' || rang.apps.indexOf(a.id) >= 0); });
}
function formatApps_(applications) {
  if (applications === '*' || applications === undefined || applications === null || applications === '') return '*';
  const l = (Array.isArray(applications) ? applications : listeCles_(applications)).map(function (x) { return String(x).trim().toLowerCase(); });
  return l.length ? l.join(',') : '*';
}
function nbElevesDuGroupe_(groupes) {
  const n = {};
  valeurs_(feuille_(F_ELEVES, E_ELEVES), 1).forEach(function (r) {
    const m = RX_CODE.exec(String(r[0]).trim().toUpperCase());
    if (m) n[m[1]] = (n[m[1]] || 0) + 1;
  });
  return n;
}

function groupesPour_(s) {
  const toutes = lireGroupes_();
  const noms = { admin: 'Administrateur' };
  lireEnseignants_().forEach(function (e) { noms[e.identifiant] = e.nom; });
  const nb = nbElevesDuGroupe_();
  const mn = matieresNoms_();
  const visibles = toutes.filter(function (g) { return s.role === 'admin' || g.enseignant === s.id; }).map(function (g) {
    return { groupe: g.groupe, matiere: g.matiere, matiereNom: mn[g.matiere] || g.matiere, enseignant: g.enseignant, nomEnseignant: noms[g.enseignant] || g.enseignant,
             applications: g.apps, eleves: nb[g.groupe] || 0 };
  });
  const apps = lireApps_().filter(function (a) { return s.role === 'admin' || s.matieres.indexOf(a.matiere) >= 0; }).map(appComplete_);
  const rep = { ok: true, groupes: visibles, apps: apps,
    matieres: s.matieres.map(function (m) { return { cle: m, nom: mn[m] || m }; }),
    ecoles: lireEcoles_().filter(function (e) { return s.role === 'admin' || e.actif; }).map(function (e) {
      return { id: e.id, nom: e.nom, actif: e.actif, groupes: toutes.filter(function (g) { return g.groupe.indexOf(e.id + '-') === 0; }).length };
    }) };
  if (s.role === 'admin') {
    rep.enseignants = lireEnseignants_().map(function (e) { return { identifiant: e.identifiant, nom: e.nom, actif: e.actif, matieres: e.matieres }; });
  }
  return rep;
}

function creerGroupe_(s, req) {
  const ecole = String(req.ecole || '').trim().toUpperCase();
  const numero = String(req.numero || '').trim();
  const e = lireEcoles_().filter(function (x) { return x.id === ecole; })[0];
  if (!e || !e.actif) throw new Error('Choisis une école.');
  if (!/^\d{1,4}$/.test(numero)) throw new Error('Numéro de groupe invalide (1 à 4 chiffres).');
  const matiere = matiereValide_(req.matiere);
  if (s.role !== 'admin' && s.matieres.indexOf(matiere) < 0) throw new Error('Tu n\'as pas accès à cette matière.');
  const g = ecole + '-' + numero;
  let proprio = s.id;
  if (s.role === 'admin' && req.proprietaire) {
    proprio = String(req.proprietaire).toLowerCase();
    if (proprio !== ADMIN) {
      const p = trouverEnseignant_(proprio);
      if (!p) throw new Error('Enseignant introuvable.');
      if (p.matieres.indexOf(matiere) < 0) throw new Error('Cet enseignant n\'a pas accès à cette matière.');
    }
  }
  const apps = formatApps_(req.applications);
  return verrou_(function () {
    const existant = rangee_(g, matiere);
    if (existant) {
      if (s.role === 'admin') throw new Error('Le groupe ' + g + ' existe déjà dans cette matière (enseignant : ' + existant.enseignant + ').');
      throw new Error(existant.enseignant === s.id ? 'Tu as déjà créé le groupe ' + numero + ' (' + e.nom + ') pour cette matière.' : 'Le groupe ' + numero + ' de ' + e.nom + ' a déjà un enseignant pour cette matière. Contacte l\'administrateur.');
    }
    feuille_(F_GRP, E_GRP).appendRow(["'" + g, matiere, proprio, apps, new Date()]);
    return { ok: true };
  });
}

function appsDuGroupe_(s, groupe, matiere, applications) {
  const g = groupeValide_(groupe), m = matiereValide_(matiere);
  return verrou_(function () {
    const r = rangee_(g, m);
    if (!r || (s.role !== 'admin' && r.enseignant !== s.id)) throw new Error('Ce groupe ne t\'appartient pas.');
    const valeur = formatApps_(applications);
    if (valeur !== '*') {
      const ids = lireApps_().filter(function (a) { return a.matiere === m; }).map(function (a) { return a.id; });
      valeur.split(',').forEach(function (x) { if (ids.indexOf(x) < 0) throw new Error('Application inconnue pour cette matière : ' + x + '.'); });
    }
    feuille_(F_GRP, E_GRP).getRange(r.ligne, 4).setValue(valeur);
    return { ok: true };
  });
}

function reattribuerGroupe_(groupe, matiere, proprietaire) {
  const g = groupeValide_(groupe), m = matiereValide_(matiere);
  const proprio = String(proprietaire || '').toLowerCase();
  if (proprio !== ADMIN) {
    const p = trouverEnseignant_(proprio);
    if (!p) throw new Error('Enseignant introuvable.');
    if (p.matieres.indexOf(m) < 0) throw new Error('Cet enseignant n\'a pas accès à cette matière.');
  }
  return verrou_(function () {
    const r = rangee_(g, m);
    if (!r) throw new Error('Groupe introuvable.');
    feuille_(F_GRP, E_GRP).getRange(r.ligne, 3).setValue(proprio);
    return { ok: true };
  });
}

function supprimerGroupe_(s, groupe, matiere) {
  const g = groupeValide_(groupe), m = matiereValide_(matiere);
  return verrou_(function () {
    const r = rangee_(g, m);
    if (!r) throw new Error('Groupe introuvable.');
    if (s.role !== 'admin' && r.enseignant !== s.id) throw new Error('Ce groupe ne t\'appartient pas.');
    feuille_(F_GRP, E_GRP).deleteRow(r.ligne);
    let comptes = 0;
    if (!lireGroupes_().some(function (x) { return x.groupe === g; })) { // plus aucune matière : on retire aussi les comptes élèves
      const fe = feuille_(F_ELEVES, E_ELEVES);
      const eleves = valeurs_(fe, 1);
      for (let i = eleves.length - 1; i >= 0; i--) if (String(eleves[i][0]).indexOf(g + '-') === 0) { fe.deleteRow(i + 2); comptes++; }
    }
    return { ok: true, comptes: comptes };
  });
}

/* ================= Élèves : un NIP, un code pour toutes les matières ================= */
function codeEleveValide_(code) {
  code = String(code || '').trim().toUpperCase();
  const m = RX_CODE.exec(code);
  if (!m) throw new Error('Code élève invalide.');
  return { code: code, groupe: m[1] };
}
function trouverEleve_(code) {
  const lignes = valeurs_(feuille_(F_ELEVES, E_ELEVES), 6);
  for (let i = 0; i < lignes.length; i++) {
    const r = lignes[i];
    if (String(r[0]).trim().toUpperCase() === code) {
      let jetons = [];
      try { jetons = JSON.parse(r[3] || '[]'); } catch (e) {}
      return { ligne: i + 2, code: code, hash: String(r[1] || ''), sel: String(r[2] || ''), jetons: jetons };
    }
  }
  return null;
}
function groupeOuvert_(groupe) {
  const ecole = groupe.split('-')[0];
  const e = lireEcoles_().filter(function (x) { return x.id === ecole; })[0];
  return !!(e && e.actif && lireGroupes_().some(function (g) { return g.groupe === groupe; }));
}
function verifierEleve_(code) {
  const c = codeEleveValide_(code);
  const el = trouverEleve_(c.code);
  return { ok: true, groupeExiste: groupeOuvert_(c.groupe), nipDefini: !!(el && el.hash) };
}
function nouveauJeton_(el) {
  const jeton = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().slice(0, 8);
  const maintenant = Date.now();
  const jetons = (el.jetons || []).filter(function (j) { return j.e > maintenant; });
  jetons.push({ h: hacher_(jeton), e: maintenant + DUREE_JETON_ELEVE });
  const f = feuille_(F_ELEVES, E_ELEVES);
  f.getRange(el.ligne, 4).setValue(JSON.stringify(jetons.slice(-3))); // 3 appareils au maximum
  f.getRange(el.ligne, 5).setValue(new Date());
  return jeton;
}
function reponseConnexion_(code) {
  return { ok: true, token: nouveauJeton_(trouverEleve_(code)), apps: appsPubliques_(appsEleve_(code)) };
}
function inscrireEleve_(code, nip) {
  const c = codeEleveValide_(code);
  if (!/^\d{4}$/.test(String(nip || ''))) throw new Error('Ton NIP doit contenir exactement 4 chiffres.');
  if (!groupeOuvert_(c.groupe)) throw new Error('Ce groupe n\'existe pas. Vérifie avec ton enseignant·e.');
  return verrou_(function () {
    const f = feuille_(F_ELEVES, E_ELEVES);
    const el = trouverEleve_(c.code);
    if (el && el.hash) throw new Error('Ce code a déjà un NIP. Si ce n\'est pas toi, ajoute un chiffre à tes initiales (ex. AB2).');
    const sel = Utilities.getUuid();
    if (el) f.getRange(el.ligne, 2, 1, 3).setValues([[hacher_(sel + nip), sel, '[]']]);
    else f.appendRow([c.code, hacher_(sel + nip), sel, '[]', '', new Date()]);
    return reponseConnexion_(c.code);
  });
}
function connecterEleve_(code, nip) {
  const c = codeEleveValide_(code);
  const cache = CacheService.getScriptCache();
  const cle = 'echecs_el_' + c.code;
  const el = trouverEleve_(c.code);
  if (!el || !el.hash) throw new Error('Aucun NIP pour ce code : c\'est ta première connexion ?');
  reserverEssai_(cle, 'Trop d\'essais. Réessaie dans 5 minutes ou demande à ton enseignant·e de réinitialiser ton NIP.');
  if (hacher_(el.sel + String(nip || '')) !== el.hash) throw new Error('NIP incorrect.');
  cache.remove(cle);
  if (!groupeOuvert_(c.groupe)) throw new Error('Ce groupe n\'existe plus. Vérifie avec ton enseignant·e.');
  return verrou_(function () { return reponseConnexion_(c.code); });
}
function jetonEleve_(code, jeton) {
  const c = codeEleveValide_(code);
  const el = trouverEleve_(c.code);
  const h = hacher_(String(jeton || ''));
  const maintenant = Date.now();
  if (!el || !el.hash || !(el.jetons || []).some(function (j) { return j.h === h && j.e > maintenant; })) throw new Error('Session expirée : reconnecte-toi.');
  return el;
}

/** Applications d'un élève : celles de chaque matière où son groupe est inscrit. */
function appsEleve_(code) {
  const groupe = codeEleveValide_(code).groupe;
  const sortie = [];
  lireGroupes_().filter(function (g) { return g.groupe === groupe; }).forEach(function (rang) {
    appsActivees_(rang).forEach(function (a) { if (!sortie.some(function (x) { return x.app.id === a.id; })) sortie.push({ app: a, ens: rang.enseignant }); });
  });
  return sortie.sort(function (x, y) { return x.app.ordre - y.app.ordre; });
}
function lancerEleve_(code, jeton, appId) {
  jetonEleve_(code, jeton);
  const c = codeEleveValide_(code);
  const x = appsEleve_(c.code).filter(function (y) { return y.app.id === String(appId || '').toLowerCase(); })[0];
  if (!x) throw new Error('Cette application n\'est pas offerte à ton groupe.');
  if (!urlConfiguree_(x.app.url)) throw new Error('Cette application n\'est pas encore prête. Avise ton enseignant·e.');
  const maintenant = Date.now();
  return { ok: true, url: x.app.url, token: signer_({ aud: x.app.id, r: 'e', code: c.code, groupe: c.groupe, ens: x.ens, iat: maintenant, exp: maintenant + DUREE_JETON_APP_ELEVE }) };
}
function permisSurEleve_(s, code) {
  const c = codeEleveValide_(code);
  if (s.role === 'admin') return c;
  if (!lireGroupes_().some(function (g) { return g.groupe === c.groupe && g.enseignant === s.id; })) throw new Error('Cet élève n\'est pas dans un de tes groupes.');
  return c;
}
function infoEleve_(s, code) {
  const c = permisSurEleve_(s, code);
  const el = trouverEleve_(c.code);
  return { ok: true, existe: !!el, nipDefini: !!(el && el.hash) };
}
function reinitialiserNipEleve_(s, code) {
  const c = permisSurEleve_(s, code);
  return verrou_(function () {
    const el = trouverEleve_(c.code);
    if (!el) throw new Error('Cet élève n\'a pas encore de compte.');
    feuille_(F_ELEVES, E_ELEVES).getRange(el.ligne, 2, 1, 3).setValues([['', '', '[]']]);
    CacheService.getScriptCache().remove('echecs_el_' + c.code);
    return { ok: true };
  });
}

/* ================= Enseignants : accès aux espaces enseignants des applications ================= */
function appsEnseignant_(s) {
  return lireApps_().filter(function (a) { return a.actif && (s.role === 'admin' || s.matieres.indexOf(a.matiere) >= 0); });
}
function lancerEnseignant_(s, appId) {
  const a = appsEnseignant_(s).filter(function (x) { return x.id === String(appId || '').toLowerCase(); })[0];
  if (!a) throw new Error('Tu n\'as pas accès à cette application.');
  if (!urlConfiguree_(a.url)) throw new Error('L\'adresse de cette application n\'est pas encore configurée (onglet Applications).');
  const groupes = lireGroupes_().filter(function (g) {
    return g.matiere === a.matiere && (g.apps === '*' || g.apps.indexOf(a.id) >= 0) && (s.role === 'admin' || g.enseignant === s.id);
  }).map(function (g) { return g.groupe; }).filter(function (g, i, arr) { return arr.indexOf(g) === i; });
  const maintenant = Date.now();
  const payload = { aud: a.id, r: s.role === 'admin' ? 'a' : 't', id: s.id, nom: s.nom, groupes: groupes, iat: maintenant, exp: maintenant + DUREE_JETON_APP_ENS };
  return { ok: true, url: a.urlEns || (a.url + 'enseignant.html'), token: signer_(payload) };
}

/* ================= Importer les exports des anciennes applications ================= */
/**
 * Dans chaque ancienne feuille (Algèbre², Plume, Verbes) : menu de l'application › « 🔗 Exporter les comptes pour le hub »
 * crée un onglet « Export-hub-<application> ». On le copie dans la feuille du hub (clic droit sur l'onglet >
 * « Copier vers » > « Feuille de calcul existante »), puis on lance ce menu. Rien n'est supprimé; on peut le relancer.
 * Les NIP restent chiffrés : les élèves et les enseignants gardent les leurs.
 */
function importerExports() {
  const ui = SpreadsheetApp.getUi();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const feuilles = ss.getSheets().filter(function (f) { return /Export-hub-/i.test(f.getName()); })
    .sort(function (a, b) { return a.getName().localeCompare(b.getName()); });
  if (!feuilles.length) {
    ui.alert('Aucun onglet « Export-hub-… » trouvé.\n\nDans chaque ancienne feuille : menu de l\'application › « 🔗 Exporter les comptes pour le hub », puis copie l\'onglet créé dans cette feuille (clic droit › Copier vers › Feuille de calcul existante).');
    return;
  }
  const rapport = [], total = { ecoles: 0, enseignants: 0, groupes: 0, eleves: 0 };
  feuilles.forEach(function (f) {
    const n = f.getLastRow();
    const valeurs = n < 1 ? [] : f.getRange(1, 1, n, Math.max(f.getLastColumn(), 9)).getValues();
    const r = importerValeurs_(valeurs, f.getName(), rapport);
    Object.keys(total).forEach(function (k) { total[k] += r[k] || 0; });
  });
  const fr = feuille_(F_RAPPORT, ['Date', 'Onglet', 'Type', 'Détail']);
  rapport.forEach(function (l) { fr.appendRow([new Date()].concat(l)); });
  const conflits = rapport.filter(function (l) { return l[1] !== 'info'; }).length;
  ui.alert('✅ Import terminé : ' + total.ecoles + ' école(s), ' + total.enseignants + ' enseignant(s), ' + total.groupes + ' groupe(s), ' + total.eleves + ' élève(s) ajoutés.\n\n' +
    (conflits ? '⚠️ ' + conflits + ' point(s) à vérifier : voir l\'onglet « ' + F_RAPPORT + ' ».' : 'Aucun conflit.') +
    '\n\nTu peux relancer ce menu sans risque (rien n\'est ajouté deux fois). Supprime les onglets « Export-hub-… » quand tout est vérifié.');
}

function importerValeurs_(valeurs, nomOnglet, rapport) {
  const sortie = { ecoles: 0, enseignants: 0, groupes: 0, eleves: 0 };
  const note = function (type, detail) { rapport.push([nomOnglet, type, detail]); };
  if (!valeurs.length || String(valeurs[0][0]) !== 'EXPORT-HUB') { note('ignoré', 'Ce n\'est pas un export du hub (A1 doit contenir EXPORT-HUB).'); return sortie; }
  const appId = String(valeurs[0][2] || '').trim().toLowerCase();
  const app = lireApps_().filter(function (a) { return a.id === appId; })[0];
  if (!app) { note('ERREUR', 'L\'application « ' + appId + ' » n\'est pas dans l\'onglet Applications : ajoute-la d\'abord, puis relance.'); return sortie; }
  const matiere = app.matiere;
  return verrou_(function () {
    const fe = feuille_(F_ECOLES, E_ECOLES), fn = feuille_(F_ENS, E_ENS), fg = feuille_(F_GRP, E_GRP), fl = feuille_(F_ELEVES, E_ELEVES);
    const ecoles = {}; lireEcoles_().forEach(function (e) { ecoles[e.id] = true; });
    const ens = {}; lireEnseignants_().forEach(function (e) { ens[e.identifiant] = e; });
    const grp = {}; lireGroupes_().forEach(function (g) { grp[g.groupe + '|' + g.matiere] = g; });
    const eleves = {}; valeurs_(fl, 4).forEach(function (r) { eleves[String(r[0]).trim().toUpperCase()] = String(r[1] || ''); });
    const ordre = { ECOLE: 1, ENSEIGNANT: 2, GROUPE: 3, ELEVE: 4 }; // les enseignants avant les groupes qui leur appartiennent
    const lignes = valeurs.slice(1).map(function (v, i) { return { v: v, i: i }; })
      .sort(function (a, b) { return ((ordre[String(a.v[0])] || 9) - (ordre[String(b.v[0])] || 9)) || (a.i - b.i); });
    for (let i = 0; i < lignes.length; i++) {
      const r = lignes[i].v, type = String(r[0] || '');
      if (type === 'ECOLE') {
        const id = String(r[1]).trim().toUpperCase();
        if (!RX_ECOLE.test(id) || ecoles[id]) continue;
        fe.appendRow([id, txt_(r[2], 80), !faux_(r[3]), new Date()]); ecoles[id] = true; sortie.ecoles++;
      } else if (type === 'ENSEIGNANT') {
        const id = String(r[1]).trim().toLowerCase(), hash = String(r[3] || ''), sel = String(r[4] || '');
        if (!/^[a-z0-9._-]{2,20}$/.test(id) || id === ADMIN || !hash) continue;
        const ex = ens[id];
        if (ex) {
          if (ex.matieres.indexOf(matiere) < 0) { ex.matieres.push(matiere); fn.getRange(ex.ligne, 10).setValue(ex.matieres.join(',')); }
          if (ex.hash !== hash) note('conflit', 'Enseignant « ' + id + ' » : NIP différent dans cette application. Le hub garde le premier NIP importé.');
        } else {
          fn.appendRow([id, txt_(r[2], 60), hash, sel, !faux_(r[5]), new Date(), String(r[8] || ''), txt_(r[6], 80), txt_(r[7], 120), matiere]);
          ens[id] = { ligne: fn.getLastRow(), identifiant: id, hash: hash, matieres: [matiere] }; sortie.enseignants++;
        }
      } else if (type === 'GROUPE') {
        const g = String(r[1]).trim().toUpperCase();
        let proprio = String(r[2] || '').trim().toLowerCase();
        if (!RX_GROUPE.test(g)) continue;
        if (proprio !== ADMIN && !ens[proprio]) { note('conflit', 'Groupe ' + g + ' : l\'enseignant « ' + proprio + ' » est inconnu; groupe attribué à l\'administrateur.'); proprio = ADMIN; }
        const ex = grp[g + '|' + matiere];
        if (ex) { if (ex.enseignant !== proprio) note('conflit', 'Groupe ' + g + ' (' + matiere + ') : déjà attribué à « ' + ex.enseignant + ' » (export : « ' + proprio + ' »).'); continue; }
        fg.appendRow(["'" + g, matiere, proprio, '*', new Date()]); grp[g + '|' + matiere] = { enseignant: proprio }; sortie.groupes++;
      } else if (type === 'ELEVE') {
        const code = String(r[1]).trim().toUpperCase(), hash = String(r[2] || ''), sel = String(r[3] || '');
        if (!RX_CODE.test(code) || !hash) continue;
        if (code in eleves) { if (eleves[code] && eleves[code] !== hash) note('conflit', 'Élève ' + code + ' : NIP différent dans cette application. Le hub garde le premier NIP importé; l\'élève peut demander une réinitialisation.'); continue; }
        fl.appendRow([code, hash, sel, '[]', '', new Date()]); eleves[code] = hash; sortie.eleves++;
      }
    }
    note('info', 'Importé depuis « ' + appId + ' » (matière ' + matiere + ') : ' + sortie.ecoles + ' école(s), ' + sortie.enseignants + ' enseignant(s), ' + sortie.groupes + ' groupe(s), ' + sortie.eleves + ' élève(s).');
    return sortie;
  });
}