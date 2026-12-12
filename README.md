# Hub d'entraînement — une seule connexion pour toutes les applications

Le hub est la **porte d'entrée** : l'élève s'y connecte **une seule fois** (école, groupe, initiales, NIP), choisit sa **matière**, puis ouvre l'application voulue **sans se reconnecter**. Les enseignants ont un compte unique, avec les **matières** dont ils ont besoin. Toi, tu restes **administrateur de tout**.

```
 Élève / enseignant ──► HUB (comptes, écoles, groupes, catalogue d'applications)
                          │  jeton signé (HMAC), valide 12 h (élève) / 6 h (enseignant)
        ┌─────────────────┼──────────────────┐
        ▼                 ▼                  ▼
   Algèbre²            Plume          Verbes irréguliers   … autres applications (autres dépôts GitHub)
 (sa feuille :       (sa feuille :     (sa feuille :
  résultats,          résultats,        résultats,
  progression)        progression)      progression)
```

* Le hub est le **seul** endroit qui connaît les personnes et les NIP.
* Chaque application garde **sa propre feuille** (résultats, XP, badges) : rien n'est mélangé, rien n'est perdu.
* Le jeton est signé avec un **secret** que seuls le hub et les applications connaissent (il ne va **jamais** sur GitHub).
* Aucune application n'appelle une autre : l'application vérifie simplement la signature.

## Contenu du dossier

```
index.html            ← hub élève (connexion, matières, applications)
enseignant.html       ← hub enseignant / administrateur
js/config.js          ← ⚠️ à modifier : URL du script du hub
js/eleve.js, prof.js, outils.js, maj.js, css/, assets/, version.json
apps-script/Code.gs   ← code à coller dans la feuille Google du hub
serveur/              ← le même hub en Node.js + PostgreSQL, pour le VPS ecolenum.ca (en préparation)
infra/README.md       ← ce qui est propre au hub sur le VPS
tests/                ← outils de test (simulation des services Google)
MIGRATION.md          ← ➜ le guide pas à pas (à suivre dans l'ordre)
```

## Ce que fait chaque personne

| Qui | Dans le hub | Dans les applications |
|---|---|---|
| **Élève** | connexion, choix matière/application, NIP | exercices, progression, badges |
| **Enseignant** | écoles*, groupes (un groupe peut avoir un enseignant différent par matière), NIP des élèves, son NIP | résultats et suivi de **ses** groupes (arrive déjà connecté) |
| **Administrateur** (toi) | tout : enseignants et leurs matières, écoles, catalogue d'applications | tout, y compris le contenu propre à chaque application (ex. liste des verbes) |

\* Les écoles et les comptes enseignants sont créés par l'administrateur (ou approuvés après une demande de compte).

## Ajouter une nouvelle application (autre dépôt GitHub)

1. Publie le site de l'application sur GitHub Pages.
2. Hub › onglet **📦 Applications** › « Ajouter une application » : identifiant, matière, nom, icône, **adresse du site**.
3. Dans l'application, ajoute la même vérification de jeton (voir `MIGRATION.md`, section « Créer une nouvelle application »).
4. Dans l'onglet **Groupes**, les groupes de cette matière la voient automatiquement (ou choisis les applications visibles par groupe).

## Hébergement sur ecolenum.ca (VPS au Québec) — en préparation

Le dossier `serveur/` remplace le script Google par un petit serveur Node.js + PostgreSQL, hébergé sur le VPS OVH (Beauharnois) à **https://secondaire.ecolenum.ca**. Même logique, mêmes actions, mêmes réponses, **même secret** : les applications n'ont rien à changer, qu'elles soient encore sur Google ou déjà sur le VPS. Un test joue le même scénario sur l'ancien `Code.gs` et sur le nouveau serveur et exige des réponses identiques.

* Guide complet (commun à toutes les applications) : `infra/README.md` du dépôt **portail-primaire**. Ici : [`infra/README.md`](infra/README.md).
* Tant que `BASCULE_VPS` vaut `false` dans `js/config.js`, la copie GitHub Pages continue d'utiliser la feuille Google; sur `*.ecolenum.ca`, le site utilise automatiquement `/api`.
* Tests du serveur : `cd serveur && npm ci && npm --prefix migration ci && npm test` (il faut un PostgreSQL de test, `TEST_DATABASE_URL`).

## Limites à connaître

* La connexion au hub demande **Internet**. Une fois dans l'application, elle fonctionne comme avant (y compris hors ligne : les réponses sont envoyées au retour du réseau, jusqu'à 30 jours).
* Un onglet doit se **reconnecter au hub** (NIP) à chaque nouvelle session de navigateur : c'est voulu, pour les appareils partagés.
* Le secret partagé est la clé de tout : ne le publie jamais. Pour le changer, modifie `HUB_SECRET` dans les propriétés du script du hub, puis recolle-le dans chaque application.
* Conseil : active la **validation en deux étapes** sur le compte Google qui possède ces feuilles.
