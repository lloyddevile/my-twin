#!/usr/bin/env bash
set -euo pipefail
cd "$HOME/mytwin"
host=mytwin.niskalastudio.my.id
site=/etc/nginx/sites-enabled/mytwin
config=deploy/mytwin.nginx.conf
envfile=data/service.env
test -s data/password.json
grep -q '^MYTWIN_ORIGIN=' "$envfile"
getent ahostsv4 "$host" | grep -F '103.153.148.61 ' >/dev/null
sudo -v
if sudo test -e "$site"; then
  sudo grep -qF "server_name $host;" "$site" || exit 1
fi
umask 077
tmp=$(mktemp -d)
trap 'rm -f "$tmp/http" "$tmp/full"; rmdir "$tmp"' EXIT
tr -d '\r' < "$config" > "$tmp/full"
sed '/^}$/q' "$tmp/full" > "$tmp/http"
activate() {
  sudo install -m 644 "$1" "$site"
  sudo nginx -t
  sudo systemctl reload nginx
}
if ! sudo test -s "/etc/letsencrypt/live/$host/fullchain.pem"; then
  activate "$tmp/http"
  sudo certbot certonly --webroot -w /var/www/html -d "$host" --keep-until-expiring
fi
activate "$tmp/full"
backup=$(mktemp data/service.env.XXXXXX)
cp "$envfile" "$backup"
sed -i "s|^MYTWIN_ORIGIN=.*|MYTWIN_ORIGIN=https://$host|" "$envfile"
systemctl --user restart mytwin
for i in {1..15}; do
  if curl -fsS --max-time 4 --resolve "$host:443:127.0.0.1" "https://$host/" 2>/dev/null | grep -q 'id="login"'; then
    echo "HTTPS MyTwin aktif: https://$host/"
    exit 0
  fi
  sleep 1
done
cp "$backup" "$envfile"
systemctl --user restart mytwin
echo 'Verifikasi gagal. Origin MyTwin dikembalikan.' >&2
exit 1
