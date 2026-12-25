# Maiyam Desk

Maiyam Desk is an offline Windows desktop app for E-Sevai and welfare service centers. It covers customers, family members, applications, reminders, receipts and a camp queue. All data stays on your own computer.

## Files (`dist/`)
- `MaiyamDesk-1.0.0-portable.exe` runs without installing. Your data is saved in a `MaiyamDesk-Data` folder next to the exe, so you can carry it on a pen drive.
- `MaiyamDesk-Setup-1.0.0.exe` is the normal installer. Your data is saved under `%APPDATA%\Maiyam Desk\data`.

## Shortcuts
| Key | Action |
|---|---|
| Ctrl+K or `/` | Search by mobile, name, card no, receipt or ack no |
| F2 | New customer |
| F3 | New application |
| F4 | Camp queue |
| Ctrl+Enter | Save the open form |
| Esc | Close the side panel |
| Alt+← | Go back |

## Features
- **Customers:** one record per mobile number. Each record holds the address, welfare card, bank details and staff-only notes.
- **Quick copy panel:** click a field to copy it, then paste it into the government portal.
- **Family members:** the current class goes up automatically every academic year (June).
- **Education claim reminders:** when a child reaches an eligible class, a reminder appears on its own. Gender is checked too.
- **Card renewal, service renewal, follow-up and Returned reminders:** each can be snoozed by 7 days or marked done.
- **Applications:**
  - Service, category, fee, ack no and 7 statuses.
  - The full change history is recorded automatically.
  - Filter by Today, Week, Month, Year or a custom date range.
  - Export to CSV.
- **Receipts:**
  - A5 or A4, with your center's name and logo. You can hide the fee.
  - Print, PDF or WhatsApp.
  - Bulk printing puts 2 receipts on one A4 sheet.
- **Camp queue:**
  - The front counter adds applications to the queue.
  - The processing desk works through them one by one: enter the ack no and press Enter to move to the next.
  - Shows a daily camp report.
- **Enquiries:** shows suggestions when the person is already a customer, and converts the enquiry to an application in one click.
- **Eligibility checker:**
  - Checks card status, age, and each child's class and gender against the rules.
  - Includes a quick check that needs no saved customer.
- **Portals & links:** passwords are encrypted with Windows DPAPI (safeStorage). The clipboard is cleared 30 seconds after you copy a password.
- **Cash book:** application fees are added as income automatically. Expenses are entered by hand.
- **Reports:** monthly totals by day, service, status and staff.
- **Settings:**
  - Services and fees, categories, staff, and claim rules.
  - Backup export and restore. An automatic daily backup keeps the last 14 days.

> ⚠ The education claim rules are example values that you can edit. Check them against the current official welfare board rules and update them in Settings.

## Development
```
npm install
npm start      # run the app
npm run dist   # build portable + installer exe into dist/
```
