# Bunora on the Contabo server

Bunora runs at **https://bunoraerp.com** in two Docker containers in `/srv/bunora`. The
database stays on Neon. The server also hosts two other products, which Bunora must never disturb:

| Product | Folder | Notes |
|---|---|---|
| Book store (moreseenpublishers.com) | `/root/book_store` | Its nginx owns ports 80/443 and serves every site. |
| EndeshaPay | `/srv/bodamanager` | Plugged into the book store's nginx the same way as Bunora. |

## Layout on the server

```
/srv/bunora/
  app/                 code, unpacked from git (replaced on each deploy)
  api.env              DATABASE_URL, PROXY_SECRET            (secret, chmod 600)
  web.env              NUXT_API_PROXY_SECRET (same value)    (secret, chmod 600)
  uploads/             business logos
  certbot/conf, www    Let's Encrypt files for bunoraerp.com only
  renew-certs.sh       renews the certificate, then reloads the shared nginx (cron, daily)
```

- `bunora-web` (Nuxt, port 3000) is on the `bunora-edge` Docker network, which the shared nginx
  joins. It forwards `/api` to `bunora-api` (port 3001) on a private network.
- `deploy/contabo/nginx/bunora.conf` is mounted into the shared nginx as
  `/etc/nginx/conf.d/bunora.conf` by `/root/book_store/docker-compose.override.yml`, together
  with `/srv/bunora/certbot/conf` → `/etc/bunora-letsencrypt` and
  `/srv/bunora/certbot/www` → `/var/www/bunora-certbot`.

## Deploying a new version

From a machine with the repository and SSH access:

```sh
git archive --format=tar HEAD | ssh root@SERVER 'rm -rf /srv/bunora/app.new && mkdir /srv/bunora/app.new && tar -x -C /srv/bunora/app.new && rm -rf /srv/bunora/app && mv /srv/bunora/app.new /srv/bunora/app'
ssh root@SERVER 'cd /srv/bunora/app && docker compose -f deploy/contabo/docker-compose.yml build && docker compose -f deploy/contabo/docker-compose.yml run --rm api npx prisma migrate deploy && docker compose -f deploy/contabo/docker-compose.yml up -d'
```

Changing `bunora.conf`: copy it to `/srv/bunora/nginx/bunora.conf`, then
`docker exec book_store-nginx-1 nginx -t && docker exec book_store-nginx-1 nginx -s reload`.
Never reload when `nginx -t` fails: the other sites share this nginx.
