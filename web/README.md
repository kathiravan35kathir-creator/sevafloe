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

## Run on the internet (Render, always on)
`render.yaml` at the repo root sets everything up:
1. https://dashboard.render.com → **New → Blueprint** → connect this GitHub repo.
2. When it asks for **SETUP_CODE**, type a secret code only you know. You need it once, to create the first Admin.
3. Deploy. Then open the `https://….onrender.com` link and create the Admin using that code.

Uses the Starter plan + a 1 GB disk (needed so data survives restarts). `SECRET_KEY` is generated automatically, so don't change it later or saved portal passwords can't be decrypted.
