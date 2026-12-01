# Line of Credit Manager

A small cross-platform app for managing a revolving line of credit. You log in
to an organization, record credits and debits, and the app accrues interest over
time, charts your balance, and tells you how healthy your utilization looks.
Records sync to a Node/Express + MySQL backend, and organizations with
coordinates are plotted on a map.

The same front end runs in a desktop browser and, through Apache Cordova, as an
Android app.

## Features

- **Password login** verified on the server against a bcrypt hash
- **Account info** — bank name, date opened, negative limit `p`, interest rates `x` (negative balance) and `y` (positive balance)
- **Credit / debit entry** with a full transaction history
- **Daily simple-interest accrual** from the last action to now, posted into the ledger as its own entry
- **Balance chart** drawn with the HTML Canvas API (no chart library)
- **Recommendations** — a green / yellow / amber / red signal based on how much of the line is used
- **Sync to server** — pushes settings and the whole ledger to MySQL, and
  logging in loads them back
- **Organizations map** — Leaflet + OpenStreetMap, with per-organization pins you can set

## Stack

| Layer | Tech |
| --- | --- |
| Front end | Vanilla JavaScript single-page app (hash router, no framework) |
| Charting | HTML5 Canvas |
| Maps | Leaflet 1.9.4 + OpenStreetMap tiles |
| Back end | Node.js + Express 5 |
| Database | MySQL (via `mysql2`) |
| Passwords | bcrypt |
| Mobile | Apache Cordova (Android) |

## Project layout

```
creditapp/            Cordova project
  config.xml
  package.json
  www/                the app itself — also what you open in a browser
    index.html
    app.js
    styles.css
server/               Node/Express API
  server.js
  schema.sql
  package.json
  .env.example
screenshots/          screenshots of the app (see below)
```

`creditapp/www/` is the single source of truth for the front end: Cordova copies
it into the Android build, and you can also open `index.html` from it directly
in a browser.

## Running it locally

**Requirements:** Node.js 18+, MySQL 8+. For the Android build you also need the
Android SDK, Java JDK 8, Gradle, and the Cordova CLI.

### 1. Create the database

```bash
mysql -u root -p < server/schema.sql
```

Windows PowerShell has no `<` input redirection, so use a pipe instead:

```powershell
Get-Content server\schema.sql | mysql -u root -p
```

`schema.sql` is safe to re-run. If the database already exists from an
earlier version of this project, note that any rows in `organizations`
still hold plaintext passwords; those accounts cannot log in once
passwords are hashed, so create a fresh organization.

### 2. Configure and start the API

```bash
cd server
cp .env.example .env     # then edit .env with your MySQL user and password
npm install
npm start
```

The API listens on `http://localhost:3000`. `.env` is git-ignored — keep your
real credentials there and never commit it.

### 3. Open the front end

Open `creditapp/www/index.html` in a browser, or serve the folder:

```bash
npx serve creditapp/www
```

On the login screen, type a password and click **Create new ID** to register a
new organization, then press **Enter** to log in with that ID and password.

### 4. Build the Android app (optional)

```bash
cd creditapp
cordova platform add android
cordova run android
```

## API

| Method | Route | Purpose |
| --- | --- | --- |
| `POST` | `/api/org` | Create an organization; body `{ password }`, returns `{ orgId }` |
| `POST` | `/api/org/:orgId/login` | Verify a password against the stored bcrypt hash |
| `POST` | `/api/org/:orgId/password` | Change the password; body `{ currentPassword, newPassword }` |
| `POST` | `/api/org/:orgId/records` | Replace the organization's settings and ledger |
| `GET` | `/api/org/:orgId` | Fetch one organization and its ledger |
| `GET` | `/api/orgs` | List all organizations for the map |
| `POST` | `/api/org/:orgId/location` | Set latitude / longitude |

## Screenshots

### In the browser

Account information for a seeded demo organization.

![Account page listing organization ID, bank, date opened, negative limit, both interest rates and the current balance](screenshots/desktop-account.png)

Four months of balance history drawn on a plain HTML canvas.

![Balance chart plotting the running balance from August to November](screenshots/desktop-graph.png)

Credit and debit entry, with accrued interest posted into the ledger as its own row.

![Transaction entry form above a history table interleaving credits, debits and accrued interest rows](screenshots/desktop-history.png)

Utilization is bucketed into a green / yellow / amber / red signal.

![Recommendations page showing a yellow signal for a balance under 50% of the limit](screenshots/desktop-recommendations.png)

Every organization with coordinates is pinned on a Leaflet map.

![Organizations map with five pins across Florida above a list of each organization's balance and coordinates](screenshots/desktop-map.png)

### On Android, via Cordova

| Installed | Menu | Account |
| --- | --- | --- |
| ![The app on the Android home screen](screenshots/android-installed.png) | ![The seven-item menu](screenshots/android-menu.png) | ![Account page on a phone](screenshots/android-account.png) |

All figures shown are fabricated demo data.

## Known limitations

This is a course project built to a specific assignment spec, not a production
banking app. Worth knowing before you reuse any of it:

- **No sessions or tokens.** Login is verified on the server, but the data
  routes don't require proof of that login — anything that can reach the API can
  read or write any organization's records. Real auth would need a session
  cookie or JWT on every route.
- **CORS is wide open** (`cors()` with no options), which is fine for a local
  demo and wrong for a deployed service.
- **Balances use floating-point math.** Real money should use a decimal type.
- **Sync replaces, it does not merge.** Pushing records deletes the stored
  ledger for that organization and re-inserts it, so two clients editing the
  same organization will overwrite each other.
- **Interest is simple, not compound,** and accrues in whole days.

## License

MIT — see [LICENSE](LICENSE).

Coursework project for CSC 4303, Palm Beach Atlantic University (Fall 2025).
