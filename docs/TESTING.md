# Testing & Demo Evidence

## 1. Automated API tests (Jest + Supertest)

```powershell
cd server
npm install
npm test
```

They use an in-memory MongoDB (downloaded automatically on first run, needs internet) and cover: register/login, duplicate phone, admin login, 12 seeded slots, booking validation, booking creates Booking + Payment, double-booking (409), **10 concurrent requests for one slot → exactly 1 succeeds**, cancel permissions (owner/admin only), refund on cancel, auto-expire, admin-only routes.

**Evidence to capture:** screenshot of the terminal showing `Tests: 14 passed`.

## 2. Postman

Import `postman/SmartParking.postman_collection.json`. Set the collection variable `baseUrl` to `http://localhost:5000` (or your Render URL). Run the collection with **Runner** in order. Each request has test scripts (status codes) and the token is saved automatically.
**Evidence:** screenshot of the Runner results (all green) + export the run as JSON.

## 3. Load / latency test

```powershell
cd server
$env:BASE_URL="http://localhost:5000"; $env:USERS="20"; npm run loadtest
```

Output goes to the terminal and `server/loadtest/results.json`. Run it for USERS = 10, 20, 50 and fill the table:

| Concurrent users | GET /slots p95 (ms) | Booking p95 (ms) | Contention: successes (must be 1) | Errors |
|---|---|---|---|---|
| 10 | | | | |
| 20 | | | | |
| 50 | | | | |

Note: the hosted Render free tier sleeps when idle and has a cold start, so report local numbers and hosted numbers separately and say which is which.
Note: the script creates test users and bookings. Run it on a local/test database, then use Admin → reset all slots.

## 4. Screenshots checklist (for the report)

- [ ] Home page
- [ ] Register + Login
- [ ] Live slot map (two browser tabs showing real-time update)
- [ ] Booking form → face verification demo → payment → QR ticket
- [ ] My Bookings (active / cancelled)
- [ ] Admin dashboard (stats, all bookings, reset)
- [ ] MongoDB Atlas / Compass: `users`, `slots`, `bookings`, `payments` collections and the Indexes tab
- [ ] Postman runner (all green)
- [ ] Jest output (all passed)
- [ ] Vercel deployment page + live URL: https://smart-parking-mern-bd.vercel.app
- [ ] Render dashboard + backend health URL: `https://<your-render-service>.onrender.com/api/health`
