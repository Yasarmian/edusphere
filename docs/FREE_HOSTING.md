# Free hosting for a test site (Render + Vercel + Neon)

This puts EduSphere online for **testing and demos** at no cost, without your own computer:

| Part | Runs on | Free plan limits that matter |
|---|---|---|
| Database (PostgreSQL) | **Neon** | 1 GB storage per project (the demo data uses about 50 MB); pauses when idle and wakes in under a second |
| API (NestJS) | **Render** | 512 MB, sleeps after 15 minutes without visitors, the first visit afterwards waits about a minute; the disk is wiped on every restart |
| Website and dashboard (Next.js) | **Vercel** | Hobby plan, for non-commercial use |

It is **not for real school use**: free services sleep, files uploaded through the dashboard (photos, documents) are lost when Render restarts, and nothing is backed up. Use a VPS for the real site (see [DEPLOYMENT.md](DEPLOYMENT.md)).

The repository contains everything the services need: `render.yaml` (API), `apps/website/vercel.json` and `apps/dashboard/vercel.json`. No secret is stored in the repository. Render generates the secret keys itself.

## Before you start

The code must be in a GitHub repository (it can be private). All three services can be signed in with your GitHub account.

## 1. Database: Neon

1. Open **neon.com**, choose **Sign up** and sign in with GitHub.
2. Create a project: name `edusphere`, the newest PostgreSQL version offered, region **AWS Asia Pacific (Singapore)**.
3. On the project dashboard click **Connect** and copy the **connection string** (it starts with `postgresql://` and contains the database password). Keep it private: you paste it into Render in step 3, nowhere else.

## 2. Website and dashboard: Vercel (first deploy)

1. Open **vercel.com**, choose **Sign up**, pick **Hobby** and continue with GitHub.
2. **Add New → Project**, then import your EduSphere repository (allow Vercel to see it if asked).
3. Set **Project Name** to, for example, `madyanpsc-website`, click **Edit** next to **Root Directory** and choose `apps/website`. Click **Deploy**.
4. Repeat for the dashboard: Project Name `madyanpsc-dashboard`, Root Directory `apps/dashboard`, **Deploy**.
5. Write down both addresses (Project → **Domains**), for example `https://madyanpsc-website.vercel.app` and `https://madyanpsc-dashboard.vercel.app`.

These first deploys work but cannot reach the API yet. Step 4 connects them.

## 3. API: Render

1. Open **render.com**, sign up with GitHub.
2. **New → Blueprint**, connect your EduSphere repository. Render reads `render.yaml` and asks for these values:

   | Name | Value |
   |---|---|
   | `DATABASE_URL` | the Neon connection string |
   | `DEMO_PASSWORD` | a password you choose for **all** demo sign-ins: at least 10 characters with upper-case, lower-case letters and a digit |
   | `NEXT_PUBLIC_WEBSITE_URL` | the website address |
   | `NEXT_PUBLIC_DASHBOARD_URL` | the dashboard address |
   | `API_PUBLIC_URL` | the website address again (pictures and files are served through it) |
   | `CORS_ORIGINS` | both addresses separated by a comma, no spaces |

3. Click **Apply**. The first build takes about 10 minutes: it compiles the API, creates the tables in Neon and loads the demo data. Later builds skip the demo data.
4. When the service shows **Live**, note its address (for example `https://edusphere-api.onrender.com`) and open `<that address>/health`: it should show `"status":"ok"`.

## 4. Connect the website and dashboard to the API

In Vercel, for **both** projects: **Settings → Environment Variables**, add:

| Name | Value |
|---|---|
| `INTERNAL_API_URL` | the Render address followed by `/api/v1`, for example `https://edusphere-api.onrender.com/api/v1` |
| `NEXT_PUBLIC_WEBSITE_URL` | the website address |
| `NEXT_PUBLIC_DASHBOARD_URL` | the dashboard address |

Then open **Deployments**, click **⋯** on the newest one and choose **Redeploy**. The addresses are built into the pages, so this redeploy is needed after any change to them.

## 5. Use it

- Open the website address and share it.
- Sign in through **Staff / Student / Parent login** with one of these usernames and the `DEMO_PASSWORD` you chose:

  | Who | Username |
  |---|---|
  | Super admin | `superadmin` |
  | Principal, director | `principal`, `director` |
  | Accountant, librarian, admissions, exams, HR, reception, website manager | `accountant`, `librarian`, `admissions`, `exams`, `hr`, `reception`, `webmanager` |
  | Second campus: admin, accounts, reception | `fsd-admin`, `fsd-accounts`, `fsd-reception` |
  | Teacher | `emp-0023` |
  | Student | `sch-2026-0001` |
  | Parent | the parent's phone number: as super admin, open Students → the student `sch-2026-0001` → Guardians |

  Give visitors a teacher, principal or parent account, not `superadmin`.
- After 15 quiet minutes the API sleeps. Before a demo, open `<Render address>/health` once and wait until it answers (up to a minute).

## Updating

Push changes to the GitHub repository: Render and Vercel rebuild automatically.

## Problems

| Symptom | Fix |
|---|---|
| Render build fails with `Invalid environment configuration` | One of the values in step 3 is missing or `DATABASE_URL` is not a full `postgresql://` address. Fix it under the service → **Environment**, then **Manual Deploy**. |
| Render build fails with `DEMO_PASSWORD must be …` | Choose a longer password with upper-case, lower-case letters and a digit. |
| Website shows no content / "Sign in" buttons go to localhost | Step 4 is missing, or the projects were not redeployed after adding the values. |
| First page after a pause shows an error | The API was asleep. Wait a minute and refresh. |
| Pictures you uploaded have disappeared | Render's free disk is wiped on restarts. Expected on the free plan. |
| Neon says the storage limit is reached | Delete and recreate the Neon project, update `DATABASE_URL` in Render, then **Manual Deploy** (the demo data loads again). |
