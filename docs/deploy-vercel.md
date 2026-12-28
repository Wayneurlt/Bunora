# Putting Bunora on Vercel

Bunora deploys as **one Vercel project** with its root in `apps/web`. A single build produces two parts:

- **The website** (Nuxt): the pages people sign in to.
- **The API** (NestJS): one Vercel function in Frankfurt, next to the Neon database. Every `/api/*` request goes straight to it.

`npm run build:vercel` produces both. It builds the shared package, the API and the website, then runs `scripts/vercel-api-function.mjs`. That script adds the API function to the website's Vercel output.

> **Hobby plan:** Vercel's free Hobby plan is meant for personal, non-commercial use. It is fine for testing. Move to Pro before the business relies on it.

## Setting it up

1. Get the **Neon connection string** for the app:
   1. Open the Neon console and click **Connect**.
   2. Turn **Connection pooling** on. The host name then contains `-pooler`.
   3. Copy the full string. Keep it private: it contains the database password.
2. Go to <https://vercel.com/new>. Under **Import Git Repository**, find **Bunora** and click **Import**.
   - If it isn't listed, click **Adjust GitHub App Permissions** and give Vercel access to the repository.
3. **Project Name:** `bunora`.
4. **Root Directory:** click **Edit**, choose `apps/web`, then click **Continue**.
5. **Framework Preset:** Nuxt.js. Leave the build settings alone; `apps/web/vercel.json` sets them.
6. Under **Environment Variables**, add these:

   | Name | Value |
   |---|---|
   | `DATABASE_URL` | the pooled Neon connection string |
   | `NODE_ENV` | `production` |
   | `COOKIE_SECURE` | `true` |

7. Click **Deploy**. When it finishes, open the address shown under **Domains** and sign in.

### File storage for logos

Vercel functions don't keep files, so uploads go to Vercel Blob:

1. In the project, open **Storage**, click **Create Database**, then choose **Blob**.
2. If you are asked for a region, choose **Frankfurt**.
3. Connect the store to the project. This adds `BLOB_READ_WRITE_TOKEN`.
4. Redeploy: open **Deployments**, click **⋯** on the latest deployment, then **Redeploy**.

Until Blob is connected, uploading a logo shows "File uploads are not set up on this server yet". Everything else works.

## Checks

- `https://<your address>/api/health` shows `{"status":"ok", …}`.
- The API function runs in **Frankfurt (fra1)**, set in `apps/web/vercel.json` and in the function's own config.
- After changing an environment variable, redeploy. Settings only take effect on a new deployment.

## Updates

Every push to `main` builds and deploys automatically.

### Database changes

If an update adds a database migration (a new folder in `apps/api/prisma/migrations`), apply it to Neon **before** the new code goes live.

Run this on your computer, with `apps/api/.env` pointing at Neon:

```sh
npm run db:deploy -w @bunora/api
```

Use Neon's direct connection string (pooling off) for migrations.

The Neon database already has every migration up to `20261228120000_cash_counts`.

## Notes

- The first request after a quiet period can take a few seconds while the function starts.
- Sign-in cookies are first-party and Secure: the website and the API share one address.
- Secrets live only in Vercel's environment variables: `DATABASE_URL` and the Blob token. Never commit them to the repository.
- For local development the website still proxies `/api` to the API on port 3001 (`server/routes/api`). `PROXY_SECRET` and `NUXT_API_PROXY_SECRET` are only needed if the API is ever hosted separately again.
