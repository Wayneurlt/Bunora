# Putting Bunora on Vercel

Bunora deploys as **one Vercel project with two services**, configured in `vercel.json` at the root of the repository:

- **web** (`apps/web`, Nuxt): the pages people sign in to. Every path except `/api/*` goes here.
- **api** (`apps/api`, NestJS): the server and database logic. `/api/*` goes here, and the service sees the original path (for example `/api/health`).

Both services install from the repository root with `npm ci`. The api service builds the shared package and the API (`prisma generate` and `nest build`), then serves it through `apps/api/server.js`, which loads the compiled `dist/serverless.js`. Functions run in Frankfurt (`fra1`), next to the Neon database. Services are a Beta feature on Vercel, available on all plans.

> **Hobby plan:** Vercel's free Hobby plan is meant for personal, non-commercial use. It is fine for testing. Move to Pro before the business relies on it.

## Setting it up

1. Get the **Neon connection string** for the app:
   1. Open the Neon console and click **Connect**.
   2. Turn **Connection pooling** on. The host name then contains `-pooler`.
   3. Copy the full string. Keep it private: it contains the database password.
2. Go to <https://vercel.com/new>. Under **Import Git Repository**, find **Bunora** and click **Import**.
   - If it isn't listed, click **Adjust GitHub App Permissions** and give Vercel access to the repository.
3. **Project Name:** `bunora`.
4. **Root Directory:** leave it at the repository root (`./`). Vercel reads the two services from `vercel.json`.
5. Leave the framework and build settings alone; `vercel.json` sets them for each service.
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
- Functions run in **Frankfurt (fra1)**, set by `regions` in `vercel.json`. In the project, **Settings → Functions** should show Frankfurt.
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
