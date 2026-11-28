# Mise en service du hub — guide pas à pas

Durée : environ **1 h 30** la première fois. Tu peux t'arrêter après chaque grande étape : **rien ne casse tant que tu n'actives pas le « mode hub obligatoire »** (étape 9). Les élèves d'Algèbre², de Plume et des verbes continuent de se connecter comme avant pendant toute la transition.

> 💡 **Aucune donnée n'est supprimée.** Les résultats, XP, badges et NIP des trois applications restent où ils sont. Les NIP sont copiés **chiffrés** dans le hub : personne n'a à en choisir un nouveau.

## Vue d'ensemble

| # | Étape | Où |
|---|---|---|
| 1 | Créer la feuille et le script du hub | Google Sheets |
| 2 | Préparer, définir ton NIP, noter le secret | Menu « Hub » |
| 3 | Publier le hub (déploiement) | Apps Script |
| 4 | Publier le site du hub | GitHub Pages |
| 5 | Mettre à jour les 3 applications (scripts) | Google Sheets de chaque appli |
| 6 | Coller le secret dans chaque application | Menu de chaque appli |
| 7 | Mettre à jour les 3 sites (GitHub) | GitHub |
| 8 | Exporter les comptes vers le hub, puis les importer | Feuilles |
| 9 | Passer les groupes au hub, puis rendre le hub obligatoire | Hub / config.js |

---

## 1. Créer la feuille du hub

1. <https://sheets.google.com> › **feuille vide** › nomme-la « Hub — comptes et groupes ».
2. **Extensions › Apps Script**. Efface `Code.gs`, colle **tout** `hub-eleves/apps-script/Code.gs`, **💾 Enregistrer**.
3. Recharge la feuille (F5) : le menu **Hub** apparaît.

## 2. Préparer, NIP administrateur, secret

1. Menu **Hub › 1. Préparer la feuille** (autorise le script la première fois : *Continuer › Paramètres avancés › Accéder au projet › Autoriser*). Les onglets sont créés et le catalogue contient déjà Algèbre², Plume et Verbes (adresses à remplir à l'étape 4).
2. Menu **Hub › 2. Définir ou changer le NIP administrateur** : **10 à 12 chiffres**. L'identifiant est `admin`.
3. Menu **Hub › 3. Afficher le secret des applications** : une fenêtre affiche 64 caractères. **Copie-le** dans un endroit privé (gestionnaire de mots de passe). Tu le colleras dans chaque application à l'étape 6.
   ⚠️ Ne le mets jamais dans GitHub, un courriel ou un message.
4. Facultatif : **Hub › 5. Courriel pour les demandes de comptes** (reçoit les demandes de comptes enseignants).

## 3. Publier le hub

1. Apps Script › **Déployer › Nouveau déploiement › type : Application Web**. *Exécuter en tant que* : **Moi**. *Qui a accès* : **Tout le monde**. **Déployer**.
2. Copie l'**URL** (qui finit par `/exec`).

## 4. Publier le site du hub

1. Crée un dépôt GitHub (ex. `hub-eleves`), dépose le contenu du dossier `hub-eleves/` (sans `apps-script/` ni `tests/` si tu préfères).
2. Dans `js/config.js`, remplace `VOTRE_URL_ICI` par l'URL de l'étape 3.
3. **Settings › Pages › Deploy from a branch › main / (root)**. Note l'adresse du site, par ex. `https://VOTRE-COMPTE.github.io/hub-eleves/`.
4. Ouvre `…/enseignant.html`, connecte-toi avec `admin` et ton NIP. Onglet **📦 Applications** : pour chacune des trois applications, indique l'**adresse de son site** (la même que celle que les élèves utilisent déjà, avec le `/` final).

## 5. Mettre à jour les trois scripts (une application à la fois)

Pour **chacune** des feuilles Algèbre², Plume et Verbes :

1. **Extensions › Apps Script** › ouvre `Code.gs` › **remplace tout** par le nouveau `apps-script/Code.gs` fourni dans le dossier de l'application › 💾.
2. **Déployer › Gérer les déploiements › ✏️ (modifier) › Version : Nouvelle version › Déployer.**
   ⚠️ Ne crée **pas** un « nouveau déploiement » : l'URL doit rester la même, sinon les élèves perdraient l'accès.
3. Recharge la feuille : le menu de l'application contient deux nouvelles lignes, **🔗 Coller le secret du hub** et **🔗 Exporter les comptes pour le hub**.

> Sécurité en prime : dans Verbes irréguliers, les actions qui acceptent un NIP ou un jeton ne sont plus permises par un simple lien (GET) : seules les lectures publiques le sont.

## 6. Coller le secret dans chaque application

Dans chaque feuille (Algèbre², Plume, Verbes) : menu de l'application › **🔗 Coller le secret du hub** › colle les 64 caractères. Le message « Secret enregistré » confirme.
Test : ouvre l'URL du script suivie de `?action=ping` : tu dois lire `"hub":{"appId":"algebre","secret":true}` (ou `plume`, `verbes`).

## 7. Mettre à jour les trois sites GitHub

Pour chaque application, remplace les fichiers du dépôt par ceux du dossier fourni **en conservant ton `js/config.js` actuel** (il contient ton URL de script), puis ajoute-y **deux lignes** :

```js
export const HUB_URL = "https://VOTRE-COMPTE.github.io/hub-eleves/";   // Verbes : const HUB_URL = "…";
export const HUB_OBLIGATOIRE = false;                                  // Verbes : const HUB_OBLIGATOIRE = false;
```

Les nouveaux fichiers ont déjà ces deux lignes (vides) : tu n'as qu'à copier **ton** `GOOGLE_SCRIPT_URL` dedans. Les onglets ouverts proposeront de recharger la page (numéro de version changé). Rien ne change pour les élèves tant que le hub n'est pas utilisé.

## 8. Transférer les comptes vers le hub

Les élèves et enseignants **gardent leur NIP**. On copie les comptes par un onglet « Export-hub ».

**Ordre conseillé : Algèbre² d'abord** (c'est elle qui a le plus de données; en cas de NIP différents entre deux applications pour un même élève, le hub garde le **premier importé**).

Pour chaque application :
1. Dans sa feuille : menu de l'application › **🔗 Exporter les comptes pour le hub**. Un onglet **Export-hub-algebre** (ou `-plume`, `-verbes`) apparaît. Il ne contient **aucun NIP en clair**.
2. Clic droit sur l'onglet › **Copier vers › Feuille de calcul existante** › choisis la feuille du hub › **Copier**.
3. Dans la feuille du hub : menu **Hub › 4. Importer les exports des anciennes applications**. Un onglet **Rapport-import** liste ce qui a été ajouté et les **conflits** (ex. même identifiant d'enseignant avec deux NIP différents).
4. Tu peux relancer l'import sans risque : il n'ajoute que ce qui manque.

Ensuite, dans le hub (`enseignant.html`, compte admin) :
* **Enseignants** : vérifie les comptes importés et coche leurs **matières** (les enseignants d'Algèbre² : Mathématique; de Plume : Français; etc.).
* **Groupes** : chaque groupe importé est rattaché à la **matière** de l'application d'où il vient. Un groupe qui suit plusieurs matières (même élèves) s'obtient en important la même numérotation depuis une autre application, ou en créant le groupe pour l'autre matière.
* **Élèves** : tu peux vérifier qu'un code existe et réinitialiser un NIP.

## 9. Basculer, puis rendre le hub obligatoire

1. **Essai** : sur ton téléphone, ouvre le hub, connecte-toi avec un compte d'élève de test, ouvre Algèbre² : tu dois arriver **sans NIP**, avec ta progression. Le bouton en haut s'appelle maintenant **← Hub**.
2. **Annonce** aux élèves : « Désormais, tu passes toujours par l'adresse du hub ». Marque-la dans l'ENT ou un code QR.
3. Pendant quelques semaines, l'**ancienne connexion reste disponible** dans les applications (filet de sécurité).
4. Quand tout le monde utilise le hub : dans le `js/config.js` de chaque application, mets `HUB_OBLIGATOIRE = true`. L'ancienne page de connexion redirige alors vers le hub.
5. À partir de là, les écoles, les groupes, les comptes enseignants et les NIP se gèrent **seulement dans le hub** (les applications affichent « Cette action se fait maintenant dans le hub »). Les résultats, le niveau des groupes de Plume et la liste des verbes restent dans les applications.

---

## Comment ça marche pour un enseignant

1. `…/hub-eleves/enseignant.html` › identifiant + NIP.
2. **📚 Mes applications** : clic sur Algèbre², Plume… : l'espace enseignant de l'application s'ouvre **déjà connecté**, avec **seulement ses groupes**.
3. Besoin d'une autre matière? Tu modifies son compte (onglet **Enseignants**) : il n'y a pas de 2e compte à créer.

## Créer une nouvelle application plus tard

1. Dépôt GitHub + feuille Google + script comme les autres (tu peux dupliquer Verbes, la plus simple).
2. Dans son `Code.gs` : constante `HUB_APP_ID` (par ex. `'fractions'`), le bloc « Hub d'entraînement » ajouté en bas des trois scripts (fonctions `lireJetonHub_`, `jetonEleveHub_`, `sessionHub_`, menu secret), l'action `studentSession`, et le jeton `aud` doit être **le même identifiant** que dans l'onglet Applications.
3. Dans son site : à l'ouverture, lire `#hub=…` dans l'adresse, l'enregistrer et appeler `studentSession` (voir `recevoirJetonHub` dans `js/storage.js` d'Algèbre²).
4. Dans le hub › **📦 Applications** › Ajouter. Les groupes de la matière la voient aussitôt.

## Dépannage

| Symptôme | Cause probable | Solution |
|---|---|---|
| « Cette application n'est pas encore reliée au hub (secret manquant) » | secret pas collé | étape 6 |
| « Session élève expirée : reconnecte-toi depuis le hub » | jeton expiré (12 h) ou secret différent | revenir au hub; vérifier que le secret est identique partout |
| Le hub affiche « Adresse à configurer » | URL de l'application manquante | hub › Applications |
| L'élève ne voit pas une application | son groupe n'est pas inscrit à cette matière | hub › Groupes |
| Un enseignant ne voit aucun groupe dans l'application | ses groupes de cette **matière** n'existent pas dans le hub | hub › Groupes (ou refaire l'import) |
| Après l'import, un NIP ne marche pas | conflit (deux NIP différents) | consulter **Rapport-import**, puis **Réinitialiser le NIP** de l'élève |
| Rien ne se passe en cliquant sur une application | bloqueur de fenêtres ou adresse sans `https://` | vérifier l'adresse dans Applications |

## Sauvegardes

Avant l'étape 5, fais une copie de chaque feuille (**Fichier › Créer une copie**). Cela prend 1 minute et garantit un retour en arrière complet.
