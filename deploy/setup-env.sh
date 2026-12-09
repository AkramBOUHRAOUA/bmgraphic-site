#!/usr/bin/env bash
# Creates the .env file for you: generates the secrets and asks for the few values only you know.
# Usage (on the server, in the bmgraphic-site folder):   bash deploy/setup-env.sh
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -f .env ]; then
  backup=".env.old-$(date +%Y%m%d-%H%M%S)"
  mv .env "$backup"
  echo "Ancien .env sauvegardé sous $backup"
fi
cp .env.example .env
chmod 600 .env

# set KEY VALUE  -> replaces the line KEY=... in .env (safe with any characters)
set_var() {
  KEY="$1" VAL="$2" awk 'BEGIN{k=ENVIRON["KEY"]; v=ENVIRON["VAL"]} index($0, k"=")==1 {print k"="v; next} {print}' .env > .env.tmp
  mv .env.tmp .env
  chmod 600 .env
}
ask() { # ask "Question" default -> echo answer
  local answer
  read -r -p "$1${2:+ [$2]}: " answer
  echo "${answer:-$2}"
}

echo
echo "== Configuration BMGRAPHIC =="
echo "Appuyez sur Entrée pour garder la valeur entre crochets, ou pour laisser vide et compléter plus tard."
echo

domain=$(ask "Nom de domaine du site (sans https://)" "bmgraphic.fr")
set_var SITE_DOMAIN "$domain"
set_var BASE_URL "https://$domain"
set_var MAIL_FROM "BMGRAPHIC <commande@$domain>"

set_var SESSION_SECRET "$(openssl rand -hex 32)"
admin_pw=$(openssl rand -base64 18 | tr -d '/+=' | cut -c1-20)
set_var ADMIN_PASSWORD "$admin_pw"
admin_user=$(ask "Identifiant admin (évitez « admin », trop facile à deviner)" "")
while [ -z "$admin_user" ] || [ "$admin_user" = "admin" ]; do
  admin_user=$(ask "Choisissez un identifiant admin autre que « admin »" "")
done
set_var ADMIN_USER "$admin_user"

set_var REALISAPRINT_SHOP_ID "$(ask "Numéro de boutique Realisaprint (shop_id)" "")"
set_var REALISAPRINT_API_KEY "$(ask "Clé API Realisaprint (api_key)" "")"
multiplier=""
until [[ "$multiplier" =~ ^[0-9]+([.][0-9]+)?$ ]]; do
  multiplier=$(ask "Coefficient de prix (prix Realisaprint HT x coefficient, ex. 1.8)" "")
done
set_var PRICE_MULTIPLIER "$multiplier"
set_var MOLLIE_API_KEY "$(ask "Clé API Mollie (test_... ou live_...)" "")"
set_var COMPANY_EMAIL "$(ask "E-mail de contact affiché sur le site" "commande@$domain")"
set_var COMPANY_PHONE "$(ask "Téléphone affiché sur le site (ex. 04 91 00 00 00)" "")"
set_var COMPANY_HOURS "$(ask "Horaires d'ouverture (ex. Lun–ven 9h–18h)" "")"
set_var ADMIN_EMAIL "$(ask "E-mail qui reçoit les alertes de commande et de devis" "commande@$domain")"

mkdir -p data
# The container runs as user id 1000; the data folder must belong to it.
if [ "$(id -u)" != "1000" ]; then
  if sudo -n true 2>/dev/null; then sudo chown 1000:1000 data
  else echo "A FAIRE : lancez 'sudo chown 1000:1000 data' dès que vous avez de nouveau sudo."; fi
fi

echo
echo "Terminé. Le fichier .env est prêt."
echo "  Page admin      : https://$domain/admin"
echo "  Identifiant     : $admin_user"
echo "  Mot de passe    : $admin_pw      <-- notez-le maintenant"
echo
echo "Pour modifier un autre réglage plus tard :   nano .env"
echo "Puis (re)démarrez le site avec :             docker compose up -d --build"
