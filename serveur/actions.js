/**
 * actions.js — Hub du secondaire : la logique de apps-script/Code.gs, portée vers PostgreSQL.
 * Mêmes actions, mêmes paramètres, mêmes réponses et mêmes messages que le script Google :
 * le site (index.html, enseignant.html) n'a besoin que de la nouvelle adresse de l'API.
 * Les NIP sont hachés exactement comme avant et les jetons sont signés avec le même HUB_SECRET :
 * les comptes importés de la feuille restent valides, et les applications encore sur Google acceptent les jetons.
 * (Le menu « 4. Importer les exports des anciennes applications » n'est pas repris : il servait une seule fois.)
 */
import { erreur } from './lib/erreurs.js';
import { hacher, signerJeton, nouveauJeton, nouveauSel } from './lib/jetons.js';
import { formaterDate } from './lib/dates.js';
import { randomInt } from 'node:crypto';

export const VERSION_HUB = 1;
export const ACTIONS_GET = ['ping', 'getSchools'];
const RX_ECOLE = /^[A-Z0-9]{2,6}$/;
const RX_GROUPE = /^[A-Z0-9]{2,6}-\d{1,4}$/;
const RX_CODE = /^([A-Z0-9]{2,6}-\d{1,4})-[A-Z]{2,4}\d?$/;
const RX_MATIERE = /^[a-z0-9]{2,12}$/;
const RX_APPID = /^[a-z0-9]{2,20}$/;
const DUREE_JETON_ELEVE = 180 * 86400000;      // jeton d'appareil : 180 jours
const DUREE_SESSION = 21600;                   // session enseignant : 6 heures (secondes)
const DUREE_JETON_APP_ELEVE = 12 * 3600000;    // jeton remis à une application (élève) : 12 heures
const DUREE_JETON_APP_ENS = 6 * 3600000;       // jeton remis à une application (enseignant) : 6 heures
const ADMIN = 'admin';
const RX_NIP_ADMIN = /^\d{10,12}$/;
const MAX_ECHECS = 5;
const ALPHABET_CODE = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // sans I, L, O, 0, 1 (faciles à confondre)
const LONGUEUR_CODE = 5;
const MSG_RETIRE = 'Ton compte a été retiré de ce groupe. Si c\'est une erreur, vois avec ton enseignant·e.';
const MAX_ECHECS_CODE = 30;                    // mauvais codes de classe tolérés par groupe, par 15 minutes

/* ================= Outils ================= */
const nipValide = (nip) => /^\d{4,8}$/.test(String(nip || ''));
const txt = (v, max) => String(v === undefined || v === null ? '' : v).slice(0, max || 300);
const iso = (d) => (d instanceof Date ? d.toISOString() : String(d || ''));
const listeCles = (texte) => (Array.isArray(texte) ? texte.join(',') : String(texte || '')).split(',').map((x) => x.trim().toLowerCase()).filter((x, i, a) => x && a.indexOf(x) === i);
const urlConfiguree = (u) => /^https:\/\/[^\s]+$/.test(u) && !/VOTRE-COMPTE/i.test(u);
const sansDoublons = (l) => l.filter((x, i, a) => a.indexOf(x) === i);
const nouveauCodeClasse = () => Array.from({ length: LONGUEUR_CODE }, () => ALPHABET_CODE[randomInt(ALPHABET_CODE.length)]).join('');
const normaliserCodeClasse = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');

export function creerActions({ cache, courriel, secret, env = process.env, fetchImpl = globalThis.fetch }) {
  /* ---------- lecture des « onglets » ---------- */
  const lireEcoles = async (t) => (await t.q('select id, nom, active from ecoles order by rang')).map((r) => ({ id: r.id, nom: r.nom.trim(), actif: r.active }));
  const lireApps = async (t) => (await t.q('select * from applications order by coalesce(nullif(ordre, 0), 99), rang')).map((r) => {
    let url = r.url.trim();
    if (url && !/\/$/.test(url)) url += '/';
    return { id: r.id, matiere: r.matiere, matiereNom: (r.matiere_nom || r.matiere).trim(), nom: (r.nom || r.id).trim(), description: r.description, icone: r.icone || '📘',
      url, urlEns: r.url_ens.trim(), actif: r.active, ordre: r.ordre || 99 };
  });
  const lireGroupes = async (t) => (await t.q('select groupe, matiere, enseignant, applications from groupes order by rang')).map((r) => ({
    groupe: r.groupe, matiere: r.matiere, enseignant: r.enseignant, apps: r.applications === null ? '*' : r.applications }));
  const versEnseignant = (r) => ({ identifiant: r.identifiant, nom: r.nom, hash: r.nip_hash, sel: r.nip_sel, actif: r.actif, creeLe: iso(r.cree_le),
    enAttente: r.demande.toLowerCase() === 'en attente', ecole: r.ecole_indiquee, courriel: r.courriel, matieres: listeCles(r.matieres) });
  const lireEnseignants = async (t) => (await t.q('select * from enseignants order by rang')).map(versEnseignant);
  const trouverEnseignant = async (t, id) => { const r = await t.un('select * from enseignants where identifiant = $1', [String(id || '').toLowerCase()]); return r ? versEnseignant(r) : null; };
  const param = async (t, cle) => { const r = await t.un('select valeur from parametres where cle = $1', [cle]); return r ? r.valeur : null; };
  const courrielAdmin = async (t) => (await param(t, 'COURRIEL_ADMIN')) || env.COURRIEL_ADMIN || '';

  const toutesMatieres = async (t) => sansDoublons((await lireApps(t)).map((a) => a.matiere));
  async function matieresNoms(t) { const o = {}; (await lireApps(t)).forEach((a) => { if (!o[a.matiere]) o[a.matiere] = a.matiereNom; }); return o; }
  async function listeMatieres(t) { const mn = await matieresNoms(t); return Object.keys(mn).map((k) => ({ cle: k, nom: mn[k] })); }
  const appComplete = (a) => ({ id: a.id, matiere: a.matiere, matiereNom: a.matiereNom, nom: a.nom, description: a.description, icone: a.icone, url: a.url, urlEns: a.urlEns, actif: a.actif, ordre: a.ordre, configuree: urlConfiguree(a.url) });
  /** Applications visibles par un élève/enseignant : juste ce que l'écran affiche. */
  const appsPubliques = (liste) => liste.map((x) => { const a = x.app; return { id: a.id, matiere: a.matiere, matiereNom: a.matiereNom, nom: a.nom, description: a.description, icone: a.icone, configuree: urlConfiguree(a.url) }; });

  async function reserverEssai(cle, message) {
    const n = await cache.reserver(cle, MAX_ECHECS, 300);
    if (!n) throw erreur(message);
    return n;
  }
  async function alerterAdmin(t) {
    if (await cache.get('alerte_admin')) return;
    await cache.put('alerte_admin', '1', 3600);
    const dest = await courrielAdmin(t);
    if (dest) await courriel.envoyer({ to: dest, name: 'Hub', subject: 'Hub — alerte : essais répétés sur le compte administrateur',
      body: MAX_ECHECS + ' NIP incorrects viennent d\'être entrés pour l\'identifiant « admin » (' + formaterDate(new Date()) + ').\n\n' +
        'Si ce n\'est pas toi, quelqu\'un essaie peut-être de deviner ton NIP. Le compte est bloqué 5 minutes après chaque série d\'essais.\n' +
        'Par prudence, change ton NIP : espace enseignant du hub (identifiant admin) › « Changer mon NIP ».' });
  }
  const signer = (charge) => {
    if (!secret) throw erreur('Le hub n\'est pas encore configuré (secret manquant) : HUB_SECRET manque dans la configuration du serveur.');
    return signerJeton(charge, secret);
  };

  /* ================= Sessions enseignant et administrateur ================= */
  async function enregistrerNipAdmin(t, nip) {
    const sel = nouveauSel();
    await t.q(`insert into parametres (cle, valeur) values ('NIP_SEL', $1), ('NIP_HASH', $2), ('NIP_ADMIN_LONG', $3)
               on conflict (cle) do update set valeur = excluded.valeur`, [sel, hacher(sel + nip), RX_NIP_ADMIN.test(String(nip)) ? 'oui' : '']);
  }
  async function connexion(t, identifiant, nip) {
    const id = String(identifiant || '').trim().toLowerCase();
    if (!id) throw erreur('Entre ton identifiant.');
    const cleEchecs = 'echecs_' + id;
    const essai = await reserverEssai(cleEchecs, 'Trop d\'essais pour cet identifiant. Réessaie dans 5 minutes.');
    let session = null;
    if (id === ADMIN) {
      const hash = await param(t, 'NIP_HASH');
      if (!hash) throw erreur('Aucun NIP administrateur : sur le serveur, lance « npm run nip-admin » (voir le guide).');
      if ((await param(t, 'NIP_ADMIN_LONG')) !== 'oui') {
        await cache.remove(cleEchecs);
        throw erreur('Le NIP administrateur doit contenir de 10 à 12 chiffres. Sur le serveur, lance « npm run nip-admin », puis reconnecte-toi.');
      }
      if (hacher(((await param(t, 'NIP_SEL')) || '') + String(nip || '')) === hash) session = { id: ADMIN, role: 'admin', nom: 'Administrateur', matieres: await toutesMatieres(t) };
    } else {
      const e = await trouverEnseignant(t, id);
      if (e && hacher(e.sel + String(nip || '')) === e.hash) {
        if (e.enAttente) throw erreur('Ta demande de compte est en attente d\'approbation par l\'administrateur. Tu pourras te connecter dès qu\'elle sera acceptée.');
        if (e.actif) session = { id: e.identifiant, role: 'enseignant', nom: e.nom, matieres: e.matieres };
      }
    }
    if (!session) {
      if (id === ADMIN && essai >= MAX_ECHECS) await alerterAdmin(t);
      throw erreur('Identifiant ou NIP incorrect.');
    }
    await cache.remove(cleEchecs);
    const jeton = nouveauJeton();
    await cache.put('s_' + jeton, JSON.stringify(session), DUREE_SESSION);
    return { ok: true, token: jeton, session };
  }
  async function sessionDe(t, jeton) {
    if (!jeton || String(jeton).length > 100) throw erreur('Session expirée : reconnecte-toi.');
    const brut = await cache.get('s_' + jeton);
    if (!brut) throw erreur('Session expirée : reconnecte-toi.');
    const s = JSON.parse(brut);
    if (s.role === 'enseignant') {
      const e = await trouverEnseignant(t, s.id);
      if (!e || !e.actif) { await cache.remove('s_' + jeton); throw erreur('Session expirée : compte désactivé.'); }
      s.matieres = e.matieres; s.nom = e.nom; // les changements de matières s'appliquent tout de suite
    } else s.matieres = await toutesMatieres(t);
    await cache.put('s_' + jeton, JSON.stringify(s), DUREE_SESSION);
    return s;
  }
  async function definirNipEnseignant(t, id, nip) {
    const sel = nouveauSel();
    const r = await t.q('update enseignants set nip_hash = $2, nip_sel = $3 where identifiant = $1 returning 1', [id, hacher(sel + nip), sel]);
    if (!r.length) throw erreur('Enseignant introuvable.');
  }
  async function changerMonNip(t, s, nouveau) {
    if (s.role === 'admin') {
      if (!RX_NIP_ADMIN.test(String(nouveau || ''))) throw erreur('Le NIP administrateur doit contenir de 10 à 12 chiffres.');
      await enregistrerNipAdmin(t, String(nouveau)); return { ok: true };
    }
    if (!nipValide(nouveau)) throw erreur('Le NIP doit contenir de 4 à 8 chiffres.');
    await definirNipEnseignant(t, s.id, String(nouveau));
    return { ok: true };
  }

  /* ================= Catalogue des applications ================= */
  async function sauverApp(t, req) {
    const id = String(req.id || '').trim().toLowerCase();
    if (!RX_APPID.test(id)) throw erreur('Identifiant de l\'application : 2 à 20 lettres minuscules ou chiffres (ex. algebre).');
    const matiere = String(req.matiere || '').trim().toLowerCase();
    if (!RX_MATIERE.test(matiere)) throw erreur('Clé de la matière : 2 à 12 lettres minuscules ou chiffres (ex. math, fr, en).');
    const url = String(req.url || '').trim();
    if (url && !/^https:\/\/[^\s]+$/.test(url)) throw erreur('L\'adresse doit commencer par https://');
    const urlEns = String(req.urlEns || '').trim();
    if (urlEns && !/^https:\/\/[^\s]+$/.test(urlEns)) throw erreur('L\'adresse de l\'espace enseignant doit commencer par https://');
    await t.verrou();
    const apps = await lireApps(t);
    const a = apps.find((x) => x.id === id);
    const matiereNom = String(req.matiereNom || '').trim().slice(0, 40) || ((await matieresNoms(t))[matiere] || matiere);
    const v = [id, matiere, txt(matiereNom, 40), txt(req.nom || id, 60), txt(req.description, 160), String(req.icone || '📘').slice(0, 4), url, urlEns,
      typeof req.actif === 'boolean' ? req.actif : true, Number(req.ordre) || (a ? a.ordre : apps.length + 1)];
    if (req.nouveau) {
      if (a) throw erreur('Cet identifiant d\'application existe déjà.');
      if (!String(req.nom || '').trim()) throw erreur('Entre le nom de l\'application.');
      await t.q('insert into applications (id, matiere, matiere_nom, nom, description, icone, url, url_ens, active, ordre) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)', v);
      return { ok: true };
    }
    if (!a) throw erreur('Application introuvable.');
    await t.q('update applications set matiere=$2, matiere_nom=$3, nom=$4, description=$5, icone=$6, url=$7, url_ens=$8, active=$9, ordre=$10 where id = $1', v);
    return { ok: true };
  }
  async function supprimerApp(t, id) {
    id = String(id || '').trim().toLowerCase();
    await t.verrou();
    if (!(await t.q('delete from applications where id = $1 returning 1', [id])).length) throw erreur('Application introuvable.');
    return { ok: true };
  }

  /* ================= Enseignants ================= */
  async function listeEnseignants(t) {
    const groupes = await lireGroupes(t);
    return (await lireEnseignants(t)).map((e) => ({ identifiant: e.identifiant, nom: e.nom, actif: e.actif, enAttente: e.enAttente, ecole: e.ecole, courriel: e.courriel, creeLe: e.creeLe,
      matieres: e.matieres, groupes: groupes.filter((g) => g.enseignant === e.identifiant).map((g) => g.groupe + ' (' + g.matiere + ')') }));
  }
  async function matieresValides(t, liste) {
    const connues = await toutesMatieres(t);
    const m = (Array.isArray(liste) ? liste : listeCles(liste)).map((x) => String(x).trim().toLowerCase()).filter((x, i, a) => x && a.indexOf(x) === i);
    m.forEach((x) => { if (!connues.includes(x)) throw erreur('Matière inconnue : ' + x + '.'); });
    return m;
  }
  async function sauverEnseignant(t, req) {
    const id = String(req.identifiant || '').trim().toLowerCase();
    if (!/^[a-z0-9._-]{2,20}$/.test(id)) throw erreur('Identifiant : 2 à 20 caractères (lettres minuscules, chiffres, point, tiret).');
    if (id === ADMIN) throw erreur('L\'identifiant « admin » est réservé.');
    const nom = String(req.nom || '').trim().slice(0, 60);
    await t.verrou();
    const e = await trouverEnseignant(t, id);
    if (req.nouveau) {
      if (e) throw erreur('Cet identifiant existe déjà.');
      if (!nom) throw erreur('Entre le nom de l\'enseignant.');
      if (!nipValide(req.pin)) throw erreur('Le NIP doit contenir de 4 à 8 chiffres.');
      const m = await matieresValides(t, req.matieres);
      if (!m.length) throw erreur('Coche au moins une matière.');
      const sel = nouveauSel();
      await t.q('insert into enseignants (identifiant, nom, nip_hash, nip_sel, actif, cree_le, matieres) values ($1, $2, $3, $4, true, now(), $5)', [id, txt(nom), hacher(sel + String(req.pin)), sel, m]);
      return { ok: true };
    }
    if (!e) throw erreur('Enseignant introuvable.');
    if (nom) await t.q('update enseignants set nom = $2 where identifiant = $1', [id, txt(nom)]);
    if (req.matieres !== undefined) {
      const m = await matieresValides(t, req.matieres);
      if (!m.length && !e.enAttente) throw erreur('Coche au moins une matière.');
      await t.q('update enseignants set matieres = $2 where identifiant = $1', [id, m]);
    }
    if (typeof req.actif === 'boolean') await t.q('update enseignants set actif = $2 where identifiant = $1', [id, req.actif]);
    if (req.actif === true && e.enAttente) {
      await t.q('update enseignants set demande = $2 where identifiant = $1', [id, 'approuvée le ' + formaterDate(new Date()).slice(0, 10)]);
      if (e.courriel) await courriel.envoyer({ to: e.courriel, name: 'Hub', subject: 'Hub — ton compte enseignant est activé',
        body: 'Bonjour ' + e.nom + ',\n\nTon compte enseignant a été approuvé.\nIdentifiant : ' + e.identifiant + '\nNIP : celui que tu as choisi lors de ta demande.\n\n' +
          'Connecte-toi à l\'espace enseignant du hub pour créer tes groupes.' });
    }
    if (req.pin) { if (!nipValide(req.pin)) throw erreur('Le NIP doit contenir de 4 à 8 chiffres.'); await definirNipEnseignant(t, id, String(req.pin)); }
    return { ok: true };
  }
  async function supprimerEnseignant(t, id) {
    id = String(id || '').toLowerCase();
    await t.verrou();
    if (!(await trouverEnseignant(t, id))) throw erreur('Enseignant introuvable.');
    if ((await lireGroupes(t)).some((g) => g.enseignant === id)) throw erreur('Cet enseignant a encore des groupes : réattribue-les ou supprime-les d\'abord.');
    await t.q('delete from enseignants where identifiant = $1', [id]);
    return { ok: true };
  }

  /* ================= Demandes de comptes ================= */
  async function demanderCompte(t, req) {
    const id = String(req.identifiant || '').trim().toLowerCase();
    const nom = String(req.nom || '').trim().replace(/\s+/g, ' ').slice(0, 60);
    const ecole = String(req.ecole || '').trim().toUpperCase();
    const adresse = String(req.courriel || '').trim().slice(0, 120);
    if (!nom) throw erreur('Entre ton nom.');
    if (!/^(?:[\p{L}'’ -]|\.(?= |$))+$/u.test(nom)) throw erreur('Ton nom ne peut contenir que des lettres, des espaces, des tirets et des apostrophes (ex. Mme Tremblay).');
    if (!/^[a-z0-9._-]{2,20}$/.test(id)) throw erreur('Identifiant : 2 à 20 caractères (lettres minuscules, chiffres, point, tiret).');
    if (id === ADMIN) throw erreur('L\'identifiant « admin » est réservé.');
    if (!nipValide(req.pin)) throw erreur('Le NIP doit contenir de 4 à 8 chiffres.');
    if (adresse && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(adresse)) throw erreur('Adresse courriel invalide.');
    const e = (await lireEcoles(t)).find((x) => x.id === ecole && x.actif);
    if (!e) throw erreur('Choisis ton école.');
    const matieres = await matieresValides(t, req.matieres);
    if (!matieres.length) throw erreur('Choisis au moins une matière.');
    await t.verrou();
    const n = Number((await cache.get('demandes_heure')) || 0);
    if (n >= 10) throw erreur('Trop de demandes en peu de temps. Réessaie dans une heure.');
    if (await trouverEnseignant(t, id)) throw erreur('Cet identifiant est déjà utilisé : choisis-en un autre.');
    await cache.put('demandes_heure', String(n + 1), 3600);
    const sel = nouveauSel();
    await t.q(`insert into enseignants (identifiant, nom, nip_hash, nip_sel, actif, cree_le, demande, ecole_indiquee, courriel, matieres)
               values ($1, $2, $3, $4, false, now(), 'en attente', $5, $6, $7)`, [id, txt(nom), hacher(sel + String(req.pin)), sel, txt(e.nom), txt(adresse), matieres]);
    const dest = await courrielAdmin(t);
    if (dest) await courriel.envoyer({ to: dest, name: 'Hub', subject: 'Hub — nouvelle demande de compte enseignant',
      body: 'Une nouvelle demande de compte enseignant attend ton approbation.\n\n' +
        'Nom : ' + nom + '\nIdentifiant : ' + id + '\nÉcole : ' + e.nom + '\nMatières demandées : ' + matieres.join(', ') + (adresse ? '\nCourriel : ' + adresse : '') +
        '\nDate : ' + formaterDate(new Date()) + '\n\n' +
        'Pour l\'approuver ou la refuser : ouvre toi-même l\'espace enseignant du hub (identifiant admin) › onglet « Enseignants » › Demandes en attente.\n' +
        'Ce courriel ne contient jamais de lien : n\'en suis aucun qui prétendrait venir du hub.' });
    return { ok: true };
  }

  /* ================= Écoles ================= */
  async function sauverEcole(t, req) {
    const id = String(req.id || '').trim().toUpperCase();
    if (!RX_ECOLE.test(id)) throw erreur('Code de l\'école : 2 à 6 lettres ou chiffres (ex. SJ, ESM, PDR).');
    const nom = String(req.nom || '').trim().slice(0, 80);
    await t.verrou();
    const e = (await lireEcoles(t)).find((x) => x.id === id);
    if (req.nouveau) {
      if (e) throw erreur('Ce code d\'école existe déjà.');
      if (!nom) throw erreur('Entre le nom de l\'école.');
      await t.q('insert into ecoles (id, nom, active, creee_le) values ($1, $2, true, now())', [id, txt(nom)]);
      return { ok: true };
    }
    if (!e) throw erreur('École introuvable.');
    if (nom) await t.q('update ecoles set nom = $2 where id = $1', [id, txt(nom)]);
    if (typeof req.actif === 'boolean') await t.q('update ecoles set active = $2 where id = $1', [id, req.actif]);
    return { ok: true };
  }
  async function supprimerEcole(t, id) {
    id = String(id || '').trim().toUpperCase();
    await t.verrou();
    if (!(await lireEcoles(t)).some((x) => x.id === id)) throw erreur('École introuvable.');
    if ((await lireGroupes(t)).some((g) => g.groupe.indexOf(id + '-') === 0)) throw erreur('Cette école a encore des groupes : supprime-les d\'abord.');
    await t.q('delete from ecoles where id = $1', [id]);
    return { ok: true };
  }

  /* ================= Groupes : un groupe peut avoir un enseignant par matière ================= */
  const groupeValide = (g) => { g = String(g || '').trim().toUpperCase(); if (!RX_GROUPE.test(g)) throw erreur('Groupe invalide.'); return g; };
  async function matiereValide(t, m) {
    m = String(m || '').trim().toLowerCase();
    if (!RX_MATIERE.test(m) || !(await toutesMatieres(t)).includes(m)) throw erreur('Matière invalide.');
    return m;
  }
  const rangee = async (t, groupe, matiere) => (await lireGroupes(t)).find((x) => x.groupe === groupe && x.matiere === matiere);
  const appsActivees = (apps, rang) => apps.filter((a) => a.actif && a.matiere === rang.matiere && (rang.apps === '*' || rang.apps.includes(a.id)));
  /** '*' (null en base) ou une liste. */
  function formatApps(applications) {
    if (applications === '*' || applications === undefined || applications === null || applications === '') return null;
    const l = (Array.isArray(applications) ? applications : listeCles(applications)).map((x) => String(x).trim().toLowerCase());
    return l.length ? l : null;
  }

  async function groupesPour(t, s) {
    const toutes = await lireGroupes(t);
    const noms = { admin: 'Administrateur' };
    const ens = await lireEnseignants(t);
    ens.forEach((e) => { noms[e.identifiant] = e.nom; });
    const nb = {};
    (await t.q('select code from eleves where retire_le is null')).forEach((r) => { const m = RX_CODE.exec(String(r.code).trim().toUpperCase()); if (m) nb[m[1]] = (nb[m[1]] || 0) + 1; });
    const mn = await matieresNoms(t);
    const visibles = toutes.filter((g) => s.role === 'admin' || g.enseignant === s.id).map((g) => ({
      groupe: g.groupe, matiere: g.matiere, matiereNom: mn[g.matiere] || g.matiere, enseignant: g.enseignant, nomEnseignant: noms[g.enseignant] || g.enseignant,
      applications: g.apps, eleves: nb[g.groupe] || 0 }));
    for (const g of visibles) Object.assign(g, await codeClasse(t, g.groupe));
    const apps = (await lireApps(t)).filter((a) => s.role === 'admin' || s.matieres.includes(a.matiere)).map(appComplete);
    const rep = { ok: true, groupes: visibles, apps,
      matieres: s.matieres.map((m) => ({ cle: m, nom: mn[m] || m })),
      ecoles: (await lireEcoles(t)).filter((e) => s.role === 'admin' || e.actif).map((e) => ({ id: e.id, nom: e.nom, actif: e.actif, groupes: toutes.filter((g) => g.groupe.indexOf(e.id + '-') === 0).length })) };
    if (s.role === 'admin') rep.enseignants = ens.map((e) => ({ identifiant: e.identifiant, nom: e.nom, actif: e.actif, matieres: e.matieres }));
    return rep;
  }
  async function creerGroupe(t, s, req) {
    const ecole = String(req.ecole || '').trim().toUpperCase();
    const numero = String(req.numero || '').trim();
    const e = (await lireEcoles(t)).find((x) => x.id === ecole);
    if (!e || !e.actif) throw erreur('Choisis une école.');
    if (!/^\d{1,4}$/.test(numero)) throw erreur('Numéro de groupe invalide (1 à 4 chiffres).');
    const matiere = await matiereValide(t, req.matiere);
    if (s.role !== 'admin' && !s.matieres.includes(matiere)) throw erreur('Tu n\'as pas accès à cette matière.');
    const g = ecole + '-' + numero;
    let proprio = s.id;
    if (s.role === 'admin' && req.proprietaire) {
      proprio = String(req.proprietaire).toLowerCase();
      if (proprio !== ADMIN) {
        const p = await trouverEnseignant(t, proprio);
        if (!p) throw erreur('Enseignant introuvable.');
        if (!p.matieres.includes(matiere)) throw erreur('Cet enseignant n\'a pas accès à cette matière.');
      }
    }
    const apps = formatApps(req.applications);
    await t.verrou();
    const existant = await rangee(t, g, matiere);
    if (existant) {
      if (s.role === 'admin') throw erreur('Le groupe ' + g + ' existe déjà dans cette matière (enseignant : ' + existant.enseignant + ').');
      throw erreur(existant.enseignant === s.id ? 'Tu as déjà créé le groupe ' + numero + ' (' + e.nom + ') pour cette matière.' : 'Le groupe ' + numero + ' de ' + e.nom + ' a déjà un enseignant pour cette matière. Contacte l\'administrateur.');
    }
    await t.q('insert into groupes (groupe, matiere, enseignant, applications, cree_le) values ($1, $2, $3, $4, now())', [g, matiere, proprio, apps]);
    await codeClasse(t, g);
    return { ok: true };
  }
  async function appsDuGroupe(t, s, groupe, matiere, applications) {
    const g = groupeValide(groupe), m = await matiereValide(t, matiere);
    await t.verrou();
    const r = await rangee(t, g, m);
    if (!r || (s.role !== 'admin' && r.enseignant !== s.id)) throw erreur('Ce groupe ne t\'appartient pas.');
    const valeur = formatApps(applications);
    if (valeur) {
      const ids = (await lireApps(t)).filter((a) => a.matiere === m).map((a) => a.id);
      valeur.forEach((x) => { if (!ids.includes(x)) throw erreur('Application inconnue pour cette matière : ' + x + '.'); });
    }
    await t.q('update groupes set applications = $3 where groupe = $1 and matiere = $2', [g, m, valeur]);
    return { ok: true };
  }
  async function reattribuerGroupe(t, groupe, matiere, proprietaire) {
    const g = groupeValide(groupe), m = await matiereValide(t, matiere);
    const proprio = String(proprietaire || '').toLowerCase();
    if (proprio !== ADMIN) {
      const p = await trouverEnseignant(t, proprio);
      if (!p) throw erreur('Enseignant introuvable.');
      if (!p.matieres.includes(m)) throw erreur('Cet enseignant n\'a pas accès à cette matière.');
    }
    await t.verrou();
    if (!(await rangee(t, g, m))) throw erreur('Groupe introuvable.');
    await t.q('update groupes set enseignant = $3 where groupe = $1 and matiere = $2', [g, m, proprio]);
    return { ok: true };
  }
  async function supprimerGroupe(t, s, groupe, matiere) {
    const g = groupeValide(groupe), m = await matiereValide(t, matiere);
    await t.verrou();
    const r = await rangee(t, g, m);
    if (!r) throw erreur('Groupe introuvable.');
    if (s.role !== 'admin' && r.enseignant !== s.id) throw erreur('Ce groupe ne t\'appartient pas.');
    await t.q('delete from groupes where groupe = $1 and matiere = $2', [g, m]);
    let comptes = 0;
    if (!(await t.un('select 1 from groupes where groupe = $1', [g]))) { // plus aucune matière : on retire aussi les comptes élèves et le code de classe
      comptes = (await t.q(`delete from eleves where left(code, length($1) + 1) = $1 || '-' returning 1`, [g])).length;
      await t.q('delete from codes_classe where groupe = $1', [g]);
    }
    await t.q(`delete from numeros where enseignant = $2 and left(code, length($1) + 1) = $1 || '-'`, [g, r.enseignant]);
    return { ok: true, comptes };
  }

  /* ================= Code de classe : un par groupe, commun à toutes les matières ================= */
  /** Le code du groupe (créé au besoin) et l'état des inscriptions. */
  async function codeClasse(t, groupe) {
    let r = await t.un('select code, inscriptions, libre from codes_classe where groupe = $1', [groupe]);
    if (!r) {
      await t.q('insert into codes_classe (groupe, code) values ($1, $2) on conflict (groupe) do nothing', [groupe, nouveauCodeClasse()]);
      r = await t.un('select code, inscriptions, libre from codes_classe where groupe = $1', [groupe]);
    }
    return { codeClasse: r.code, inscriptions: r.inscriptions, libre: r.libre };
  }
  /** L'admin, ou un enseignant du groupe (n'importe quelle matière : le code et les élèves sont communs). */
  async function permisSurGroupe(t, s, groupe) {
    const g = groupeValide(groupe);
    if (!(await t.un('select 1 from groupes where groupe = $1' + (s.role === 'admin' ? '' : ' and enseignant = $2') + ' limit 1', s.role === 'admin' ? [g] : [g, s.id])))
      throw erreur(s.role === 'admin' ? 'Groupe introuvable.' : 'Ce groupe n\'est pas un de tes groupes.');
    return g;
  }
  async function regenererCodeClasse(t, s, groupe) {
    const g = await permisSurGroupe(t, s, groupe);
    await t.verrou();
    await codeClasse(t, g);
    await t.q('update codes_classe set code = $2, modifie_le = now() where groupe = $1', [g, nouveauCodeClasse()]);
    await cache.remove('echecs_cc_' + g);
    return { ok: true, groupe: g, ...(await codeClasse(t, g)) };
  }
  async function reglerInscriptions(t, s, groupe, ouvertes, libre) {
    const g = await permisSurGroupe(t, s, groupe);
    await t.verrou();
    await codeClasse(t, g);
    if (ouvertes !== undefined) await t.q('update codes_classe set inscriptions = $2, modifie_le = now() where groupe = $1', [g, ouvertes !== false]);
    if (typeof libre === 'boolean') await t.q('update codes_classe set libre = $2, modifie_le = now() where groupe = $1', [g, libre]);
    return { ok: true, groupe: g, ...(await codeClasse(t, g)) };
  }

  /* ================= Élèves : un NIP, un code pour toutes les matières ================= */
  function codeEleveValide(code) {
    code = String(code || '').trim().toUpperCase();
    const m = RX_CODE.exec(code);
    if (!m) throw erreur('Code élève invalide.');
    return { code, groupe: m[1] };
  }
  async function trouverEleve(t, code) {
    const r = await t.un('select * from eleves where upper(code) = $1', [code]);
    return r ? { code: r.code, hash: r.nip_hash, sel: r.nip_sel, jetons: Array.isArray(r.jetons) ? r.jetons : [], retire: !!r.retire_le } : null;
  }
  async function groupeOuvert(t, groupe) {
    return !!(await t.un('select 1 from ecoles e join groupes g on g.groupe = $1 where e.id = $2 and e.active limit 1', [groupe, groupe.split('-')[0]]));
  }
  async function verifierEleve(t, code) {
    const c = codeEleveValide(code);
    const el = await trouverEleve(t, c.code);
    const rep = { ok: true, groupeExiste: await groupeOuvert(t, c.groupe), nipDefini: !!(el && el.hash) };
    if (el && el.retire) rep.retire = true;
    if (rep.groupeExiste && !rep.nipDefini) { // le site cache le champ « code de classe » d'un groupe à inscription libre
      const cc = await t.un('select libre from codes_classe where groupe = $1', [c.groupe]);
      if (cc && cc.libre) rep.codeLibre = true;
    }
    return rep;
  }
  async function nouveauJetonEleve(t, el) {
    const jeton = nouveauJeton();
    const maintenant = Date.now();
    const jetons = el.jetons.filter((j) => j.e > maintenant);
    jetons.push({ h: hacher(jeton), e: maintenant + DUREE_JETON_ELEVE });
    await t.q('update eleves set jetons = $2, derniere_connexion = now() where code = $1', [el.code, JSON.stringify(jetons.slice(-3))]); // 3 appareils au maximum
    return jeton;
  }
  async function reponseConnexion(t, code) {
    return { ok: true, token: await nouveauJetonEleve(t, await trouverEleve(t, code)), apps: appsPubliques(await appsEleve(t, code)) };
  }
  async function inscrireEleve(t, code, nip, codeDonne) {
    const c = codeEleveValide(code);
    if (!/^\d{4}$/.test(String(nip || ''))) throw erreur('Ton NIP doit contenir exactement 4 chiffres.');
    if (!(await groupeOuvert(t, c.groupe))) throw erreur('Ce groupe n\'existe pas. Vérifie avec ton enseignant·e.');
    await t.verrou();
    const el = await trouverEleve(t, c.code);
    if (el && el.retire) throw erreur(MSG_RETIRE);
    if (el && el.hash) throw erreur('Ce code a déjà un NIP. Si ce n\'est pas toi, ajoute un chiffre à tes initiales (ex. AB2).');
    // Code de classe : exigé pour un nouveau compte ET pour rechoisir un NIP réinitialisé
    const cc = await codeClasse(t, c.groupe);
    if (!el && !cc.inscriptions) throw erreur('Les inscriptions sont fermées dans ce groupe. Vois avec ton enseignant·e.');
    const cleCode = 'echecs_cc_' + c.groupe;
    if (Number((await cache.get(cleCode)) || 0) >= MAX_ECHECS_CODE) throw erreur('Trop de codes de classe incorrects pour ce groupe. Réessaie dans 15 minutes.');
    if (!cc.libre && !String(codeDonne || '').trim()) throw erreur('Entre le code de classe donné par ton enseignant·e.');
    if (!cc.libre && normaliserCodeClasse(codeDonne) !== normaliserCodeClasse(cc.codeClasse)) {
      await cache.reserver(cleCode, MAX_ECHECS_CODE, 900);
      throw erreur('Code de classe incorrect. Vérifie-le avec ton enseignant·e.');
    }
    const sel = nouveauSel();
    if (el) await t.q(`update eleves set nip_hash = $2, nip_sel = $3, jetons = '[]' where code = $1`, [el.code, hacher(sel + nip), sel]);
    else await t.q(`insert into eleves (code, nip_hash, nip_sel, jetons, cree_le) values ($1, $2, $3, '[]', now())`, [c.code, hacher(sel + nip), sel]);
    return reponseConnexion(t, c.code);
  }
  async function connecterEleve(t, code, nip) {
    const c = codeEleveValide(code);
    const cle = 'echecs_el_' + c.code;
    const el = await trouverEleve(t, c.code);
    if (!el || !el.hash) throw erreur('Aucun NIP pour ce code : c\'est ta première connexion ?');
    await reserverEssai(cle, 'Trop d\'essais. Réessaie dans 5 minutes ou demande à ton enseignant·e de réinitialiser ton NIP.');
    if (hacher(el.sel + String(nip || '')) !== el.hash) throw erreur('NIP incorrect.');
    await cache.remove(cle);
    if (el.retire) throw erreur(MSG_RETIRE);
    if (!(await groupeOuvert(t, c.groupe))) throw erreur('Ce groupe n\'existe plus. Vérifie avec ton enseignant·e.');
    await t.verrou();
    return reponseConnexion(t, c.code);
  }
  async function jetonEleve(t, code, jeton) {
    const c = codeEleveValide(code);
    const el = await trouverEleve(t, c.code);
    const h = hacher(String(jeton || ''));
    const maintenant = Date.now();
    if (!el || !el.hash || !el.jetons.some((j) => j.h === h && j.e > maintenant)) throw erreur('Session expirée : reconnecte-toi.');
    if (el.retire) throw erreur(MSG_RETIRE);
    return el;
  }
  /** Applications d'un élève : celles de chaque matière où son groupe est inscrit. */
  async function appsEleve(t, code) {
    const groupe = codeEleveValide(code).groupe;
    const apps = await lireApps(t);
    const sortie = [];
    (await lireGroupes(t)).filter((g) => g.groupe === groupe).forEach((rang) => {
      appsActivees(apps, rang).forEach((a) => { if (!sortie.some((x) => x.app.id === a.id)) sortie.push({ app: a, ens: rang.enseignant }); });
    });
    return sortie.sort((x, y) => x.app.ordre - y.app.ordre);
  }
  async function lancerEleve(t, code, jeton, appId) {
    await jetonEleve(t, code, jeton);
    const c = codeEleveValide(code);
    const x = (await appsEleve(t, c.code)).find((y) => y.app.id === String(appId || '').toLowerCase());
    if (!x) throw erreur('Cette application n\'est pas offerte à ton groupe.');
    if (!urlConfiguree(x.app.url)) throw erreur('Cette application n\'est pas encore prête. Avise ton enseignant·e.');
    const maintenant = Date.now();
    return { ok: true, url: x.app.url, token: signer({ aud: x.app.id, r: 'e', code: c.code, groupe: c.groupe, ens: x.ens, iat: maintenant, exp: maintenant + DUREE_JETON_APP_ELEVE }) };
  }
  async function permisSurEleve(t, s, code) {
    const c = codeEleveValide(code);
    if (s.role === 'admin') return c;
    if (!(await t.un('select 1 from groupes where groupe = $1 and enseignant = $2', [c.groupe, s.id]))) throw erreur('Cet élève n\'est pas dans un de tes groupes.');
    return c;
  }
  async function infoEleve(t, s, code) {
    const c = await permisSurEleve(t, s, code);
    const el = await trouverEleve(t, c.code);
    return { ok: true, existe: !!el, nipDefini: !!(el && el.hash) };
  }
  async function reinitialiserNipEleve(t, s, code) {
    const c = await permisSurEleve(t, s, code);
    await t.verrou();
    const el = await trouverEleve(t, c.code);
    if (!el) throw erreur('Cet élève n\'a pas encore de compte.');
    await t.q(`update eleves set nip_hash = '', nip_sel = '', jetons = '[]' where code = $1`, [el.code]);
    await cache.remove('echecs_el_' + c.code);
    return { ok: true };
  }

  /** Retirer un élève du groupe (départ, inscription par erreur) : rien n'est détruit, l'élève peut être restauré. */
  async function retirerEleve(t, s, code) {
    const c = await permisSurEleve(t, s, code);
    await t.verrou();
    const el = await trouverEleve(t, c.code);
    if (!el) throw erreur('Élève introuvable.');
    await t.q(`update eleves set retire_le = now(), retire_par = $2, jetons = '[]' where code = $1`, [el.code, s.id]);
    await t.q('delete from numeros where code = $1', [el.code]);   // son numéro se libère dans toutes les listes
    return { ok: true };
  }
  async function restaurerEleve(t, s, code) {
    const c = await permisSurEleve(t, s, code);
    await t.verrou();
    if (!(await t.q(`update eleves set retire_le = null, retire_par = '' where code = $1 returning 1`, [c.code])).length) throw erreur('Élève introuvable.');
    return { ok: true };
  }

  /**
   * Qui est en ligne (administrateur) : chaque application donne les élèves actifs dans les 10 dernières minutes
   * (connexion ou temps actif envoyé aux 5 min), le hub ajoute ses propres connexions. Codes et heures seulement, rien n'est conservé.
   */
  async function enLigne(t, s) {
    if (s.role !== 'admin') throw erreur('Action réservée à l\'administrateur.');
    const MINUTES = 10;
    const apps = (await lireApps(t)).filter((x) => urlConfiguree(x.url));
    const parApp = await Promise.all(apps.map(async (a) => {
      const base = a.url.replace(/[^/]*$/, '');
      if (!/^https:\/\/[a-z0-9-]+\.ecolenum\.ca\/$/.test(base)) return { id: a.id, nom: a.nom, eleves: [], erreur: 'pas sur ecolenum.ca' };
      const maintenant = Date.now();
      const token = signer({ aud: a.id, r: 'a', id: ADMIN, nom: 'Administrateur', groupes: [], iat: maintenant, exp: maintenant + 60000 });
      try {
        const rep = await fetchImpl(base + 'api', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'onlineNow', token, minutes: MINUTES }), signal: AbortSignal.timeout(8000) });
        const r = await rep.json();
        if (!r.ok) throw new Error(r.error || 'refus');
        const eleves = (Array.isArray(r.eleves) ? r.eleves : []).slice(0, 2000).map((x) => ({ code: txt(x.code, 40).toUpperCase(), vu: txt(x.vu, 40) }));
        return { id: a.id, nom: a.nom, eleves };
      } catch (x) { return { id: a.id, nom: a.nom, eleves: [], erreur: txt(x.message, 80) }; }
    }));
    const hub = (await t.q(`select code, derniere_connexion as vu from eleves where derniere_connexion > now() - make_interval(mins => $1) order by vu desc`, [MINUTES]))
      .map((r) => ({ code: r.code, vu: iso(r.vu) }));
    const total = new Set([...hub, ...parApp.flatMap((a) => a.eleves)].map((x) => x.code)).size;
    return { ok: true, minutes: MINUTES, total, hub, apps: parApp, le: new Date().toISOString() };
  }

  /**
   * Statistiques d'utilisation par jour (administrateur) : chaque application donne ses totaux par jour (élèves actifs,
   * temps actif) et, pour les 35 derniers jours, les codes actifs; le hub en tire le nombre d'élèves DIFFÉRENTS
   * (toutes applis), les groupes actifs et les inscriptions. Seuls des totaux partent vers la page.
   */
  async function statsUsage(t, s, jours) {
    if (s.role !== 'admin') throw erreur('Action réservée à l\'administrateur.');
    const n = Math.min(Math.max(Math.round(Number(jours)) || 30, 1), 366);
    const apps = (await lireApps(t)).filter((x) => urlConfiguree(x.url));
    const parApp = await Promise.all(apps.map(async (a) => {
      const base = a.url.replace(/[^/]*$/, '');
      if (!/^https:\/\/[a-z0-9-]+\.ecolenum\.ca\/$/.test(base)) return { id: a.id, nom: a.nom, jours: [], erreur: 'pas sur ecolenum.ca' };
      const maintenant = Date.now();
      const token = signer({ aud: a.id, r: 'a', id: ADMIN, nom: 'Administrateur', groupes: [], iat: maintenant, exp: maintenant + 60000 });
      try {
        const rep = await fetchImpl(base + 'api', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'usageStats', token, jours: n }), signal: AbortSignal.timeout(15000) });
        const r = await rep.json();
        if (!r.ok) throw new Error(r.error || 'refus');
        return { id: a.id, nom: a.nom, jours: Array.isArray(r.jours) ? r.jours.slice(0, 400) : [] };
      } catch (x) { return { id: a.id, nom: a.nom, jours: [], erreur: txt(x.message, 80) }; }
    }));
    const auj = `(now() at time zone 'America/Toronto')::date`;
    const hubJours = await t.q(`select s.jour::text as jour, s.eleves, coalesce(a.codes, '{}') as codes from stats_jour s
      left join (select jour, array_agg(code) as codes from activite_jour group by jour) a on a.jour = s.jour
      where s.jour > ${auj} - $1::int`, [n]);
    const inscrits = await t.q(`select (cree_le at time zone 'America/Toronto')::date::text as jour, count(*)::int as n from eleves
      where cree_le is not null and (cree_le at time zone 'America/Toronto')::date > ${auj} - $1::int group by 1`, [n]);
    const J = {};
    const jour = (j) => (J[j] = J[j] || { jour: j, apps: {}, codes: new Set(), avecCodes: true, secondes: 0, hub: 0, inscriptions: 0 });
    const RX = /^[A-Z0-9]{2,6}-[A-Z0-9]{1,8}-[A-Z0-9]{1,6}$/;
    for (const a of parApp) for (const x of a.jours) {
      const d = jour(txt(x.jour, 10));
      d.apps[a.id] = Number(x.eleves) || 0;
      d.secondes += Number(x.secondes) || 0;
      if (Array.isArray(x.codes)) x.codes.forEach((c) => { c = String(c).toUpperCase(); if (RX.test(c)) d.codes.add(c); }); else if (x.eleves) d.avecCodes = false;
    }
    for (const r of hubJours) { const d = jour(r.jour); d.hub = Number(r.eleves) || 0; r.codes.forEach((c) => d.codes.add(c)); }
    for (const r of inscrits) jour(r.jour).inscriptions = r.n;
    const groupe = (c) => c.split('-').slice(0, 2).join('-');
    const lignes = Object.values(J).sort((a, b) => (a.jour < b.jour ? 1 : -1)).map((d) => ({
      jour: d.jour, eleves: d.avecCodes ? d.codes.size : null, groupes: d.avecCodes ? new Set([...d.codes].map(groupe)).size : null,
      minutes: Math.round(d.secondes / 60), apps: d.apps, hub: d.hub, inscriptions: d.inscriptions }));
    const distincts = (k) => { const lim = new Date(Date.now() - k * 86400000).toISOString().slice(0, 10); const e = new Set();
      Object.values(J).filter((d) => d.jour > lim).forEach((d) => d.codes.forEach((c) => e.add(c))); return e.size; };
    return { ok: true, jours: n, lignes, apps: parApp.map((a) => ({ id: a.id, nom: a.nom, erreur: a.erreur || '' })),
      resume: { eleves7: distincts(7), eleves30: distincts(30), minutes: lignes.reduce((m, l) => m + l.minutes, 0), joursActifs: lignes.filter((l) => l.eleves || l.minutes).length } };
  }

  /**
   * Suppression définitive (administrateur) d'un élève déjà retiré : chaque application efface ses données
   * (tentatives, remises, progression…), puis le hub efface le compte. Si une application ne répond pas,
   * le compte reste retiré dans le hub et l'administrateur peut réessayer.
   */
  async function supprimerDefinitivement(t, s, code) {
    if (s.role !== 'admin') throw erreur('Action réservée à l\'administrateur.');
    const c = codeEleveValide(code);
    const el = await trouverEleve(t, c.code);
    if (!el) throw erreur('Élève introuvable.');
    if (!el.retire) throw erreur('Retire d\'abord l\'élève du groupe.');
    const apps = (await lireApps(t)).filter((a) => urlConfiguree(a.url));
    const echecs = [];
    let supprimees = 0;
    for (const a of apps) {
      if (!/^https:\/\/[a-z0-9-]+\.ecolenum\.ca\//.test(a.url)) { echecs.push(a.nom + ' (pas sur ecolenum.ca)'); continue; }
      const maintenant = Date.now();
      const token = signer({ aud: a.id, r: 'a', id: ADMIN, nom: 'Administrateur', groupes: [], iat: maintenant, exp: maintenant + 120000 });
      try {
        const rep = await fetchImpl(a.url + 'api', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'purgeStudents', token, codes: [c.code] }), signal: AbortSignal.timeout(15000) });
        const r = await rep.json();
        if (!r.ok) throw new Error(r.error || 'refus');
        supprimees += Number(r.supprimees) || 0;
      } catch (x) { echecs.push(a.nom + ' (' + txt(x.message, 80) + ')'); }
    }
    if (echecs.length) throw erreur('Suppression incomplète : ' + echecs.join(', ') + '. L\'élève reste retiré; réessaie plus tard.');
    await t.verrou();
    await t.q('delete from numeros where code = $1', [c.code]);
    await t.q('delete from activite_jour where code = $1', [c.code]);
    await t.q('delete from eleves where code = $1', [c.code]);
    await cache.remove('echecs_el_' + c.code);
    return { ok: true, supprimees };
  }

  /* ================= Élèves d'un groupe et numéros séquentiels (propres à chaque enseignant) ================= */
  /** Qui « possède » la numérotation d'un groupe : l'enseignant lui-même; pour l'admin, le titulaire du groupe (1re matière). */
  async function titulaireNumeros(t, s, groupe, matiere) {
    if (s.role !== 'admin') {
      if (!(await t.un('select 1 from groupes where groupe = $1 and enseignant = $2', [groupe, s.id]))) throw erreur('Ce groupe n\'est pas un de tes groupes.');
      return s.id;
    }
    const r = matiere ? await t.un('select enseignant from groupes where groupe = $1 and matiere = $2', [groupe, matiere]) : null;
    const r2 = r || await t.un('select enseignant from groupes where groupe = $1 order by rang limit 1', [groupe]);
    if (!r2) throw erreur('Groupe introuvable.');
    return r2.enseignant;
  }
  const dansGroupe = `left(e.code, length($1) + 1) = $1 || '-'`;
  async function elevesDuGroupe(t, s, groupe) {
    const g = groupeValide(groupe);
    const titulaire = await titulaireNumeros(t, s, g);
    const lignes = await t.q(`select e.code, e.nip_hash <> '' as nip, e.derniere_connexion, e.cree_le, e.retire_le, e.retire_par, n.numero
      from eleves e left join numeros n on n.code = e.code and n.enseignant = $2 where ${dansGroupe}
      order by n.numero nulls last, e.code`, [g, titulaire]);
    const versEleve = (r) => ({ code: r.code, initiales: r.code.slice(g.length + 1), numero: r.numero,
      nipDefini: r.nip, derniereConnexion: iso(r.derniere_connexion), creeLe: iso(r.cree_le) });
    return { ok: true, groupe: g, titulaire, ...(await codeClasse(t, g)), eleves: lignes.filter((r) => !r.retire_le).map(versEleve),
      retires: lignes.filter((r) => r.retire_le).map((r) => ({ ...versEleve(r), numero: null, retireLe: iso(r.retire_le), retirePar: r.retire_par })) };
  }
  /** Enregistre toute la numérotation d'un groupe d'un coup ({ code: numéro | null }) : permet d'échanger deux numéros. */
  async function sauverNumeros(t, s, groupe, numeros) {
    const g = groupeValide(groupe);
    const titulaire = await titulaireNumeros(t, s, g);
    if (!numeros || typeof numeros !== 'object' || Array.isArray(numeros)) throw erreur('Numéros invalides.');
    await t.verrou();
    const codes = new Set((await t.q(`select e.code from eleves e where ${dansGroupe} and e.retire_le is null`, [g])).map((r) => r.code));
    const vus = new Map();
    const valeurs = [];
    for (const [code, v] of Object.entries(numeros)) {
      const c = String(code).trim().toUpperCase();
      if (!codes.has(c)) throw erreur(`L'élève ${txt(c, 20)} n'est pas dans ce groupe.`);
      if (v === null || v === '' || v === undefined) { valeurs.push([c, null]); continue; }
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1 || n > 999) throw erreur(`Numéro invalide pour ${c} (1 à 999).`);
      if (vus.has(n)) throw erreur(`Le numéro ${n} est donné à deux élèves (${vus.get(n)} et ${c}).`);
      vus.set(n, c); valeurs.push([c, n]);
    }
    // les élèves non mentionnés gardent leur numéro : vérifier qu'il n'entre pas en conflit
    const autres = await t.q(`select code, numero from numeros where enseignant = $2 and left(code, length($1) + 1) = $1 || '-'`, [g, titulaire]);
    for (const r of autres) if (!(r.code in numeros) && vus.has(r.numero)) throw erreur(`Le numéro ${r.numero} est déjà celui de ${r.code}.`);
    for (const [c, n] of valeurs) {
      if (n === null) await t.q('delete from numeros where enseignant = $1 and code = $2', [titulaire, c]);
      else await t.q(`insert into numeros (enseignant, code, numero) values ($1, $2, $3)
        on conflict (enseignant, code) do update set numero = excluded.numero, modifie_le = now()`, [titulaire, c, n]);
    }
    return elevesDuGroupe(t, s, g);
  }
  /** { code: numéro } pour les groupes remis à une application (selon le titulaire de chaque groupe dans la matière). */
  async function numerosPour(t, lignesGroupes) {
    const o = {};
    for (const g of lignesGroupes) {
      (await t.q(`select code, numero from numeros where enseignant = $2 and left(code, length($1) + 1) = $1 || '-'`, [g.groupe, g.enseignant]))
        .forEach((r) => { if (!(r.code in o)) o[r.code] = r.numero; });
    }
    return o;
  }

  /* ================= Enseignants : accès aux espaces enseignants des applications ================= */
  const appsEnseignant = async (t, s) => (await lireApps(t)).filter((a) => a.actif && (s.role === 'admin' || s.matieres.includes(a.matiere)));
  async function lancerEnseignant(t, s, appId) {
    const a = (await appsEnseignant(t, s)).find((x) => x.id === String(appId || '').toLowerCase());
    if (!a) throw erreur('Tu n\'as pas accès à cette application.');
    if (!urlConfiguree(a.url)) throw erreur('L\'adresse de cette application n\'est pas encore configurée (onglet Applications).');
    const lignes = (await lireGroupes(t)).filter((g) => g.matiere === a.matiere && (g.apps === '*' || g.apps.includes(a.id)) && (s.role === 'admin' || g.enseignant === s.id));
    const groupes = sansDoublons(lignes.map((g) => g.groupe));
    const nums = await numerosPour(t, lignes);   // numéros séquentiels : l'application s'en sert pour afficher et trier les élèves
    // élèves retirés : l'application les cache de ses listes et de ses statistiques (leurs résultats restent en base)
    const ret = groupes.length ? (await t.q(`select code from eleves where retire_le is not null and split_part(code, '-', 1) || '-' || split_part(code, '-', 2) = any($1) order by code`, [groupes])).map((r) => r.code) : [];
    const maintenant = Date.now();
    return { ok: true, url: a.urlEns || (a.url + 'enseignant.html'),
      token: signer({ aud: a.id, r: s.role === 'admin' ? 'a' : 't', id: s.id, nom: s.nom, groupes, ...(Object.keys(nums).length ? { nums } : {}), ...(ret.length ? { ret } : {}), iat: maintenant, exp: maintenant + DUREE_JETON_APP_ENS }) };
  }

  /* ================= Aiguillage (traiter_ du script) ================= */
  async function traiter(req, t) {
    switch (req.action) {
      case 'ping':            return { ok: true, message: 'Le serveur fonctionne.', app: 'hub', version: VERSION_HUB, secret: !!secret };
      case 'getSchools':      return { ok: true, ecoles: (await lireEcoles(t)).filter((e) => e.actif).map((e) => ({ id: e.id, nom: e.nom })), matieres: await listeMatieres(t) };
      case 'studentCheck':    return verifierEleve(t, req.code);
      case 'studentRegister': return inscrireEleve(t, req.code, req.pin, req.codeClasse);
      case 'studentLogin':    return connecterEleve(t, req.code, req.pin);
      case 'studentApps':     await jetonEleve(t, req.code, req.token); return { ok: true, apps: appsPubliques(await appsEleve(t, codeEleveValide(req.code).code)) };
      case 'studentLaunch':   return lancerEleve(t, req.code, req.token, req.app);
      case 'login':           return connexion(t, req.identifiant, req.pin);
      case 'teacherSignup':   return demanderCompte(t, req);
    }
    const s = await sessionDe(t, req.token);
    switch (req.action) {
      case 'logout':          await cache.remove('s_' + req.token); return { ok: true };
      case 'whoami':          return { ok: true, session: s };
      case 'myApps':          return { ok: true, apps: appsPubliques((await appsEnseignant(t, s)).map((a) => ({ app: a }))) };
      case 'launchTeacher':   return lancerEnseignant(t, s, req.app);
      case 'listGroups':      return groupesPour(t, s);
      case 'createGroup':     return creerGroupe(t, s, req);
      case 'setGroupApps':    return appsDuGroupe(t, s, req.groupe, req.matiere, req.applications);
      case 'deleteGroup':     return supprimerGroupe(t, s, req.groupe, req.matiere);
      case 'changePin':       return changerMonNip(t, s, req.nouveau);
      case 'studentInfo':     return infoEleve(t, s, req.code);
      case 'resetStudentPin': return reinitialiserNipEleve(t, s, req.code);
      case 'listStudents':    return elevesDuGroupe(t, s, req.groupe);
      case 'saveNumbers':     return sauverNumeros(t, s, req.groupe, req.numeros);
      case 'newClassCode':    return regenererCodeClasse(t, s, req.groupe);
      case 'setRegistration': return reglerInscriptions(t, s, req.groupe, req.ouvertes, req.libre);
      case 'removeStudent':   return retirerEleve(t, s, req.code);
      case 'restoreStudent':  return restaurerEleve(t, s, req.code);
    }
    if (s.role !== 'admin') throw erreur('Action réservée à l\'administrateur.');
    switch (req.action) {
      case 'purgeStudent':    return supprimerDefinitivement(t, s, req.code);
      case 'onlineNow':       return enLigne(t, s);
      case 'usageStats':      return statsUsage(t, s, req.jours);
      case 'reassignGroup':   return reattribuerGroupe(t, req.groupe, req.matiere, req.proprietaire);
      case 'listTeachers':    return { ok: true, enseignants: await listeEnseignants(t) };
      case 'saveTeacher':     return sauverEnseignant(t, req);
      case 'deleteTeacher':   return supprimerEnseignant(t, req.identifiant);
      case 'saveSchool':      return sauverEcole(t, req);
      case 'deleteSchool':    return supprimerEcole(t, req.id);
      case 'listApps':        return { ok: true, apps: (await lireApps(t)).map(appComplete) };
      case 'saveApp':         return sauverApp(t, req);
      case 'deleteApp':       return supprimerApp(t, req.id);
    }
    return { ok: false, error: 'Action inconnue.' };
  }

  return { traiter, enregistrerNipAdmin, RX_NIP_ADMIN };
}
