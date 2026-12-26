# Maiyam Desk — Website edition

This is the website edition of Maiyam Desk, with three login portals: **Admin**, **Manager** and **Employee**.

## Demo / prototype (no database needed)
Open `/demo` (for example https://sevaflowweb.netlify.app/demo). It runs completely in the browser, with sample data and these demo logins:

| Portal | Username | Password |
|---|---|---|
| Admin | `admin` | `admin123` |
| Manager | `manager` | `manager123` |
| Employee | `employee` | `employee123` |

Demo data is saved only in that browser (localStorage). Use **Reset demo data** to start fresh and **Exit demo** to go back to the real login. These demo accounts don't exist on the real server.

## Start
Double-click `Start-Maiyam-Website.bat`. It opens the website to other PCs on the same LAN/Wi-Fi, and the black window shows the address they should use (for example http://172.28.x.x:3000). To keep it on this PC only, use `Start-Maiyam-Website-ThisPC-Only.bat`.

Or run it manually:
```
npm install
npm start
```
Then open http://localhost:3000.

- **First visit:** create the Admin account (one time only). There is no default password.
- `/admin`, `/manager` and `/employee` open each portal's login page. If you log in at the wrong portal, it is refused.

## Who can create whom
| Role | Can create | Can do |
|---|---|---|
| Admin | Manager, Employee | Everything: Settings, Backup/Restore, Users |
| Manager | Employee | Daily work, Cash Book, Reports, delete records, manage Employees |
| Employee | — | Customers, Applications, Camp Queue, Reminders, Enquiries, Eligibility. No deletes; portal passwords stay hidden |

All of these rules are also enforced on the server, so hiding a button is not the only protection.
- Admin and Manager can reset a password or deactivate an account. That user is logged out immediately.
- Everyone can change their own password from the sidebar (click your name).

## Data
- Data is stored in `data/maiyam.db` (SQLite). A backup copy is made automatically every day in `data/backups/`, and the last 14 days are kept.
- Portal passwords are encrypted with AES-256-GCM. The key is in `data/secret.key`. **Do not lose or share this file.** Without it, saved portal passwords cannot be opened.
- To move from the desktop app: in the desktop app, use Settings → Backup export. Then, in the website, log in as Admin and use Settings → Restore.

## Settings (environment variables)
| Variable | Default | Use |
|---|---|---|
| `PORT` | 3000 | Port number |
| `HOST` | 127.0.0.1 | `0.0.0.0` makes it reachable from other PCs on the same Wi-Fi/LAN |
| `DATA_DIR` | `./data` | Where the database is stored |
| `COOKIE_SECURE` | — | Set to `1` when serving over HTTPS |
| `TRUST_PROXY` | — | Set to `1` when running behind nginx or Cloudflare |
| `SECRET_KEY` | — | Use this instead of `secret.key` (good for cloud hosting) |

To put it on the internet you must use HTTPS. Run it behind a reverse proxy or tunnel and set `COOKIE_SECURE=1` and `TRUST_PROXY=1`.

## Run on the internet (Netlify + Firebase)
`netlify.toml` (repo root) sets this up: pages are served from `web/public`, `/api/*` runs as a Netlify Function
(`web/netlify/functions/api.js`), and data is stored in **Firebase Cloud Firestore**.
The browser never talks to Firebase directly. Only the server function does, using a service-account key.

**1. Firebase**
1. https://console.firebase.google.com → **Create a project** (Google Analytics is not needed).
2. **Build → Firestore Database → Create database** → choose **Production mode** and a nearby location (e.g. `asia-south1` Mumbai).
   Production mode blocks direct browser access, which is what we want.
3. **Project settings (gear) → Service accounts → Generate new private key**. A `.json` file downloads.
   Keep it private: it gives full access to the database. Never put it in GitHub.

**2. Netlify → Project configuration → Environment variables** (scope: Functions)
- `FIREBASE_SERVICE_ACCOUNT`: paste the **whole content** of that .json file.
- `SECRET_KEY`: a long random text (encrypts saved portal passwords; never change or lose it). PowerShell:
  `[Convert]::ToBase64String((1..32 | % { Get-Random -Max 256 }))`
- `SETUP_CODE`: a secret code only you know, needed once to create the first Admin.

**3. Deploys → Trigger deploy.** Open `https://<your-project>.netlify.app` and create the Admin with the setup code.
`/api/setup-status` shows `"db":"firestore"` when everything is connected.

Notes:
- Every push to GitHub redeploys automatically.
- Firebase's free (Spark) plan allows about 50,000 document reads a day. Opening the app reads every record once,
  and after that only changes are read (open tabs check every 20 s, paused while hidden). A large center may need the pay-as-you-go (Blaze) plan.
- A Firestore document can be at most 1 MB, so keep attached photos small.
- A Netlify Function request can be at most about 6 MB, so restore very large backups on the local version instead.
- Without Firebase settings the same code uses Postgres if `NETLIFY_DATABASE_URL`/`DATABASE_URL` is set, otherwise SQLite on your PC/LAN (`Start-Maiyam-Website.bat`).
