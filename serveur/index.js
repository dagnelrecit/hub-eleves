/**
 * index.js — Point d'entrée du serveur du hub du secondaire (lancé par systemd : ecolenum@hub).
 * Configuration : variables d'environnement (fichier /srv/apps/hub/partage/.env, voir infra/app.env.exemple).
 */
import { creerBd } from './lib/bd.js';
import { creerCache } from './lib/cache.js';
import { creerCourriel } from './lib/courriel.js';
import { creerServeur, demarrer } from './lib/http.js';
import { creerActions, ACTIONS_GET } from './actions.js';

const NOM = 'hub';
const secret = process.env.HUB_SECRET;
if (!/^[0-9a-f]{64}$/.test(String(secret || ''))) console.warn('⚠️ HUB_SECRET absent ou invalide : les applications refuseront les connexions.');

const bd = creerBd();
const cache = creerCache(bd);
const { traiter } = creerActions({ cache, courriel: creerCourriel(), secret });
const { serveur } = creerServeur({ nom: NOM, bd, traiter, actionsGet: ACTIONS_GET, origines: String(process.env.ORIGINES_PERMISES || '').split(',').filter(Boolean) });
demarrer({ nom: NOM, serveur, bd, cache });
