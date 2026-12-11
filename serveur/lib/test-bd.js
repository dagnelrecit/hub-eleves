/**
 * test-bd.js — Pour les tests automatiques : crée une base PostgreSQL jetable, y applique les migrations, puis la supprime.
 * TEST_DATABASE_URL : connexion à un serveur PostgreSQL de test avec le droit CREATE DATABASE
 * (par défaut postgres://postgres@localhost:5432/postgres). Ne JAMAIS pointer vers la production.
 */
import pg from 'pg';
import { creerBd } from './bd.js';
import { appliquerMigrations } from './migrations.js';

export async function baseDeTest(prefixe = 'test') {
  const url = process.env.TEST_DATABASE_URL || 'postgres://postgres@localhost:5432/postgres';
  const nom = `${prefixe}_${process.pid}_${Date.now() % 100000}`;
  const admin = new pg.Client({ connectionString: url });
  await admin.connect();
  await admin.query(`create database ${nom}`);
  await admin.end();
  const u = new URL(url); u.pathname = '/' + nom;
  const bd = creerBd(u.toString(), { max: 4 });
  await appliquerMigrations(bd, { silencieux: true });
  return {
    bd,
    async detruire() {
      await bd.fermer();
      const a = new pg.Client({ connectionString: url }); await a.connect();
      await a.query(`drop database if exists ${nom} with (force)`); await a.end();
    },
  };
}

/** Petit outil de vérification (même style que les tests existants). */
export function verificateur() {
  let echecs = 0, n = 0;
  const ok = (nom, cond, info) => { n++; if (!cond) { echecs++; console.log('ÉCHEC', nom, info !== undefined ? JSON.stringify(info) : ''); } };
  const bilan = () => { console.log(echecs ? `❌ ${echecs} échec(s) sur ${n}` : `✅ ${n} vérifications réussies`); return echecs; };
  return { ok, bilan };
}
