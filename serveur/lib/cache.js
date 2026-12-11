/**
 * cache.js — Remplace CacheService du script Google : sessions enseignantes, compteurs d'essais de NIP.
 * Stocké dans la table « cache » (survit à un redémarrage). Toujours HORS de la transaction de la requête :
 * un essai de NIP raté reste compté même si la requête se termine par une erreur.
 */
export function creerCache(bdPrincipale) {
  const bd = bdPrincipale.annexe(); // connexions à part : jamais bloqué par les transactions des requêtes
  return {
    async get(cle) {
      const r = await bd.un('select valeur from cache where cle = $1 and expire > now()', [cle]);
      return r ? r.valeur : null;
    },
    async put(cle, valeur, secondes) {
      await bd.q(`insert into cache (cle, valeur, expire) values ($1, $2, now() + make_interval(secs => $3))
                  on conflict (cle) do update set valeur = excluded.valeur, expire = excluded.expire`, [cle, String(valeur), secondes]);
    },
    async remove(cle) { await bd.q('delete from cache where cle = $1', [cle]); },
    /**
     * Réserve un essai AVANT de vérifier un NIP (atomique) : renvoie le numéro de l'essai,
     * ou 0 si la limite est atteinte. Le délai repart à chaque essai (comme dans le script).
     */
    async reserver(cle, max, secondes) {
      return bd.transaction(async (t) => {
        await t.q('select pg_advisory_xact_lock(hashtext($1))', [cle]);
        const r = await t.un('select valeur from cache where cle = $1 and expire > now()', [cle]);
        const n = Number(r ? r.valeur : 0) || 0;
        if (n >= max) return 0;
        await t.q(`insert into cache (cle, valeur, expire) values ($1, $2, now() + make_interval(secs => $3))
                   on conflict (cle) do update set valeur = excluded.valeur, expire = excluded.expire`, [cle, String(n + 1), secondes]);
        return n + 1;
      });
    },
    /** Ménage des entrées expirées (appelé régulièrement par le serveur). */
    async menage() { await bd.q('delete from cache where expire < now()'); },
  };
}
