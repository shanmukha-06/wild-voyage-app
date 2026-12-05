# Wild Voyage (full-stack)

Eco-tourism travel planner: accounts, saved trips, budget estimates,
emergency contacts, and nearby places.

## Stack
- **Frontend:** HTML, CSS and vanilla JavaScript (`public/`)
- **Backend:** Node.js with Express (`server.js`, `src/routes.js`)
- **Database:** SQLite through better-sqlite3 (`data/wildvoyage.db`, created automatically)
- **Auth:** bcrypt password hashes and JWT bearer tokens (7-day expiry)

## Run it locally
1. Install Node.js 18 or newer (LTS recommended).
2. In this folder:
   ```bash
   npm install
   cp .env.example .env          # then edit JWT_SECRET to a long random string
   npm start
   ```
3. Open http://localhost:3000
4. Sign in with the demo account `wildvoyage` / `Voyage@2026`, or create an account.

Set the variables from `.env` in your shell before `npm start`, or use a tool such as
`node --env-file=.env server.js` (Node 20.6+).

## API
| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | /api/places | no | Destinations and origin cities |
| POST | /api/auth/register | no | Create an account |
| POST | /api/auth/login | no | Sign in, returns a token |
| GET | /api/auth/me | yes | Current user |
| GET | /api/contacts | yes | List emergency contacts |
| POST | /api/contacts | yes | Add a contact |
| DELETE | /api/contacts/:id | yes | Remove a contact |
| GET | /api/trip | yes | Saved route and checklist |
| PUT | /api/trip | yes | Save route, days, travellers, budget, mode |
| PUT | /api/checklist/:item | yes | Tick or untick an item |
| POST | /api/estimate | no | Budget, transport modes and tips for a trip |

## Deploying publicly on Render
This project includes a `render.yaml` Blueprint for a Node web service. It configures
the app to use Node 22, sets production mode, generates a `JWT_SECRET`, and mounts a
persistent disk at `data/` for the SQLite database.

1. Push the contents of this project folder to a GitHub repository. Do not commit `.env`
   or the local database; both are excluded by `.gitignore`.
2. In Render, choose **New → Blueprint**, connect that repository, and apply the
   `render.yaml` configuration.
3. Review Render's current pricing before applying: this configuration uses a paid
   web-service plan because SQLite needs persistent storage.
4. Once deployment succeeds, open the public `onrender.com` URL shown in the Render
   dashboard and create an account. The local demo account is deliberately disabled in
   production so visitors cannot share a known login.

The workspace is not currently connected to a GitHub repository, so it must be pushed
to GitHub before Render can deploy it. Keep the service to one instance while using
SQLite; use a shared database and shared rate-limit store before scaling horizontally.

## Limits to know about
- Estimates use fixed rates and straight-line distance. They are not live prices.
- Destination, permit and season data is general guidance. Confirm with official sources.
- Map links open Google Maps in a new tab. The app does not call a maps API.
- Sign-in attempts are rate-limited to 10 failed attempts per IP per 15 minutes.
