// Tests propres au serveur du hub (protocole HTTP, configuration). La logique elle-même est vérifiée
// contre le vrai script Google dans tests/parite.test.js.
// Il faut un PostgreSQL de test : TEST_DATABASE_URL=postgres://… node tests/serveur.test.js
import { baseDeTest, verificateur } from '../lib/test-bd.js';
import { creerCache } from '../lib/cache.js';
import { creerServeur } from '../lib/http.js';
import { lireJeton } from '../lib/jetons.js';
import { creerActions, ACTIONS_GET } from '../actions.js';

const SECRET = 'ef'.repeat(32);
const { bd, detruire } = await baseDeTest('hub');
const { ok, bilan } = verificateur();
const actions = creerActions({ cache: creerCache(bd), courriel: { async envoyer() { return true; } }, secret: SECRET, env: {} });
const { serveur, appeler } = creerServeur({ nom: 'hub', bd, traiter: actions.traiter, actionsGet: ACTIONS_GET });
const call = (action, p = {}) => appeler({ action, ...p });

try {
  await new Promise((r) => serveur.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${serveur.address().port}`;
  let rep = await (await fetch(base + '/api?action=ping')).json();
  ok('GET ping', rep.ok && rep.app === 'hub' && rep.secret === true && !JSON.stringify(rep).includes(SECRET), rep);
  ok('GET : action sensible refusée', (await (await fetch(base + '/api?action=login')).json()).ok === false);
  rep = await (await fetch(base + '/api', { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'getSchools' }) })).json();
  ok('POST text/plain (comme Apps Script)', rep.ok && Array.isArray(rep.ecoles) && rep.matieres.length === 3, rep);
  ok('JSON invalide', (await (await fetch(base + '/api', { method: 'POST', body: '{x' })).json()).error === 'Requête invalide.');
  ok('santé', (await (await fetch(base + '/api/sante')).json()).ok === true);
  serveur.close();

  const apps = await bd.q('select id, url from applications order by ordre');
  ok('catalogue de départ : Algèbre², Plume, Verbes', apps.map((a) => a.id).join() === 'algebre,plume,verbes', apps);

  // Sans secret : le hub refuse de signer, comme le script
  const sans = creerActions({ cache: creerCache(bd), courriel: { async envoyer() { return true; } }, secret: '', env: {} });
  const { appeler: appelerSans } = creerServeur({ nom: 'hub', bd, traiter: sans.traiter });
  await bd.transaction((t) => actions.enregistrerNipAdmin(t, '9081726354'));
  const A = (await call('login', { identifiant: 'admin', pin: '9081726354' })).token;
  ok('admin connecté', !!A);
  const l = await appelerSans({ action: 'launchTeacher', token: A, app: 'algebre' });
  ok('secret manquant : refus clair', !l.ok && /HUB_SECRET/.test(l.error), l);
  const j = await call('launchTeacher', { token: A, app: 'algebre' });
  ok('jeton signé lisible par une application (aud algebre)', j.ok && lireJeton(j.token, SECRET, { aud: 'algebre' }).r === 'a', j);
  ok('nip-admin : le NIP court de l\'ancien format est marqué', (await bd.un(`select valeur from parametres where cle = 'NIP_ADMIN_LONG'`)).valeur === 'oui');
  // Numéros séquentiels (propres au titulaire du groupe)
  const mat = (await bd.un(`select matiere from applications where id = 'algebre'`)).matiere;
  await bd.q(`insert into ecoles (id, nom) values ('ESL', 'École test')`);
  await bd.q(`insert into enseignants (identifiant, nom, actif, matieres) values ('prof', 'Prof', true, $1)`, [[mat]]);
  await bd.q(`insert into groupes (groupe, matiere, enseignant) values ('ESL-201', $1, 'prof')`, [mat]);
  for (const c of ['ESL-201-ZA', 'ESL-201-AB', 'ESL-201-MC', 'ESL-202-XX']) await bd.q(`insert into eleves (code, nip_hash) values ($1, 'h')`, [c]);
  let le = await call('listStudents', { token: A, groupe: 'ESL-201' });
  ok('listStudents : 3 élèves du groupe, sans numéro', le.ok && le.eleves.length === 3 && le.titulaire === 'prof' && le.eleves.every((x) => x.numero === null && x.nipDefini), le);
  le = await call('saveNumbers', { token: A, groupe: 'ESL-201', numeros: { 'ESL-201-AB': 1, 'ESL-201-MC': 2, 'ESL-201-ZA': 3 } });
  ok('saveNumbers : ordre par numéro', le.ok && le.eleves.map((x) => x.initiales).join() === 'AB,MC,ZA', le);
  ok('saveNumbers : doublon refusé', /deux élèves/.test((await call('saveNumbers', { token: A, groupe: 'ESL-201', numeros: { 'ESL-201-AB': 2, 'ESL-201-MC': 2 } })).error || ''));
  ok('saveNumbers : conflit avec un numéro gardé refusé', /déjà celui/.test((await call('saveNumbers', { token: A, groupe: 'ESL-201', numeros: { 'ESL-201-AB': 3 } })).error || ''));
  ok('saveNumbers : élève d\'un autre groupe refusé', !(await call('saveNumbers', { token: A, groupe: 'ESL-201', numeros: { 'ESL-202-XX': 4 } })).ok);
  le = await call('saveNumbers', { token: A, groupe: 'ESL-201', numeros: { 'ESL-201-AB': 3, 'ESL-201-ZA': 1, 'ESL-201-MC': null } });
  ok('saveNumbers : échange + retrait (sans numéro à la fin)', le.ok && le.eleves.map((x) => `${x.initiales}${x.numero || ''}`).join() === 'ZA1,AB3,MC', le);
  const jt = lireJeton((await call('launchTeacher', { token: A, app: 'algebre' })).token, SECRET, { aud: 'algebre' });
  ok('jeton enseignant : numéros inclus', jt.nums && jt.nums['ESL-201-ZA'] === 1 && jt.nums['ESL-201-AB'] === 3 && !('ESL-201-MC' in jt.nums), jt);
  // Code de classe
  const lg = await call('listGroups', { token: A });
  const g201 = lg.groupes.find((g) => g.groupe === 'ESL-201');
  ok('listGroups : code de classe créé (5 caractères) et inscriptions ouvertes', /^[A-HJKMNP-Z2-9]{5}$/.test(g201.codeClasse) && g201.inscriptions === true, g201);
  ok('inscription sans code de classe refusée', /code de classe/.test((await call('studentRegister', { code: 'ESL-201-NV', pin: '1234' })).error || ''));
  ok('inscription avec un mauvais code refusée', /incorrect/.test((await call('studentRegister', { code: 'ESL-201-NV', pin: '1234', codeClasse: 'ZZZZZ' })).error || ''));
  const ins = await call('studentRegister', { code: 'esl-201-nv', pin: '1234', codeClasse: ' ' + g201.codeClasse.toLowerCase() });
  ok('inscription avec le bon code (minuscules, espaces) acceptée', ins.ok && !!ins.token, ins);
  const nc = await call('newClassCode', { token: A, groupe: 'ESL-201' });
  ok('nouveau code de classe', nc.ok && nc.codeClasse !== g201.codeClasse, nc);
  ok('ancien code refusé après régénération', !(await call('studentRegister', { code: 'ESL-201-QQ', pin: '1234', codeClasse: g201.codeClasse })).ok);
  ok('inscriptions fermées', (await call('setRegistration', { token: A, groupe: 'ESL-201', ouvertes: false })).inscriptions === false);
  ok('inscription refusée quand fermé', /fermées/.test((await call('studentRegister', { code: 'ESL-201-QQ', pin: '1234', codeClasse: nc.codeClasse })).error || ''));
  await call('resetStudentPin', { token: A, code: 'ESL-201-NV' });
  ok('NIP réinitialisé : rechoisir le NIP reste possible quand fermé (avec le code)', (await call('studentRegister', { code: 'ESL-201-NV', pin: '4321', codeClasse: nc.codeClasse })).ok);
  await call('setRegistration', { token: A, groupe: 'ESL-201', ouvertes: true });
  // Élèves retirés
  ok('retirer un élève', (await call('removeStudent', { token: A, code: 'ESL-201-NV' })).ok);
  le = await call('listStudents', { token: A, groupe: 'ESL-201' });
  ok('élève retiré : hors de la liste, dans « retirés »', !le.eleves.some((x) => x.code === 'ESL-201-NV') && le.retires.length === 1 && le.retires[0].retirePar === 'admin', le);
  ok('élève retiré : connexion refusée', /retiré/.test((await call('studentLogin', { code: 'ESL-201-NV', pin: '4321' })).error || ''));
  ok('élève retiré : jeton d\'appareil refusé', !(await call('studentApps', { code: 'ESL-201-NV', token: ins.token })).ok);
  ok('élève retiré : code non réutilisable', /retiré/.test((await call('studentRegister', { code: 'ESL-201-NV', pin: '1111', codeClasse: nc.codeClasse })).error || ''));
  ok('listGroups : retiré non compté', (await call('listGroups', { token: A })).groupes.find((g) => g.groupe === 'ESL-201').eleves === 3);
  const jr = lireJeton((await call('launchTeacher', { token: A, app: 'algebre' })).token, SECRET, { aud: 'algebre' });
  ok('jeton enseignant : élèves retirés (ret)', Array.isArray(jr.ret) && jr.ret.join() === 'ESL-201-NV', jr);
  ok('restaurer', (await call('restoreStudent', { token: A, code: 'ESL-201-NV' })).ok && (await call('studentLogin', { code: 'ESL-201-NV', pin: '4321' })).ok);
  // Enseignant : seulement ses groupes
  await bd.transaction((t) => t.q(`update enseignants set nip_hash = '', nip_sel = '' where identifiant = 'prof'`));
  await call('saveTeacher', { token: A, identifiant: 'prof', pin: '2468' });
  const P = (await call('login', { identifiant: 'prof', pin: '2468' })).token;
  ok('enseignant : retirer un élève de son groupe', (await call('removeStudent', { token: P, code: 'ESL-201-MC' })).ok);
  ok('enseignant : élève d\'un autre groupe refusé', !(await call('removeStudent', { token: P, code: 'ESL-202-XX' })).ok);
  ok('enseignant : code d\'un autre groupe refusé', !(await call('newClassCode', { token: P, groupe: 'ESL-202' })).ok);
  // Suppression définitive (admin) : chaque application efface ses données, puis le hub
  const appels = [];
  let reponseApp = { ok: true, supprimees: 7 };
  const avecFetch = creerActions({ cache: creerCache(bd), courriel: { async envoyer() { return true; } }, secret: SECRET, env: {},
    fetchImpl: async (url, o) => { appels.push({ url, corps: JSON.parse(o.body) }); return { json: async () => reponseApp }; } });
  const { appeler: appelerF } = creerServeur({ nom: 'hub', bd, traiter: avecFetch.traiter });
  await bd.q(`update applications set url = 'https://algebre.ecolenum.ca/' where id = 'algebre'`);
  await bd.q(`update applications set url = '' where id <> 'algebre'`);
  ok('suppression définitive : enseignant refusé', !(await appelerF({ action: 'purgeStudent', token: P, code: 'ESL-201-MC' })).ok);
  ok('suppression définitive : élève non retiré refusé', /Retire/.test((await appelerF({ action: 'purgeStudent', token: A, code: 'ESL-201-AB' })).error || ''));
  reponseApp = { ok: true, eleves: [{ code: 'esl-201-ab', vu: new Date().toISOString() }] };
  ok('en ligne : enseignant refusé', !(await appelerF({ action: 'onlineNow', token: P })).ok);
  { const r = await appelerF({ action: 'onlineNow', token: A });
    ok('en ligne : liste par appli + total', r.ok && r.total >= 1 && r.apps.length === 1 && r.apps[0].eleves[0].code === 'ESL-201-AB' && appels.at(-1).corps.action === 'onlineNow', r); }
  { const j = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });
    reponseApp = { ok: true, jours: [{ jour: j, eleves: 2, secondes: 150, codes: ['ESL-201-AB', 'ESL-201-ZZ'] }] };
    const r = await appelerF({ action: 'usageStats', token: A, jours: 30 });
    const l = r.ok && r.lignes.find((x) => x.jour === j);
    ok('statistiques : élèves différents, groupes, minutes', !!l && l.eleves >= 2 && l.groupes >= 1 && l.minutes >= 2 && r.resume.eleves7 >= 2 && appels.at(-1).corps.action === 'usageStats' && !JSON.stringify(r).includes('ESL-201-ZZ'), r); }
  reponseApp = { ok: false, error: 'panne' };
  const echec = await appelerF({ action: 'purgeStudent', token: A, code: 'ESL-201-MC' });
  ok('suppression définitive : appli en panne → élève gardé', !echec.ok && /Algèbre/.test(echec.error) && !!(await bd.un(`select 1 from eleves where code = 'ESL-201-MC'`)), echec);
  reponseApp = { ok: true, supprimees: 7 };
  appels.length = 0;
  const pur = await appelerF({ action: 'purgeStudent', token: A, code: 'esl-201-mc' });
  const jp = appels[0] && lireJeton(appels[0].corps.token, SECRET, { aud: 'algebre' });
  ok('suppression définitive : appel signé à l\'appli puis compte effacé', pur.ok && pur.supprimees === 7 && appels.length === 1 && appels[0].url === 'https://algebre.ecolenum.ca/api'
    && appels[0].corps.action === 'purgeStudents' && appels[0].corps.codes.join() === 'ESL-201-MC' && jp && jp.r === 'a' && !(await bd.un(`select 1 from eleves where code = 'ESL-201-MC'`)), { pur, appels });
  ok('session : jeton trop long refusé', !(await call('whoami', { token: 'x'.repeat(200) })).ok);
  { // Inscription libre (ex. groupe HOME) : aucun code demandé, mais les inscriptions fermées restent fermées
    const t2 = (await call('login', { identifiant: 'admin', pin: '9081726354' })).token;
    await bd.q(`insert into ecoles (id, nom) values ('HOME', 'Maison') on conflict do nothing`);
    await bd.q(`insert into groupes (groupe, matiere, enseignant) select 'HOME-1', matiere, 'admin' from applications limit 1`);
    ok('inscription libre : réglage', (await call('setRegistration', { token: t2, groupe: 'HOME-1', libre: true })).libre === true);
    ok('inscription libre : studentCheck l\'indique', (await call('studentCheck', { code: 'HOME-1-ZZ' })).codeLibre === true);
    ok('inscription libre : sans code', (await call('studentRegister', { code: 'HOME-1-ZZ', pin: '1234' })).ok);
    await call('setRegistration', { token: t2, groupe: 'HOME-1', ouvertes: false });
    ok('inscription libre mais fermée : refusée', /fermées/.test((await call('studentRegister', { code: 'HOME-1-YY', pin: '1234' })).error || ''));
    await call('setRegistration', { token: t2, groupe: 'HOME-1', ouvertes: true, libre: false });
    ok('libre retiré : code exigé', /code de classe/.test((await call('studentRegister', { code: 'HOME-1-YY', pin: '1234' })).error || ''));
  }
} catch (e) { console.error(e); ok('exception', false); }
await detruire();
process.exit(bilan() ? 1 : 0);
