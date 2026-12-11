/**
 * outils.js — Remplace les menus de la feuille Google (« Hub › … »). À lancer sur le serveur :
 *   npm run nip-admin          définir ou changer le NIP administrateur (10 à 12 chiffres)
 *   npm run courriel-admin     adresse qui reçoit les demandes de comptes
 *   npm run nouveau-secret     génère un secret des applications (seulement si on n'en a pas déjà un : celui de la feuille du hub se recopie tel quel)
 */
import readline from 'node:readline/promises';
import { creerBd } from './lib/bd.js';
import { nouveauSecret } from './lib/jetons.js';
import { creerActions } from './actions.js';

const commande = process.argv[2];
if (commande === 'nouveau-secret') {
  console.log('Nouveau secret (64 caractères) :\n\n  HUB_SECRET=' + nouveauSecret() + '\n\n⚠️ Ne le mets jamais dans GitHub, un courriel ou un message.');
  process.exit(0);
}
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const bd = creerBd();
try {
  if (commande === 'nip-admin') {
    const nip = (await rl.question('NIP administrateur (10 à 12 chiffres, identifiant de connexion : admin) : ')).trim();
    const { enregistrerNipAdmin, RX_NIP_ADMIN } = creerActions({ cache: null, courriel: null, secret: null });
    if (!RX_NIP_ADMIN.test(nip)) throw new Error('Le NIP administrateur doit contenir de 10 à 12 chiffres.');
    await bd.transaction((t) => enregistrerNipAdmin(t, nip));
    console.log('🔑 NIP administrateur enregistré (haché avec un sel).');
  } else if (commande === 'courriel-admin') {
    const c = (await rl.question('Courriel pour les demandes de comptes : ')).trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c)) throw new Error('Adresse invalide.');
    await bd.q(`insert into parametres (cle, valeur) values ('COURRIEL_ADMIN', $1) on conflict (cle) do update set valeur = excluded.valeur`, [c]);
    console.log('📧 Les demandes de comptes seront envoyées à ' + c + '.');
  } else {
    console.log('Commandes : nip-admin, courriel-admin, nouveau-secret');
  }
} catch (e) { console.error('❌', e.message); process.exitCode = 1; }
rl.close();
await bd.fermer();
