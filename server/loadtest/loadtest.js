/**
 * Simple load / latency test (no extra dependencies, needs Node 18+).
 *
 * Usage (PowerShell):
 *   $env:BASE_URL="http://localhost:5000"; $env:USERS="20"; node loadtest/loadtest.js
 *
 * What it does:
 *   1. Registers USERS fake users (concurrently).
 *   2. All users call GET /api/slots at the same time (read latency).
 *   3. All users try to book the SAME slot at the same time (contention:
 *      exactly 1 must succeed, the rest get 409).
 *   4. Each user then books a different free slot (write latency).
 *   5. Prints p50 / p95 / p99 / max latency and writes loadtest/results.json.
 *
 * NOTE: this creates test users/bookings in whatever database BASE_URL points to.
 * Run it against LOCAL or a throw-away database, then use the admin "reset all" button.
 */
const fs = require("fs");
const path = require("path");

const BASE = process.env.BASE_URL || "http://localhost:5000";
const USERS = Number(process.env.USERS || 20);
const RUN = Date.now().toString().slice(-6);

const pct = (arr, p) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)] * 10) / 10;
};
const summary = (arr) => ({
  count: arr.length,
  p50_ms: pct(arr, 50),
  p95_ms: pct(arr, 95),
  p99_ms: pct(arr, 99),
  max_ms: pct(arr, 100),
});

async function timed(fn) {
  const t = performance.now();
  const res = await fn();
  return { ms: performance.now() - t, res };
}

const post = (url, body, token) =>
  fetch(BASE + url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
    body: JSON.stringify(body),
  });

const bookingBody = (slotId) => ({
  slotId,
  vehicleNumber: "LOAD-" + RUN,
  vehicleType: "car",
  ownerName: "Load Test",
  phone: "01800000000",
  faceVerified: true,
  durationHours: 1,
  paymentMethod: "cash",
  transactionId: "",
});

(async () => {
  console.log(`Target: ${BASE} | concurrent users: ${USERS}`);

  const health = await fetch(BASE + "/api/health").catch(() => null);
  if (!health || !health.ok) {
    console.error("Server not reachable at", BASE);
    process.exit(1);
  }

  // 1. register
  const reg = await Promise.all(
    Array.from({ length: USERS }, (_, i) =>
      timed(async () => {
        const r = await post("/api/auth/register", {
          fullName: `Load User ${i}`,
          phone: `019${RUN}${String(i).padStart(2, "0")}`,
          password: "load1234",
        });
        return r.json();
      })
    )
  );
  const tokens = reg.map((x) => x.res.token).filter(Boolean);
  console.log(`Registered ${tokens.length}/${USERS} users`);

  // 2. concurrent reads
  const reads = await Promise.all(tokens.map(() => timed(() => fetch(BASE + "/api/slots").then((r) => r.json()))));
  const slots = reads[0].res;
  const free = slots.filter((s) => s.status === "empty").map((s) => s.slotId);
  if (free.length < 2) {
    console.error("Need at least 2 free slots. Reset slots from the admin panel first.");
    process.exit(1);
  }

  // 3. contention on a single slot
  const target = free[0];
  const contention = await Promise.all(
    tokens.map((t) => timed(async () => (await post("/api/bookings", bookingBody(target), t)).status))
  );
  const ok = contention.filter((c) => c.res === 201).length;
  const conflict = contention.filter((c) => c.res === 409 || c.res === 400).length;
  console.log(`Contention on ${target}: ${ok} success, ${conflict} rejected (expected 1 success)`);

  // 4. one booking per user on distinct free slots
  const remaining = free.slice(1);
  const distinct = await Promise.all(
    tokens.slice(0, remaining.length).map((t, i) =>
      timed(async () => (await post("/api/bookings", bookingBody(remaining[i]), t)).status)
    )
  );

  const result = {
    target: BASE,
    concurrentUsers: tokens.length,
    ranAt: new Date().toISOString(),
    readSlots: summary(reads.map((r) => r.ms)),
    contention: { slot: target, success: ok, rejected: conflict, latency: summary(contention.map((c) => c.ms)) },
    distinctBookings: {
      success: distinct.filter((d) => d.res === 201).length,
      attempted: distinct.length,
      latency: summary(distinct.map((d) => d.ms)),
    },
  };
  console.log(JSON.stringify(result, null, 2));
  fs.writeFileSync(path.join(__dirname, "results.json"), JSON.stringify(result, null, 2));
  console.log("Saved loadtest/results.json");
})();
