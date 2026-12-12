# Hub du secondaire sur ecolenum.ca

Le guide complet (préparation du serveur, clé de déploiement, migration, retour aux Sheets, sauvegardes) est commun à toutes les applications : **`infra/README.md` du dépôt `portail-primaire`**. Ce qui est propre au hub :

| | |
|---|---|
| Identifiant | `hub` (ligne `APP:` de `.github/workflows/deployer.yml`) |
| Port | 3008 |
| Base PostgreSQL | `hub` (tables : `applications`, `ecoles`, `groupes`, `enseignants`, `eleves`, `parametres`) |
| Adresse | https://secondaire.ecolenum.ca |
| Préparation | `sudo ecolenum-ajouter-appli hub 3008`, puis colle dans `/srv/apps/hub/partage/.env` le **HUB_SECRET actuel** de la feuille du hub (voir plus bas) |
| Migration | `sudo ecolenum hub npm run import-essai -- /srv/apps/hub/partage/hub.xlsx --remplacer` |
| Correspondance onglets → tables | `serveur/migration/correspondance.js` |

## Le secret des applications : on garde le même

Algèbre², Plume, Verbes, calcul1 et Proportio vérifient les jetons du hub avec le secret partagé (`HUB_SECRET`). Pour que rien ne change pour elles, le hub sur le VPS doit utiliser **le même secret** que la feuille Google :

1. Feuille du hub › *Extensions › Apps Script* › ⚙️ *Paramètres du projet* › *Propriétés du script* : copie la valeur de `HUB_SECRET` (64 caractères).
2. Sur le serveur : `sudo nano /srv/apps/hub/partage/.env`, ligne `HUB_SECRET=` : colle-la, enregistre, puis `sudo systemctl restart ecolenum@hub`.

Ne lance **pas** `npm run nouveau-secret` pour le hub : un nouveau secret obligerait à le recoller dans chaque application.

Les applications peuvent donc migrer dans n'importe quel ordre : une application encore sur Google accepte les jetons du hub sur le VPS, et inversement.

## Propriétés du script à reprendre lors de l'import

Toujours dans *Propriétés du script* de la feuille du hub, copie aussi `NIP_SEL`, `NIP_HASH`, `NIP_ADMIN_LONG` et (s'il existe) `COURRIEL_ADMIN`, puis :

```bash
sudo MIGRATION_NIP_SEL='…' MIGRATION_NIP_HASH='…' MIGRATION_NIP_ADMIN_LONG='oui' MIGRATION_COURRIEL_ADMIN='…' \
  ecolenum hub npm run import-essai -- /srv/apps/hub/partage/hub.xlsx --remplacer
```

Sans elles, l'import fonctionne quand même : définis ensuite un NIP administrateur avec `sudo ecolenum hub npm run nip-admin`.

## Adresses des applications

Le catalogue (onglet « Applications ») est importé tel quel : les élèves continuent d'aller vers les sites GitHub Pages. Quand une application a migré, change son adresse dans l'espace administrateur du hub (onglet *Applications*), ou décommente sa ligne dans `NOUVELLES_ADRESSES` (`serveur/migration/correspondance.js`) avant l'import.

## Contrôles

À chaque import (sinon tout est annulé) : nombre de lignes de chaque onglet, élèves avec un NIP, enseignants actifs, groupes par matière et par enseignant, applications actives. Le test `serveur/tests/parite.test.js` joue plus de 100 requêtes à la fois sur le vrai `apps-script/Code.gs` et sur le nouveau serveur, et exige des réponses identiques.

Non repris : le menu « 4. Importer les exports des anciennes applications » (outil de 2026, utilisé une seule fois) et l'onglet « Rapport-import ».
