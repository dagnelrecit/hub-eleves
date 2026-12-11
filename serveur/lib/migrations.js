/**
 * migrations.js — Applique les fichiers sql/NNN_*.sql qui ne l'ont pas encore été (dans l'ordre).
 * Lancé automatiquement à chaque déploiement :   node lib/migrations.js
 * Règle : ne JAMAIS modifier un fichier déjà appliqué en production; en ajouter un nouveau (002_…, 003_…).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { creerBd } from './bd.js';

const DOSSIER_SQL = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'sql');

export async function appliquerMigrations(bd, { silencieux = false } = {}) {
  await bd.q(`create table if not exists schema_migrations (fichier text primary key, applique_le timestamptz not null default now())`);
  const faits = new Set((await bd.q('select fichier from schema_migrations')).map((r) => r.fichier));
  const fichiers = fs.readdirSync(DOSSIER_SQL).filter((f) => /^\d{3}_.*\.sql$/.test(f)).sort();
  for (const f of fichiers) {
    if (faits.has(f)) continue;
    const sql = fs.readFileSync(path.join(DOSSIER_SQL, f), 'utf8');
    await bd.transaction(async (t) => { await t.q(sql); await t.q('insert into schema_migrations (fichier) values ($1)', [f]); });
    if (!silencieux) console.log('✔ migration appliquée :', f);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const bd = creerBd();
  appliquerMigrations(bd).then(() => { console.log('Base de données à jour.'); return bd.fermer(); })
    .catch((e) => { console.error('❌', e.message); process.exit(1); });
}
