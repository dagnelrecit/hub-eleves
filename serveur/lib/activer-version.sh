#!/usr/bin/env bash
# activer-version.sh — Lancé sur le VPS par GitHub Actions (utilisateur deploy) après l'envoi d'une version :
#   bash /srv/apps/<app>/versions/<version>/serveur/lib/activer-version.sh <app> <version>
# 1. installe les dépendances; 2. sauvegarde la base; 3. applique les migrations SQL;
# 4. bascule le lien « courante »; 5. redémarre; 6. vérifie /api/sante, sinon revient à la version précédente.
set -euo pipefail
APP="$1"; VERSION="$2"
BASE="/srv/apps/$APP"; DIR="$BASE/versions/$VERSION"
[ -d "$DIR/serveur" ] || { echo "❌ $DIR introuvable"; exit 1; }
set -a; . "$BASE/partage/.env"; set +a

echo "▶ Dépendances"
cd "$DIR/serveur" && npm ci --omit=dev --no-audit --no-fund --loglevel=error

echo "▶ Sauvegarde de la base avant la mise à jour"
install -d -m 750 "/srv/sauvegardes/$APP"
pg_dump "$DATABASE_URL" -Fc -f "/srv/sauvegardes/$APP/avant-$VERSION.dump"

echo "▶ Migrations SQL"
node lib/migrations.js

echo "▶ Bascule vers $VERSION"
ANCIENNE="$(readlink -f "$BASE/courante" || true)"
ln -sfn "$DIR" "$BASE/courante.tmp" && mv -Tf "$BASE/courante.tmp" "$BASE/courante"
sudo /usr/bin/systemctl restart "ecolenum@$APP"

for i in $(seq 1 20); do
  if curl -fsS "http://127.0.0.1:$PORT/api/sante" >/dev/null 2>&1; then
    echo "✅ $APP $VERSION en ligne."
    # On garde les 5 dernières versions (retour rapide possible) et les 10 dernières sauvegardes « avant-… ».
    ls -1dt "$BASE"/versions/*/ | grep -v '/vide/$' | tail -n +6 | xargs -r rm -rf
    ls -1t "/srv/sauvegardes/$APP"/avant-*.dump 2>/dev/null | tail -n +11 | xargs -r rm -f
    exit 0
  fi
  sleep 1
done

echo "❌ /api/sante ne répond pas : retour à la version précédente ($ANCIENNE)."
if [ -n "$ANCIENNE" ] && [ -d "$ANCIENNE/serveur" ]; then
  ln -sfn "$ANCIENNE" "$BASE/courante.tmp" && mv -Tf "$BASE/courante.tmp" "$BASE/courante"
  sudo /usr/bin/systemctl restart "ecolenum@$APP"
fi
echo "   (Les migrations SQL déjà appliquées restent; la sauvegarde avant-$VERSION.dump permet de revenir en arrière.)"
exit 1
