// Test de parité : le même scénario est joué sur le VRAI script Google (apps-script/Code.gs, services simulés)
// et sur le nouveau serveur (PostgreSQL). Chaque réponse doit être identique (sauf les jetons aléatoires et les dates).
// Il faut un PostgreSQL de test : TEST_DATABASE_URL=postgres://… node tests/parite.test.js
import { createRequire } from 'node:module';
import { baseDeTest, verificateur } from '../lib/test-bd.js';
import { creerCache } from '../lib/cache.js';
import { creerServeur } from '../lib/http.js';
import { lireJeton } from '../lib/jetons.js';
import { creerActions } from '../actions.js';

const require = createRequire(import.meta.url);
const { creerContexte } = require('../../tests/gas-mock.cjs');
const SECRET = 'ab'.repeat(32);
const { ok, bilan } = verificateur();

// --- Ancien : le script Google
const G = creerContexte(new URL('../../apps-script/Code.gs', import.meta.url).pathname);
G.ctx.preparerFeuille();
G.props.HUB_SECRET = SECRET;
G.props.COURRIEL_ADMIN = 'admin@exemple.ca';
G.ctx.enregistrerNipAdmin_('9081726354');

// --- Nouveau : le serveur Node
const { bd, detruire } = await baseDeTest('hub_parite');
const courriel = { envoyes: [], async envoyer(m) { this.envoyes.push(m); return true; } };
const actions = creerActions({ cache: creerCache(bd), courriel, secret: SECRET, env: {} });
const { appeler } = creerServeur({ nom: 'hub', bd, traiter: actions.traiter });
await bd.q('delete from applications'); // même catalogue de départ que « 1. Préparer la feuille »
for (const r of G.sheets.Applications.rows.slice(1)) await bd.q('insert into applications (id, matiere, matiere_nom, nom, description, icone, url, url_ens, active, ordre) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)', r);
await bd.q(`insert into parametres values ('COURRIEL_ADMIN', 'admin@exemple.ca')`);
await bd.transaction((t) => actions.enregistrerNipAdmin(t, '9081726354'));

/** Messages volontairement différents : ils parlaient des menus de la feuille Google. */
const MESSAGES_ADAPTES = [/menu « Hub/, /npm run nip-admin/];
function normaliser(v, cle) {
  if (Array.isArray(v)) return v.map((x) => normaliser(x));
  if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v).sort()) o[k] = normaliser(v[k], k); return o; }
  if (cle === 'token' && typeof v === 'string') {
    if (!v.includes('.')) return '<jeton>';
    const c = lireJeton(v, SECRET, {}); if (!c) return '<jeton invalide>';
    delete c.iat; delete c.exp; return { jetonSigne: normaliser(c) };
  }
  if (cle === 'creeLe') return '<date>';
  if (cle === 'codeClasse' || cle === 'inscriptions' || cle === 'libre') return undefined; // ajouts du serveur (code de classe)
  if (cle === 'error' && MESSAGES_ADAPTES.some((r) => r.test(v))) return '<message adapté>';
  return v;
}
const ancien = {}, nouveau = {};
let n = 0;
async function pas(nom, action, p = {}) {
  n++;
  const pa = typeof p === 'function' ? p(ancien) : p;
  let pn = typeof p === 'function' ? p(nouveau) : p;
  if (action === 'studentRegister') { // ajout du serveur : le code de classe (le script Google l'ignore)
    const g = String(pn.code || '').toUpperCase().split('-').slice(0, 2).join('-');
    const r = await bd.un('select code from codes_classe where groupe = $1', [g]);
    pn = { ...pn, codeClasse: r ? r.code : '' };
  }
  const a = G.call(action, pa), b = await appeler({ action, ...pn });
  const ja = JSON.stringify(normaliser(a)), jb = JSON.stringify(normaliser(b));
  ok(n + '. ' + nom, ja === jb, { script: a, serveur: b });
  if (process.env.VOIR) console.log(n, nom, ja.slice(0, 300));
  return [a, b];
}
const garder = (cle, [a, b], champ = 'token') => { ancien[cle] = a[champ]; nouveau[cle] = b[champ]; };

try {
  await pas('getSchools vide', 'getSchools');
  await pas('admin : mauvais NIP', 'login', { identifiant: 'admin', pin: '1111111111' });
  garder('A', await pas('admin connecté', 'login', { identifiant: 'ADMIN ', pin: '9081726354' }));
  const A = (s) => ({ token: s.A });
  await pas('whoami admin', 'whoami', A);
  await pas('école invalide', 'saveSchool', (s) => ({ ...A(s), nouveau: true, id: 'é', nom: 'X' }));
  await pas('école EDL', 'saveSchool', (s) => ({ ...A(s), nouveau: true, id: 'edl', nom: 'École du Lac' }));
  await pas('école SJ', 'saveSchool', (s) => ({ ...A(s), nouveau: true, id: 'SJ', nom: ' Saint-Jean ' }));
  await pas('école en double', 'saveSchool', (s) => ({ ...A(s), nouveau: true, id: 'SJ', nom: 'Autre' }));
  await pas('école PDR (inactive)', 'saveSchool', (s) => ({ ...A(s), nouveau: true, id: 'PDR', nom: 'Des Rives' }));
  await pas('désactiver PDR', 'saveSchool', (s) => ({ ...A(s), id: 'PDR', actif: false }));
  await pas('app : id invalide', 'saveApp', (s) => ({ ...A(s), nouveau: true, id: 'A', matiere: 'math', nom: 'x' }));
  await pas('app : http refusé', 'saveApp', (s) => ({ ...A(s), id: 'algebre', matiere: 'math', url: 'http://x.org/' }));
  await pas('app : adresse d\'Algèbre²', 'saveApp', (s) => ({ ...A(s), id: 'algebre', matiere: 'math', nom: 'Algèbre²', icone: '➗', url: 'https://exemple.github.io/algebre-sec-2' }));
  await pas('app : Proportions (nouvelle)', 'saveApp', (s) => ({ ...A(s), nouveau: true, id: 'proportions', matiere: 'math', nom: 'Proportio', url: 'https://exemple.github.io/proportio/', ordre: 4 }));
  await pas('app : en double', 'saveApp', (s) => ({ ...A(s), nouveau: true, id: 'proportions', matiere: 'math', nom: 'P' }));
  await pas('app : nouvelle matière (sciences)', 'saveApp', (s) => ({ ...A(s), nouveau: true, id: 'atomes', matiere: 'sci', matiereNom: 'Sciences', nom: 'Atomes', url: 'https://exemple.org/atomes/', urlEns: 'https://exemple.org/atomes/prof.html', ordre: 2.5 }));
  await pas('app : inactive', 'saveApp', (s) => ({ ...A(s), nouveau: true, id: 'vieille', matiere: 'math', nom: 'Vieille', url: 'https://exemple.org/v/', actif: false }));
  await pas('listApps', 'listApps', A);
  await pas('getSchools : écoles actives et matières', 'getSchools');
  await pas('enseignant : matière inconnue', 'saveTeacher', (s) => ({ ...A(s), nouveau: true, nom: 'Mme Roy', identifiant: 'mroy', pin: '4321', matieres: ['math', 'chimie'] }));
  await pas('enseignant : aucune matière', 'saveTeacher', (s) => ({ ...A(s), nouveau: true, nom: 'Mme Roy', identifiant: 'mroy', pin: '4321', matieres: [] }));
  await pas('enseignant mroy (math)', 'saveTeacher', (s) => ({ ...A(s), nouveau: true, nom: 'Mme Roy', identifiant: 'MRoy', pin: '4321', matieres: 'math' }));
  await pas('enseignant lgagne (fr, en)', 'saveTeacher', (s) => ({ ...A(s), nouveau: true, nom: 'L. Gagné', identifiant: 'lgagne', pin: '7777', matieres: ['fr', 'en', 'fr'] }));
  await pas('identifiant admin réservé', 'saveTeacher', (s) => ({ ...A(s), nouveau: true, nom: 'X', identifiant: 'admin', pin: '7777', matieres: ['fr'] }));
  await pas('demande : sans matière', 'teacherSignup', { nom: 'M. Côté', ecole: 'EDL', identifiant: 'mcote', pin: '5555', matieres: [] });
  await pas('demande : école inactive', 'teacherSignup', { nom: 'M. Côté', ecole: 'PDR', identifiant: 'mcote', pin: '5555', matieres: ['math'] });
  await pas('demande : nom avec lien', 'teacherSignup', { nom: 'http://piege.com', ecole: 'EDL', identifiant: 'mcote', pin: '5555', matieres: ['math'] });
  await pas('demande mcote', 'teacherSignup', { nom: 'M.  Côté', ecole: 'edl', identifiant: 'mcote', pin: '5555', matieres: ['math', 'sci'], courriel: 'c@b.ca' });
  await pas('demande : identifiant pris', 'teacherSignup', { nom: 'Autre', ecole: 'EDL', identifiant: 'mroy', pin: '5555', matieres: ['math'] });
  await pas('connexion en attente', 'login', { identifiant: 'mcote', pin: '5555' });
  await pas('listTeachers', 'listTeachers', A);
  garder('T', await pas('mroy connectée', 'login', { identifiant: 'mroy', pin: '4321' }));
  garder('F', await pas('lgagne connecté', 'login', { identifiant: 'lgagne', pin: '7777' }));
  const T = (s) => ({ token: s.T }), F = (s) => ({ token: s.F });
  await pas('enseignant : action admin refusée', 'listApps', T);
  await pas('myApps (math)', 'myApps', T);
  await pas('myApps (fr, en)', 'myApps', F);
  await pas('groupe : matière non permise', 'createGroup', (s) => ({ ...T(s), ecole: 'EDL', numero: '501', matiere: 'fr' }));
  await pas('groupe : école inactive', 'createGroup', (s) => ({ ...T(s), ecole: 'PDR', numero: '501', matiere: 'math' }));
  await pas('groupe : numéro invalide', 'createGroup', (s) => ({ ...T(s), ecole: 'EDL', numero: '50a', matiere: 'math' }));
  await pas('groupe EDL-501 math', 'createGroup', (s) => ({ ...T(s), ecole: 'EDL', numero: '501', matiere: 'math' }));
  await pas('groupe en double (même enseignante)', 'createGroup', (s) => ({ ...T(s), ecole: 'EDL', numero: '501', matiere: 'math' }));
  await pas('groupe EDL-501 fr (autre enseignant)', 'createGroup', (s) => ({ ...F(s), ecole: 'EDL', numero: '501', matiere: 'fr', applications: 'plume' }));
  await pas('groupe SJ-12 math', 'createGroup', (s) => ({ ...T(s), ecole: 'SJ', numero: '12', matiere: 'math', applications: ['proportions'] }));
  await pas('admin : groupe pour mroy dans une matière non permise', 'createGroup', (s) => ({ ...A(s), ecole: 'SJ', numero: '13', matiere: 'fr', proprietaire: 'mroy' }));
  await pas('admin : groupe EDL-502 en pour lgagne', 'createGroup', (s) => ({ ...A(s), ecole: 'EDL', numero: '502', matiere: 'en', proprietaire: 'lgagne' }));
  await pas('admin : groupe en double', 'createGroup', (s) => ({ ...A(s), ecole: 'EDL', numero: '501', matiere: 'math' }));
  await pas('applications du groupe : inconnue', 'setGroupApps', (s) => ({ ...T(s), groupe: 'EDL-501', matiere: 'math', applications: ['plume'] }));
  await pas('applications du groupe : pas à moi', 'setGroupApps', (s) => ({ ...T(s), groupe: 'EDL-501', matiere: 'fr', applications: '*' }));
  await pas('applications du groupe : algebre, vieille', 'setGroupApps', (s) => ({ ...T(s), groupe: 'edl-501', matiere: 'MATH', applications: 'algebre, vieille' }));
  await pas('listGroups enseignante', 'listGroups', T);
  // Élèves
  await pas('code invalide', 'studentCheck', { code: 'xx' });
  await pas('groupe inexistant', 'studentCheck', { code: 'EDL-999-AB' });
  await pas('studentCheck', 'studentCheck', { code: 'edl-501-dl' });
  await pas('NIP de 5 chiffres', 'studentRegister', { code: 'EDL-501-DL', pin: '12345' });
  garder('e1', await pas('inscription DL', 'studentRegister', { code: 'EDL-501-DL', pin: '1234' }));
  await pas('inscription en double', 'studentRegister', { code: 'EDL-501-DL', pin: '1234' });
  garder('e2', await pas('inscription MP (SJ-12)', 'studentRegister', { code: 'SJ-12-MP', pin: '2468' }));
  await pas('inscription AB', 'studentRegister', { code: 'EDL-501-AB', pin: '1111' });
  await pas('NIP incorrect', 'studentLogin', { code: 'EDL-501-DL', pin: '9999' });
  garder('e1', await pas('connexion DL', 'studentLogin', { code: 'EDL-501-DL', pin: '1234' }));
  await pas('studentApps : jeton invalide', 'studentApps', { code: 'EDL-501-DL', token: 'faux' });
  await pas('studentApps (math + fr)', 'studentApps', (s) => ({ code: 'EDL-501-DL', token: s.e1 }));
  await pas('lancer Algèbre²', 'studentLaunch', (s) => ({ code: 'EDL-501-DL', token: s.e1, app: 'ALGEBRE' }));
  await pas('lancer Plume (adresse non configurée)', 'studentLaunch', (s) => ({ code: 'EDL-501-DL', token: s.e1, app: 'plume' }));
  await pas('lancer une app non offerte', 'studentLaunch', (s) => ({ code: 'EDL-501-DL', token: s.e1, app: 'proportions' }));
  await pas('lancer Proportions (SJ-12)', 'studentLaunch', (s) => ({ code: 'SJ-12-MP', token: s.e2, app: 'proportions' }));
  await pas('enseignant : lancer Algèbre²', 'launchTeacher', (s) => ({ ...T(s), app: 'algebre' }));
  await pas('enseignant : lancer Proportions', 'launchTeacher', (s) => ({ ...T(s), app: 'proportions' }));
  await pas('enseignant : app d\'une autre matière', 'launchTeacher', (s) => ({ ...T(s), app: 'plume' }));
  await pas('admin : lancer Atomes (adresse enseignant)', 'launchTeacher', (s) => ({ ...A(s), app: 'atomes' }));
  await pas('studentInfo', 'studentInfo', (s) => ({ ...T(s), code: 'EDL-501-AB' }));
  await pas('studentInfo : pas mon groupe', 'studentInfo', (s) => ({ ...F(s), code: 'SJ-12-MP' }));
  await pas('réinitialiser AB', 'resetStudentPin', (s) => ({ ...T(s), code: 'EDL-501-AB' }));
  await pas('AB : première connexion de nouveau', 'studentCheck', { code: 'EDL-501-AB' });
  await pas('AB : nouveau NIP', 'studentRegister', { code: 'EDL-501-AB', pin: '2222' });
  await pas('listGroups admin (nombre d\'élèves)', 'listGroups', A);
  // Administration
  await pas('approuver mcote', 'saveTeacher', (s) => ({ ...A(s), identifiant: 'mcote', actif: true }));
  await pas('mcote connecté', 'login', { identifiant: 'mcote', pin: '5555' });
  await pas('retirer toutes les matières', 'saveTeacher', (s) => ({ ...A(s), identifiant: 'mcote', matieres: [] }));
  await pas('changer matières de mroy', 'saveTeacher', (s) => ({ ...A(s), identifiant: 'mroy', matieres: ['math', 'sci'], nom: 'Mme Roy-Côté' }));
  await pas('whoami : matières à jour', 'whoami', T);
  await pas('réattribuer : matière non permise', 'reassignGroup', (s) => ({ ...A(s), groupe: 'SJ-12', matiere: 'math', proprietaire: 'lgagne' }));
  await pas('réattribuer SJ-12 à admin', 'reassignGroup', (s) => ({ ...A(s), groupe: 'SJ-12', matiere: 'math', proprietaire: 'admin' }));
  await pas('supprimer enseignant avec groupes', 'deleteTeacher', (s) => ({ ...A(s), identifiant: 'lgagne' }));
  await pas('supprimer école avec groupes', 'deleteSchool', (s) => ({ ...A(s), id: 'EDL' }));
  await pas('supprimer EDL-501 math (fr reste)', 'deleteGroup', (s) => ({ ...T(s), groupe: 'EDL-501', matiere: 'math' }));
  await pas('supprimer EDL-501 fr : comptes retirés', 'deleteGroup', (s) => ({ ...F(s), groupe: 'EDL-501', matiere: 'fr' }));
  await pas('élève d\'un groupe supprimé', 'studentLogin', { code: 'EDL-501-DL', pin: '1234' });
  await pas('supprimer app', 'deleteApp', (s) => ({ ...A(s), id: 'vieille' }));
  await pas('supprimer app inconnue', 'deleteApp', (s) => ({ ...A(s), id: 'vieille' }));
  await pas('changer NIP enseignant : trop court', 'changePin', (s) => ({ ...T(s), nouveau: '12' }));
  await pas('changer NIP enseignant', 'changePin', (s) => ({ ...T(s), nouveau: '86420' }));
  await pas('nouveau NIP accepté', 'login', { identifiant: 'mroy', pin: '86420' });
  await pas('NIP admin trop court', 'changePin', (s) => ({ ...A(s), nouveau: '1234' }));
  await pas('désactiver mroy', 'saveTeacher', (s) => ({ ...A(s), identifiant: 'mroy', actif: false }));
  await pas('session d\'un compte désactivé', 'listGroups', T);
  await pas('déconnexion', 'logout', F);
  await pas('session fermée', 'whoami', F);
  await pas('action inconnue', 'xyz', A);
  for (let i = 0; i < 5; i++) await pas('essai de NIP élève ' + (i + 1), 'studentLogin', { code: 'SJ-12-MP', pin: '0000' });
  await pas('élève bloqué après 5 essais', 'studentLogin', { code: 'SJ-12-MP', pin: '2468' });
  for (let i = 0; i < 5; i++) await pas('essai admin ' + (i + 1), 'login', { identifiant: 'admin', pin: '0000000000' });
  await pas('admin bloqué', 'login', { identifiant: 'admin', pin: '9081726354' });
  const sujets = (l) => l.map((m) => m.to + ' | ' + m.subject).join('\n');
  ok('mêmes courriels envoyés', sujets(G.ctx._courriels) === sujets(courriel.envoyes), { script: sujets(G.ctx._courriels), serveur: sujets(courriel.envoyes) });
  // NIP admin court (ancien format) : même refus, comme dans le script
  G.props.NIP_ADMIN_LONG = ''; await bd.q(`update parametres set valeur = '' where cle = 'NIP_ADMIN_LONG'`);
  G.cache['echecs_admin'] = undefined; await bd.q(`delete from cache where cle = 'echecs_admin'`);
  await pas('NIP admin de l\'ancien format', 'login', { identifiant: 'admin', pin: '9081726354' });
} catch (e) { console.error(e); ok('exception', false); }
await detruire();
process.exit(bilan() ? 1 : 0);
