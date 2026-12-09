#!/usr/bin/env bash
# Nightly backup of the database (orders, invoices, customers), images, quote attachments and
# print files. The archive is made inside the container (the data folder is readable only by it),
# encrypted with GPG (AES-256) on the server, then copied to Google Drive with rclone.
#
# Crontab (crontab -e):
#   15 3 * * * $HOME/bmgraphic-site/deploy/backup.sh >> $HOME/bmgraphic-backups/backup.log 2>&1
#
# Needs:
#   ~/.config/bmgraphic-backup/passphrase  encryption password (chmod 600). Keep a copy OUTSIDE the
#                                          server (password manager): without it the backups cannot be read.
#   rclone remote "gdrive" (scope drive.file), set up once with `rclone config`. Without it the backup
#   stays on the server only, and the admin is told so in the log.
#
# Restore:  gpg -d bmgraphic-AAAAMMJJ-HHMM.tar.gz.gpg | tar xz   (gives bmgraphic.sqlite, media/, devis/, uploads/)
set -euo pipefail
umask 077
DEST="${BACKUP_DIR:-$HOME/bmgraphic-backups}"
PASSFILE="${BACKUP_PASSFILE:-$HOME/.config/bmgraphic-backup/passphrase}"
REMOTE="${BACKUP_REMOTE:-gdrive:BMGRAPHIC-sauvegardes}"
RCLONE="${RCLONE:-$(command -v rclone || echo "$HOME/.local/bin/rclone")}"
KEEP_LOCAL_DAYS=14
KEEP_REMOTE_DAYS=60
mkdir -p "$DEST"
[ -s "$PASSFILE" ] || { echo "$(date -Is) ERREUR: mot de passe de chiffrement absent ($PASSFILE)"; exit 1; }

STAMP=$(date +%Y%m%d-%H%M)
FILE="$DEST/bmgraphic-$STAMP.tar.gz.gpg"
# Consistent copy of the live database, then a tar of the copy and the folders, streamed out.
docker exec bmgraphic-web node -e "require('better-sqlite3')('/data/bmgraphic.sqlite').backup('/data/tmp/sauvegarde.sqlite').then(()=>{})"
docker exec bmgraphic-web sh -c 'cd /data && d=""; for x in media devis uploads; do [ -d "$x" ] && d="$d $x"; done; tar -cz --transform="s,^tmp/sauvegarde.sqlite,bmgraphic.sqlite," tmp/sauvegarde.sqlite $d; rm -f tmp/sauvegarde.sqlite' \
  | gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-file "$PASSFILE" --symmetric --cipher-algo AES256 -o "$FILE"
gpg --batch --quiet --pinentry-mode loopback --passphrase-file "$PASSFILE" -d "$FILE" | tar tz >/dev/null   # archive readable?
echo "$(date -Is) sauvegarde locale : $FILE ($(du -h "$FILE" | cut -f1))"
find "$DEST" -name 'bmgraphic-*.tar.gz.gpg' -mtime +$KEEP_LOCAL_DAYS -delete

if [ -x "$RCLONE" ] && "$RCLONE" listremotes 2>/dev/null | grep -qx "${REMOTE%%:*}:"; then
  "$RCLONE" copy "$FILE" "$REMOTE/quotidien" --quiet
  # The first backup of each month is kept for good (invoices: 10 years).
  [ "$(date +%d)" = "01" ] && "$RCLONE" copy "$FILE" "$REMOTE/mensuel" --quiet
  "$RCLONE" delete "$REMOTE/quotidien" --min-age ${KEEP_REMOTE_DAYS}d --quiet || true
  echo "$(date -Is) copie Google Drive : OK"
else
  echo "$(date -Is) ATTENTION: rclone ou le compte \"${REMOTE%%:*}\" n'est pas configuré, sauvegarde gardée sur le serveur seulement"
  exit 2
fi
