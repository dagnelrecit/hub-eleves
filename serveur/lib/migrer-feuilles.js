/**
 * migrer-feuilles.js — Ligne de commande de l'outil de migration Google Sheets ⇄ PostgreSQL (voir feuilles.js).
 *   node lib/migrer-feuilles.js verifier|importer|exporter --fichier <fichier.xlsx> [--essai] [--remplacer]
 * (ou, plus court : npm run import-verifier|import-essai|import|export-retour -- <fichier.xlsx>)
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { lireClasseur, convertirOnglet, importer, exporter, DOSSIER_SERVEUR } from './feuilles.js';
import { FUSEAU } from './dates.js';

function afficherRapport(r) {
  console.log(`\n${r.essai ? '🧪 RÉPÉTITION (rien n\'est gardé)' : '📥 IMPORT'} — ${r.date}`);
  console.table(r.onglets.map((o) => ({ onglet: o.onglet, table: o.table, 'lignes lues': o.lues, ignorées: o.ignorees, insérées: o.inserees, doublons: o.doublons, 'en base': o.enBase, ok: o.ok === false ? '❌' : '✔' })));
  r.onglets.forEach((o) => (o.avertissements || []).slice(0, 20).forEach((a) => console.log(`  ⚠️ ${o.onglet} : ${a}`)));
  if (r.controles.length) console.table(r.controles.map((c) => ({ contrôle: c.nom, feuille: c.feuille, base: c.base, ok: c.ok ? '✔' : '❌' })));
  if (r.apres) console.log('Après import :', r.apres);
  console.log(r.ok ? (r.essai ? '✅ Totaux identiques. Répétition annulée : la base est inchangée.' : '✅ Import terminé, totaux identiques.')
    : '❌ Les totaux ne concordent pas : import ANNULÉ (la base est inchangée).');
}

const [commande, ...reste] = process.argv.slice(2);
const arg = (n) => { const i = reste.indexOf('--' + n); return i < 0 ? null : reste[i + 1] && !reste[i + 1].startsWith('--') ? reste[i + 1] : true; };
const fichier = arg('fichier');
const correspondance = (await import(pathToFileURL(path.join(DOSSIER_SERVEUR, 'migration', 'correspondance.js')))).default;
if (!['verifier', 'importer', 'exporter'].includes(commande) || typeof fichier !== 'string') {
  console.log('Usage : node lib/migrer-feuilles.js verifier|importer|exporter --fichier <fichier.xlsx> [--essai] [--remplacer]'); process.exit(1);
}
try {
  if (commande === 'verifier') {
    const classeur = await lireClasseur(fichier);
    console.log('Onglets du fichier :', Object.keys(classeur).join(', '));
    console.table(correspondance.onglets.map((d) => {
      if (!classeur[d.onglet]) return { onglet: d.onglet, table: d.table, lignes: d.facultatif ? 'absent (facultatif)' : '❌ ABSENT' };
      const c = convertirOnglet(d, classeur[d.onglet], { fuseau: correspondance.fuseau || FUSEAU });
      c.avertissements.slice(0, 10).forEach((a) => console.log(`  ⚠️ ${d.onglet} : ${a}`));
      return { onglet: d.onglet, table: d.table, lignes: c.objets.length, ignorées: c.ignorees };
    }));
    process.exit(0);
  }
  const { creerBd } = await import('./bd.js');
  const bd = creerBd();
  if (commande === 'exporter') {
    console.table(await exporter(bd, correspondance, fichier));
    console.log(`✅ ${fichier} écrit. Dans Google Sheets : Fichier › Importer › Importer › ce fichier › « Remplacer la feuille de calcul ».`);
  } else {
    const r = await importer(bd, correspondance, await lireClasseur(fichier), { essai: !!arg('essai'), remplacer: !!arg('remplacer') });
    afficherRapport(r);
    const nomRapport = path.join(path.dirname(path.resolve(fichier)), `rapport-migration-${r.date.replace(/[:.]/g, '-')}.json`);
    fs.writeFileSync(nomRapport, JSON.stringify(r, null, 2));
    console.log('Rapport détaillé :', nomRapport);
    process.exitCode = r.ok ? 0 : 2;
  }
  await bd.fermer();
} catch (e) { console.error('❌', e.message); process.exit(1); }
