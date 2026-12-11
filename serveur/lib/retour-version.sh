#!/usr/bin/env bash
# retour-version.sh — Revenir à la version précédente du code d'une application (sans toucher à la base) :
#   bash /srv/apps/<app>/courante/serveur/lib/retour-version.sh <app>
set -euo pipefail
APP="$1"; BASE="/srv/apps/$APP"
ACTUELLE="$(readlink -f "$BASE/courante")"
PRECEDENTE="$(ls -1dt "$BASE"/versions/*/ | sed 's:/$::' | grep -v '/vide$' | grep -vx "$ACTUELLE" | head -1)"
[ -n "$PRECEDENTE" ] || { echo "Aucune version précédente."; exit 1; }
ln -sfn "$PRECEDENTE" "$BASE/courante.tmp" && mv -Tf "$BASE/courante.tmp" "$BASE/courante"
sudo /usr/bin/systemctl restart "ecolenum@$APP"
echo "✅ $APP revient à $(basename "$PRECEDENTE")."
