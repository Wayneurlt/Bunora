# Putting Bunora on Vercel

Bunora runs as two Vercel projects built from the same GitHub repository:

| Project | Folder | What it is |
|---|---|---|
| **bunora-api** | `apps/api` | The server and database logic (NestJS), running as a Vercel function in Frankfurt, next to the Neon database. |
| **bunora** | `apps/web` | The website people sign in to (Nuxt). It passes every `/api` request on to bunora-api. |

Create the API first, because the website needs its address.

> **Hobby plan:** Vercel's free Hobby plan is meant for personal, non-commercial use. It is fine for testing. Move to Pro before the business relies on it.

## Before you start

1. The latest code must be on GitHub (`main` branch of `Wayneurlt/Bunora`).
2. Make up one **proxy secret**: a random string of at least 32 letters and numbers, for example from a password generator. Keep it handy: both projects need exactly the same value.
3. Get the **Neon connection string** for the app:
   1. Open the Neon console.
   2. Open your project and click **Connect**.
   3. Turn **Connection pooling** on. The host name then contains `-pooler`.
   4. Copy the full string, which starts with `postgresql://`.
   5. Keep it private: it contains the database password.

## 1. Create the API project

1. Go to <https://vercel.com/new>.
2. Under **Import Git Repository**, find **Bunora** and click **Import**.
   - If it isn't listed, click **Adjust GitHub App Permissions** and give Vercel access to the repository.
3. **Project Name:** `bunora-api`.
4. **Root Directory:** click **Edit**, choose `apps/api`, then click **Continue**.
5. **Framework Preset:** leave it. The repository's `vercel.json` sets it to *Other*.
6. **Build and Output Settings:** leave them. `vercel.json` sets the install and build commands.
7. Open **Environment Variables** and add these:

   | Name | Value |
   |---|---|
   | `DATABASE_URL` | the pooled Neon connection string |
   | `NODE_ENV` | `production` |
   | `COOKIE_SECURE` | `true` |
   | `PROXY_SECRET` | your proxy secret |

8. Click **Deploy** and wait for "Congratulations" (about 2–4 minutes).
9. Click **Continue to Dashboard**.
10. Under **Domains**, note the address, for example `bunora-api.vercel.app`. Yours may have a different ending.
11. Check that it works: open `https://<that address>/api/health`. You should see `{"status":"ok", …}`.

### Add file storage for logos

Vercel functions don't keep files, so uploads go to Vercel Blob:

1. In the **bunora-api** project, open the **Storage** tab.
2. Click **Create Database**, choose **Blob**, then click **Continue**.
3. Name it `bunora-uploads`. If you are asked for a region, choose **Frankfurt**. Click **Create**.
4. Connect it to the **bunora-api** project for all environments. This adds `BLOB_READ_WRITE_TOKEN` for you.
5. Make the API pick up the new setting:
   1. Open **Deployments**.
   2. On the top deployment, click the **⋯** menu, then **Redeploy**.

Until Blob is connected, uploading a logo shows "File uploads are not set up on this server yet". Everything else works.

## 2. Create the website project

1. Go to <https://vercel.com/new> again and **Import** the same **Bunora** repository.
2. **Project Name:** `bunora`. This gives the address `bunora.vercel.app`, if that name is free.
3. **Root Directory:** click **Edit**, choose `apps/web`, then click **Continue**.
4. **Framework Preset:** **Nuxt.js** (detected automatically).
5. Open **Environment Variables** and add these:

   | Name | Value |
   |---|---|
   | `NUXT_API_URL` | `https://<the API address from step 1>`, with no `/api` and no slash at the end |
   | `NUXT_API_PROXY_SECRET` | the same proxy secret as the API |

6. Click **Deploy**.
7. When it finishes, open the website address and sign in.

## Checks

- **Region:** in each project, open **Settings → Functions**. **Function Region** should be **Frankfurt (fra1)**; `vercel.json` sets it.
- **Production address:** use the API's production address (the one under **Domains**) for `NUXT_API_URL`. Preview addresses, the long ones with random letters, are protected by Vercel login and won't work for it.
- **Changing a setting:** after changing an environment variable in Vercel, redeploy that project (**Deployments → ⋯ → Redeploy**). Settings only take effect on a new deployment.

## Updates

Every push to `main` builds and deploys both projects automatically.

### Database changes

If an update adds a database migration (a new folder in `apps/api/prisma/migrations`), apply it to Neon **before** the new code goes live.

Run this on your computer, with `apps/api/.env` pointing at Neon:

```sh
npm run db:deploy -w @bunora/api
```

For migrations, use Neon's direct connection string (pooling off). The pooled one is for the running app.

The Neon database already has every migration up to `20261228120000_cash_counts`.

## Notes

- The first request after a quiet period can take a few seconds while the function starts.
- Sign-in cookies are first-party and Secure: the browser only ever talks to the website, and the website forwards `/api` to the API.
- Secrets live only in Vercel's environment variables. The values are `DATABASE_URL`, the proxy secret and the Blob token. Never commit them to the repository.
