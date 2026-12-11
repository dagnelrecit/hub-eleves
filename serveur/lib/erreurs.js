/**
 * erreurs.js — Erreurs « prévues » (messages affichés tels quels à l'utilisateur).
 * Toute autre erreur (bogue, base de données) est journalisée et remplacée par un message générique,
 * pour ne jamais exposer de détails techniques.
 */
export class ErreurApp extends Error {}
export const erreur = (message) => new ErreurApp(message);
export const MESSAGE_GENERIQUE = 'Erreur du serveur. Réessaie dans un instant.';
