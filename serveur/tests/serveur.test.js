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
  ok('session : jeton trop long refusé', !(await call('whoami', { token: 'x'.repeat(200) })).ok);
} catch (e) { console.error(e); ok('exception', false); }
await detruire();
process.exit(bilan() ? 1 : 0);
