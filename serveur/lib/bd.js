/**
 * bd.js — Accès à PostgreSQL.
 * Chaque requête Web s'exécute dans UNE transaction : si une erreur survient, rien n'est écrit à moitié.
 * t.verrou() remplace LockService du script Google : un seul traitement à la fois pour les écritures sensibles
 * (verrou consultatif PostgreSQL, libéré automatiquement à la fin de la transaction).
 */
import pg from 'pg';

// Les dates « timestamptz » arrivent en objets Date; les grands entiers (count) en nombres.
pg.types.setTypeParser(20, (v) => Number(v));
pg.types.setTypeParser(1700, (v) => Number(v));

export function creerBd(url = process.env.DATABASE_URL, { max = 10 } = {}) {
  if (!url) throw new Error('DATABASE_URL manquant (voir infra/app.env.exemple).');
  const pool = new pg.Pool({ connectionString: url, max, idleTimeoutMillis: 30000 });
  pool.on('error', (e) => console.error('[bd] connexion perdue :', e.message));

  async function transactionSur(p, fn) {
    const client = await p.connect();
    try {
      await client.query('begin');
      const r = await fn(enveloppe(client));
      await client.query('commit');
      return r;
    } catch (e) {
      try { await client.query('rollback'); } catch (e2) { /* connexion perdue */ }
      throw e;
    } finally { client.release(); }
  }

  const enveloppe = (client) => ({
    /** Lignes du résultat. */
    q: async (sql, params = []) => (await client.query(sql, params)).rows,
    /** Première ligne (ou null). */
    un: async (sql, params = []) => (await client.query(sql, params)).rows[0] || null,
    /** Verrou exclusif de l'application jusqu'à la fin de la transaction. */
    verrou: async (cle = 1) => { await client.query('select pg_advisory_xact_lock($1)', [cle]); },
  });

  // Petite réserve de connexions à part pour le cache (sessions, essais de NIP) : une requête qui tient déjà
  // une connexion de transaction ne doit jamais attendre après le même réservoir (sinon blocage sous forte charge).
  let annexe = null;
  const obtenirAnnexe = () => {
    if (!annexe) { annexe = new pg.Pool({ connectionString: url, max: 3, idleTimeoutMillis: 30000 }); annexe.on('error', () => {}); }
    return annexe;
  };

  const bd = {
    pool,
    ...enveloppe(pool), // hors transaction (une instruction = une validation)
    transaction: (fn) => transactionSur(pool, fn),
    /** Même interface, sur la réserve à part (utilisé par cache.js). */
    annexe: () => ({ ...enveloppe(obtenirAnnexe()), transaction: (fn) => transactionSur(obtenirAnnexe(), fn) }),
    fermer: async () => { await pool.end(); if (annexe) await annexe.end(); },
  };
  return bd;
}
