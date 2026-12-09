#!/usr/bin/env bash
# Publishes the site through the nginx already installed on the server, with a free HTTPS
# certificate from Let's Encrypt. Needs sudo. Run AFTER the domain points to this server.
# Usage:   bash deploy/install-nginx.sh bmgraphic.fr  [contact-email-for-certificate]
set -euo pipefail
DOMAIN="${1:?Usage: bash deploy/install-nginx.sh yourdomain.fr [email]}"
EMAIL="${2:-}"
cd "$(dirname "$0")"

echo "1/4 Writing /etc/nginx/sites-available/bmgraphic for $DOMAIN and www.$DOMAIN"
sed "s/bmgraphic\.fr/$DOMAIN/g" nginx-bmgraphic.conf | sudo tee /etc/nginx/sites-available/bmgraphic > /dev/null
sudo ln -sf /etc/nginx/sites-available/bmgraphic /etc/nginx/sites-enabled/bmgraphic

echo "2/4 Checking and reloading nginx"
sudo nginx -t
sudo systemctl reload nginx

echo "3/4 Installing certbot if needed"
if ! command -v certbot > /dev/null; then
  sudo apt-get update && sudo apt-get install -y certbot python3-certbot-nginx
fi

echo "4/4 Getting the HTTPS certificate (renews automatically)"
if [ -n "$EMAIL" ]; then
  sudo certbot --nginx -d "$DOMAIN" -d "www.$DOMAIN" --redirect --agree-tos -m "$EMAIL" --no-eff-email
else
  sudo certbot --nginx -d "$DOMAIN" -d "www.$DOMAIN" --redirect
fi

echo
echo "Done: https://$DOMAIN"
