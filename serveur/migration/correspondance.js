/**
 * correspondance.js — Comment la feuille Google du hub du secondaire devient la base PostgreSQL « hub ».
 * Utilisé par lib/feuilles.js (outil générique). Une entrée par onglet; les colonnes sont dans l'ordre A, B, C…
 * (L'onglet « Rapport-import » et les onglets « Export-hub-… » de l'importation de 2026 ne sont pas repris.)
 *
 * Les « propriétés du script » ne sont pas dans le fichier Excel. Avant l'import, copie-les depuis
 * Apps Script › ⚙️ Paramètres du projet › Propriétés du script, dans des variables d'environnement :
 *   MIGRATION_NIP_SEL, MIGRATION_NIP_HASH, MIGRATION_NIP_ADMIN_LONG → le NIP administrateur reste le même (sinon : npm run nip-admin)
 *   MIGRATION_COURRIEL_ADMIN                                        → adresse des demandes de comptes (facultatif)
 * HUB_SECRET, lui, va dans le fichier .env du serveur du hub (le même que dans chaque application).
 */
import { T } from '../lib/feuilles.js';

/**
 * Adresses des applications : GitHub Pages → sous-domaine du VPS.
 * ⚠️ Ne décommente une ligne QUE si l'application a déjà été migrée sur le VPS, sinon ses élèves
 * seraient envoyés vers un site vide. (On peut aussi changer l'adresse plus tard dans l'onglet Applications du hub.)
 */
export const NOUVELLES_ADRESSES = {
  // 'https://dagnelrecit.github.io/algebre-sec-2/': 'https://algebre.ecolenum.ca/',
  // 'https://dagnelrecit.github.io/calcul1/': 'https://calcul1.ecolenum.ca/',
  // 'https://dagnelrecit.github.io/proportio/': 'https://proportio.ecolenum.ca/',
  // 'https://dagnelrecit.github.io/plume-francais/': 'https://plume.ecolenum.ca/',
  // 'https://dagnelrecit.github.io/irregularverbs/': 'https://verbes.ecolenum.ca/',
};
const remplacer = (u, de, vers) => { for (const [a, n] of Object.entries(NOUVELLES_ADRESSES)) { const x = de === 'a' ? a : n, y = de === 'a' ? n : a; if (u.startsWith(x)) return y + u.slice(x.length); } return u; };

export default {
  fuseau: 'America/Toronto',
  onglets: [
    {
      onglet: 'Applications', table: 'applications',
      colonnes: [
        { entete: 'ID (ne pas modifier)', champ: 'id', type: T.texteMin },
        { entete: 'Matière (clé)', champ: 'matiere', type: T.texteMin },
        { entete: 'Matière (nom)', champ: 'matiere_nom', type: T.texte },
        { entete: 'Nom de l\'application', champ: 'nom', type: T.texte },
        { entete: 'Description', champ: 'description', type: T.texte },
        { entete: 'Icône', champ: 'icone', type: T.texte },
        // À l'import, l'adresse GitHub Pages devient celle du VPS (si listée ci-dessus). À l'export de retour, on remet l'ancienne.
        { entete: 'Adresse de l\'application (élève)', champ: 'url', type: T.texte, transformer: (v) => remplacer(v.trim(), 'a'), versFeuille: (o) => remplacer(o.url, 'n') },
        { entete: 'Adresse de l\'espace enseignant (vide = enseignant.html)', champ: 'url_ens', type: T.texte, transformer: (v) => remplacer(v.trim(), 'a'), versFeuille: (o) => remplacer(o.url_ens, 'n') },
        { entete: 'Active', champ: 'active', type: T.pasFaux },
        { entete: 'Ordre', champ: 'ordre', type: T.nombre },
      ],
      garder: (o) => !!o.id,
    },
    {
      onglet: 'Écoles', table: 'ecoles',
      colonnes: [
        { entete: 'ID (ne pas modifier)', champ: 'id', type: T.texteMaj },
        { entete: 'Nom', champ: 'nom', type: T.texte, transformer: (v) => v.trim() },
        { entete: 'Active', champ: 'active', type: T.pasFaux },
        { entete: 'Créée le', champ: 'creee_le', type: T.date },
      ],
      garder: (o) => !!o.id,
    },
    {
      onglet: 'Groupes', table: 'groupes',
      colonnes: [
        { entete: 'Groupe (ÉCOLE-numéro)', champ: 'groupe', type: T.texteMaj },
        { entete: 'Matière (clé)', champ: 'matiere', type: T.texteMin },
        { entete: 'Enseignant (identifiant)', champ: 'enseignant', type: T.texteMin },
        { entete: 'Applications (* = toutes celles de la matière)', champ: 'applications', type: T.listeOuTout },
        { entete: 'Créé le', champ: 'cree_le', type: T.date },
      ],
      garder: (o) => !!o.groupe,
    },
    {
      onglet: 'Enseignants', table: 'enseignants',
      colonnes: [
        { entete: 'Identifiant', champ: 'identifiant', type: T.texteMin },
        { entete: 'Nom', champ: 'nom', type: T.texte },
        { entete: 'Empreinte du NIP (ne pas modifier)', champ: 'nip_hash', type: T.texte },
        { entete: 'Sel (ne pas modifier)', champ: 'nip_sel', type: T.texte },
        { entete: 'Actif', champ: 'actif', type: T.vrai },
        { entete: 'Créé le', champ: 'cree_le', type: T.date },
        { entete: 'Demande (en attente = à approuver)', champ: 'demande', type: T.texte },
        { entete: 'École indiquée', champ: 'ecole_indiquee', type: T.texte },
        { entete: 'Courriel (facultatif)', champ: 'courriel', type: T.texte },
        { entete: 'Matières (clés séparées par des virgules)', champ: 'matieres', type: T.liste },
      ],
      garder: (o) => !!o.identifiant,
    },
    {
      onglet: 'Élèves', table: 'eleves',
      colonnes: [
        { entete: 'Code', champ: 'code', type: T.texteMaj },
        { entete: 'Empreinte du NIP (ne pas modifier)', champ: 'nip_hash', type: T.texte },
        { entete: 'Sel (ne pas modifier)', champ: 'nip_sel', type: T.texte },
        { entete: 'Jetons (ne pas modifier)', champ: 'jetons', type: T.json, transformer: (v) => (Array.isArray(v) ? v : []) },
        { entete: 'Dernière connexion', champ: 'derniere_connexion', type: T.date },
        { entete: 'Créé le', champ: 'cree_le', type: T.date },
      ],
      garder: (o) => !!o.code,
    },
  ],

  /** Après l'import des onglets (dans la même transaction) : propriétés du script. */
  async apres(t) {
    const fait = [];
    const { MIGRATION_NIP_SEL: sel, MIGRATION_NIP_HASH: hash, MIGRATION_NIP_ADMIN_LONG: long, MIGRATION_COURRIEL_ADMIN: courriel } = process.env;
    const ecrire = (cle, valeur) => t.q('insert into parametres (cle, valeur) values ($1, $2) on conflict (cle) do update set valeur = excluded.valeur', [cle, valeur]);
    if (sel && hash) {
      await ecrire('NIP_SEL', sel); await ecrire('NIP_HASH', hash); await ecrire('NIP_ADMIN_LONG', long === 'oui' ? 'oui' : '');
      fait.push('NIP administrateur repris de la feuille' + (long === 'oui' ? '' : ' (MIGRATION_NIP_ADMIN_LONG ≠ oui : il faudra « npm run nip-admin »)'));
    } else fait.push('NIP administrateur NON repris (MIGRATION_NIP_SEL/HASH absents) : lance « npm run nip-admin » ensuite');
    if (courriel) { await ecrire('COURRIEL_ADMIN', courriel); fait.push('courriel admin : ' + courriel); }
    await t.q('delete from cache'); // anciennes sessions : tout le monde se reconnecte
    return fait;
  },

  /** Vérifications supplémentaires (en plus du nombre de lignes de chaque onglet). */
  controles: [
    { nom: 'Élèves avec un NIP', sql: `select count(*)::int from eleves where nip_hash <> ''`, feuille: (d) => d['Élèves'].filter((o) => o.nip_hash).length },
    { nom: 'Enseignants actifs', sql: 'select count(*)::int from enseignants where actif', feuille: (d) => d.Enseignants.filter((o) => o.actif).length },
    { nom: 'Groupes par matière et enseignant (empreinte)', sql: `select string_agg(k || ':' || n, ',' order by k collate "C") from (select matiere || '/' || enseignant k, count(*) n from groupes group by 1) x`,
      feuille: (d) => { const c = {}; d.Groupes.forEach((g) => { const k = g.matiere + '/' + g.enseignant; c[k] = (c[k] || 0) + 1; }); return Object.keys(c).sort().map((k) => k + ':' + c[k]).join(',') || null; } },
    { nom: 'Applications actives', sql: 'select count(*)::int from applications where active', feuille: (d) => d.Applications.filter((o) => o.active).length },
  ],
};
