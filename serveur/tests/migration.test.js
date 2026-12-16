// Test de la migration : le VRAI script Google (apps-script/Code.gs, services simulés) crée des comptes,
// on exporte sa feuille en .xlsx (comme « Fichier › Télécharger › Excel »), on l'importe dans PostgreSQL,
// puis le nouveau serveur doit accepter les mêmes NIP et donner les mêmes réponses. Enfin, l'export de retour doit redonner la même feuille.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { baseDeTest, verificateur } from '../lib/test-bd.js';
import { creerCache } from '../lib/cache.js';
import { creerServeur } from '../lib/http.js';
import { lireJeton } from '../lib/jetons.js';
import { instantVersMurale } from '../lib/dates.js';
import { lireClasseur, importer, exporter } from '../lib/feuilles.js';
import { creerActions } from '../actions.js';
import correspondance from '../migration/correspondance.js';

const require = createRequire(import.meta.url);
const { creerContexte } = require('../../tests/gas-mock.cjs');
const ExcelJS = createRequire(path.resolve('migration/package.json'))('exceljs');
const { ok, bilan } = verificateur();
const estDate = (v) => Object.prototype.toString.call(v) === '[object Date]';
const enDate = (v) => (estDate(v) ? instantVersMurale(new Date(v.getTime())) : v);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'migr-'));
const SECRET = 'cd'.repeat(32);

// 1. L'ancien script crée des données
const { ctx, call, sheets, props } = creerContexte(new URL('../../apps-script/Code.gs', import.meta.url).pathname);
ctx.preparerFeuille();
props.HUB_SECRET = SECRET;
ctx.enregistrerNipAdmin_('9081726354');
const A = call('login', { identifiant: 'admin', pin: '9081726354' }).token;
call('saveApp', { token: A, id: 'algebre', matiere: 'math', nom: 'Algèbre²', icone: '➗', url: 'https://dagnelrecit.github.io/algebre-sec-2/' });
call('saveApp', { token: A, nouveau: true, id: 'proportions', matiere: 'math', nom: 'Proportio', url: 'https://dagnelrecit.github.io/proportio/', ordre: 4 });
call('saveSchool', { token: A, nouveau: true, id: 'EDL', nom: 'École du Lac' });
call('saveSchool', { token: A, nouveau: true, id: 'SJ', nom: 'École Saint-Jean' });
call('saveTeacher', { token: A, nouveau: true, nom: 'Mme Roy', identifiant: 'mroy', pin: '4321', matieres: ['math', 'fr'] });
call('teacherSignup', { nom: 'M. Côté', ecole: 'EDL', identifiant: 'mcote', pin: '5555', matieres: ['en'], courriel: 'a@b.ca' });
const T = call('login', { identifiant: 'mroy', pin: '4321' }).token;
call('createGroup', { token: T, ecole: 'EDL', numero: '201', matiere: 'math' });
call('createGroup', { token: T, ecole: 'EDL', numero: '201', matiere: 'fr', applications: ['plume'] });
call('createGroup', { token: T, ecole: 'SJ', numero: '12', matiere: 'math', applications: ['proportions'] });
['DL', 'AB', 'AB2', 'XYZ'].forEach((ini, i) => call('studentRegister', { code: 'EDL-201-' + ini, pin: String(1000 + i * 1111) }));
call('studentRegister', { code: 'SJ-12-MP', pin: '2468' });
call('resetStudentPin', { token: T, code: 'EDL-201-XYZ' });
ok('données de départ créées par le script', sheets['Élèves'].rows.length === 6 && sheets.Groupes.rows.length === 4);
const avant = { groupes: call('listGroups', { token: T }), info: call('studentInfo', { token: T, code: 'EDL-201-XYZ' }) };

// 2. Export .xlsx « comme Google » (dates sans fuseau = heure du Québec)
const ONGLETS = ['Applications', 'Écoles', 'Groupes', 'Enseignants', 'Élèves'];
const wb = new ExcelJS.Workbook();
for (const nom of ONGLETS) { const ws = wb.addWorksheet(nom); sheets[nom].rows.forEach((r) => ws.addRow(Array.from(r, enDate))); }
const fichier = path.join(tmp, 'hub.xlsx');
await wb.xlsx.writeFile(fichier);

// 3. Import
const { bd, detruire } = await baseDeTest('hub_migr');
try {
  const classeur = await lireClasseur(fichier);
  Object.assign(process.env, { MIGRATION_NIP_SEL: props.NIP_SEL, MIGRATION_NIP_HASH: props.NIP_HASH, MIGRATION_NIP_ADMIN_LONG: props.NIP_ADMIN_LONG });
  let r = await importer(bd, correspondance, classeur, { essai: true, remplacer: true });
  ok('répétition : totaux identiques', r.ok && r.annule, r);
  ok('répétition : rien n\'est gardé', (await bd.un('select count(*)::int n from eleves')).n === 0);
  r = await importer(bd, correspondance, classeur, {});
  ok('tables non vides : refus sans --remplacer', false, r);
} catch (e) { ok('tables non vides : refus sans --remplacer', /--remplacer/.test(e.message), e.message); }
try {
  const classeur = await lireClasseur(fichier);
  const r = await importer(bd, correspondance, classeur, { remplacer: true });
  ok('import : chaque onglet', r.ok && !r.annule && r.onglets.every((o) => o.ok && o.lues === o.inserees), r.onglets);
  ok('import : contrôles', r.controles.length === 4 && r.controles.every((c) => c.ok), r.controles);
  ok('adresses inchangées (applications pas encore migrées)', (await bd.un(`select url from applications where id = 'algebre'`)).url === 'https://dagnelrecit.github.io/algebre-sec-2/');
  const d0 = new Date(sheets['Élèves'].rows[1][5].getTime()), d1 = (await bd.un(`select cree_le from eleves where code = 'EDL-201-DL'`)).cree_le;
  ok('dates : même instant (à la seconde)', Math.abs(d0 - d1) < 1000, [d0, d1]);

  // 4. Le nouveau serveur accepte les comptes de la feuille, avec le même secret
  const { appeler } = creerServeur({ nom: 'hub', bd, traiter: creerActions({ cache: creerCache(bd), courriel: { envoyer: async () => true }, secret: SECRET, env: {} }).traiter });
  const c = (action, p = {}) => appeler({ action, ...p });
  ok('NIP admin repris', (await c('login', { identifiant: 'admin', pin: '9081726354' })).ok);
  const t2 = await c('login', { identifiant: 'mroy', pin: '4321' });
  ok('NIP enseignant repris', t2.ok && t2.session.matieres.join() === 'math,fr', t2);
  ok('demande en attente reprise', /attente/.test((await c('login', { identifiant: 'mcote', pin: '5555' })).error));
  const e1 = await c('studentLogin', { code: 'EDL-201-AB2', pin: '3222' });
  ok('NIP élève repris (AB2), applications des deux matières', e1.ok && e1.apps.map((a) => a.id).join() === 'algebre,plume,proportions', e1);
  ok('mauvais NIP refusé', !(await c('studentLogin', { code: 'EDL-201-AB2', pin: '3223' })).ok);
  ok('NIP réinitialisé : première connexion', (await c('studentCheck', { code: 'EDL-201-XYZ' })).nipDefini === false);
  const l = await c('studentLaunch', { code: 'SJ-12-MP', token: (await c('studentLogin', { code: 'SJ-12-MP', pin: '2468' })).token, app: 'proportions' });
  ok('jeton pour Proportio (aud « proportions »)', l.ok && lireJeton(l.token, SECRET, { aud: 'proportions' }).code === 'SJ-12-MP', l);
  const norm = (o) => JSON.stringify(o, (k, v) => (k === 'token' || k === 'codeClasse' || k === 'inscriptions' || k === 'libre' ? undefined : v)); // code de classe : ajout du serveur
  ok('listGroups identique avant / après', norm(avant.groupes) === norm(await c('listGroups', { token: t2.token })));
  ok('studentInfo identique avant / après', norm(avant.info) === norm(await c('studentInfo', { token: t2.token, code: 'EDL-201-XYZ' })));

  // 5. Export de retour : la feuille redevient identique
  const retour = path.join(tmp, 'retour.xlsx');
  await exporter(bd, correspondance, retour);
  const re = await lireClasseur(retour);
  const nv = (v) => (v instanceof Date ? Math.round(v.getTime() / 1000) : v === true ? 'TRUE' : v === false ? 'FALSE' : String(v ?? ''));
  const origine = (nom) => sheets[nom].rows.map((r) => r.map((v) => nv(enDate(v))));
  for (const nom of ['Applications', 'Écoles', 'Groupes']) {
    const a = origine(nom), b = re[nom].map((r) => r.map(nv));
    ok('retour identique : ' + nom, JSON.stringify(a) === JSON.stringify(b), { avant: a, apres: b });
  }
  ok('retour : NIP des élèves identiques', re['Élèves'].slice(1).map((r) => r[1]).join() === sheets['Élèves'].rows.slice(1).map((r) => r[1]).join());
  ok('retour : NIP des enseignants identiques', re.Enseignants.slice(1).map((r) => r[2]).join() === sheets.Enseignants.rows.slice(1).map((r) => r[2]).join());
} catch (e) { console.error(e); ok('exception', false); }
await detruire();
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(bilan() ? 1 : 0);
