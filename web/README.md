# Maiyam Desk — Website edition

This is the website edition of Maiyam Desk, with three login portals: **Admin**, **Manager** and **Employee**.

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

## Run on the internet (Netlify)
`netlify.toml` (repo root) sets this up: the pages are served from `web/public`, `/api/*` runs as a Netlify Function
(`web/netlify/functions/api.js`), and data is stored in **Netlify DB (Postgres)**. Netlify has no permanent disk, so SQLite is not used there.

1. https://app.netlify.com → **Add new project → Import an existing project → GitHub** → pick this repo. The build settings come from `netlify.toml`, so leave them as they are.
2. **Add the database:** in the project, open **Extensions → Neon (Netlify DB)** and connect it (or run `npx netlify db init`). This sets `NETLIFY_DATABASE_URL` automatically.
   **Claim the database** to a free Neon account when Netlify asks. An unclaimed database is deleted after 7 days.
3. **Project configuration → Environment variables**, add:
   - `SECRET_KEY`: a long random text (it encrypts saved portal passwords; never change or lose it). To make one in PowerShell:
     `[Convert]::ToBase64String((1..32 | % { Get-Random -Max 256 }))`
   - `SETUP_CODE`: a secret code only you know, needed once to create the first Admin.
4. **Deploys → Trigger deploy**. Open `https://<your-project>.netlify.app` and create the Admin using the setup code.

Notes:
- Every push to GitHub redeploys automatically.
- Open tabs check for changes every 20 seconds (paused while the tab is hidden). Each check is one Function call, so very heavy use can go past Netlify's free limits.
- A Netlify Function request can be at most about 6 MB, so restoring a very large backup file may fail there. If it does, restore on the local version and copy the data across.
- The same code still runs on your PC/LAN with SQLite (`Start-Maiyam-Website.bat`). Data in the two places is separate.
