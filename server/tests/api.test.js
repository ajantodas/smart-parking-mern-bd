const request = require("supertest");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.JWT_SECRET = "test-secret";
process.env.ADMIN_USERNAME = "admin";
process.env.ADMIN_PASSWORD = "admin123";

const { app, seedSlots, autoExpireBookings } = require("../server");
const Slot = require("../models/Slot");
const Booking = require("../models/Booking");
const Payment = require("../models/Payment");

let mongod;
let userToken, otherToken, adminToken;

const bookingBody = (slotId, extra = {}) => ({
  slotId,
  vehicleNumber: "DHAKA-METRO-1234",
  vehicleType: "car",
  ownerName: "Test User",
  phone: "01700000000",
  faceVerified: true,
  durationHours: 2,
  paymentMethod: "bkash",
  transactionId: "TX123",
  ...extra,
});

const register = async (phone) => {
  const r = await request(app)
    .post("/api/auth/register")
    .send({ fullName: "T " + phone, phone, password: "pass1234" });
  return r.body.token;
};

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  await Promise.all([Slot.init(), Booking.init(), Payment.init()]); // build indexes
  await seedSlots();
  userToken = await register("01711111111");
  otherToken = await register("01722222222");
  const a = await request(app)
    .post("/api/auth/admin-login")
    .send({ username: "admin", password: "admin123" });
  adminToken = a.body.token;
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

describe("Auth", () => {
  test("register rejects duplicate phone", async () => {
    const r = await request(app)
      .post("/api/auth/register")
      .send({ fullName: "Dup", phone: "01711111111", password: "x" });
    expect(r.status).toBe(400);
  });

  test("login works and wrong password fails", async () => {
    const ok = await request(app)
      .post("/api/auth/login")
      .send({ phone: "01711111111", password: "pass1234" });
    expect(ok.status).toBe(200);
    expect(ok.body.token).toBeTruthy();
    const bad = await request(app)
      .post("/api/auth/login")
      .send({ phone: "01711111111", password: "wrong" });
    expect(bad.status).toBe(400);
  });

  test("wrong admin credentials rejected", async () => {
    const r = await request(app)
      .post("/api/auth/admin-login")
      .send({ username: "admin", password: "nope" });
    expect(r.status).toBe(401);
  });
});

describe("Slots", () => {
  test("12 slots are seeded (A1-C4)", async () => {
    const r = await request(app).get("/api/slots");
    expect(r.status).toBe(200);
    expect(r.body).toHaveLength(12);
  });
});

describe("Bookings", () => {
  test("booking requires login", async () => {
    const r = await request(app).post("/api/bookings").send(bookingBody("A1"));
    expect(r.status).toBe(401);
  });

  test("rejects invalid duration", async () => {
    const r = await request(app)
      .post("/api/bookings")
      .set("Authorization", `Bearer ${userToken}`)
      .send(bookingBody("A1", { durationHours: 99 }));
    expect(r.status).toBe(400);
  });

  test("successful booking creates Booking + Payment and marks slot booked", async () => {
    const r = await request(app)
      .post("/api/bookings")
      .set("Authorization", `Bearer ${userToken}`)
      .send(bookingBody("A1"));
    expect(r.status).toBe(201);
    expect(r.body.booking.total).toBe(100); // 50 tk x 2h
    const slot = await Slot.findOne({ slotId: "A1" });
    expect(slot.status).toBe("booked");
    const pay = await Payment.findOne({ booking: r.body.booking._id });
    expect(pay.amount).toBe(100);
    expect(pay.status).toBe("success");
  });

  test("booking an already-booked slot returns 409", async () => {
    const r = await request(app)
      .post("/api/bookings")
      .set("Authorization", `Bearer ${otherToken}`)
      .send(bookingBody("A1"));
    expect(r.status).toBe(409);
  });

  test("10 concurrent requests for the same slot -> exactly one succeeds", async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        request(app)
          .post("/api/bookings")
          .set("Authorization", `Bearer ${otherToken}`)
          .send(bookingBody("B1"))
      )
    );
    const ok = results.filter((r) => r.status === 201).length;
    const conflict = results.filter((r) => r.status === 409).length;
    expect(ok).toBe(1);
    expect(conflict).toBe(9);
    expect(await Booking.countDocuments({ slotId: "B1", status: "active" })).toBe(1);
  });

  test("another user cannot cancel my booking", async () => {
    const mine = await request(app)
      .get("/api/bookings/my")
      .set("Authorization", `Bearer ${userToken}`);
    const id = mine.body[0]._id;
    const r = await request(app)
      .patch(`/api/bookings/${id}/cancel`)
      .set("Authorization", `Bearer ${otherToken}`);
    expect(r.status).toBe(403);
  });

  test("owner cancels -> slot freed, payment refunded, second cancel fails", async () => {
    const mine = await request(app)
      .get("/api/bookings/my")
      .set("Authorization", `Bearer ${userToken}`);
    const id = mine.body[0]._id;
    const r = await request(app)
      .patch(`/api/bookings/${id}/cancel`)
      .set("Authorization", `Bearer ${userToken}`);
    expect(r.status).toBe(200);
    expect((await Slot.findOne({ slotId: "A1" })).status).toBe("empty");
    expect((await Payment.findOne({ booking: id })).status).toBe("refunded");
    const again = await request(app)
      .patch(`/api/bookings/${id}/cancel`)
      .set("Authorization", `Bearer ${userToken}`);
    expect(again.status).toBe(400);
  });

  test("auto-expire completes bookings whose endTime passed and frees the slot", async () => {
    const r = await request(app)
      .post("/api/bookings")
      .set("Authorization", `Bearer ${userToken}`)
      .send(bookingBody("C1"));
    await Booking.updateOne({ _id: r.body.booking._id }, { endTime: new Date(Date.now() - 1000) });
    await autoExpireBookings();
    expect((await Booking.findById(r.body.booking._id)).status).toBe("completed");
    expect((await Slot.findOne({ slotId: "C1" })).status).toBe("empty");
  });
});

describe("Admin", () => {
  test("normal user cannot read admin stats", async () => {
    const r = await request(app)
      .get("/api/bookings/admin/stats")
      .set("Authorization", `Bearer ${userToken}`);
    expect(r.status).toBe(403);
  });

  test("admin stats returns numbers", async () => {
    const r = await request(app)
      .get("/api/bookings/admin/stats")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(r.status).toBe(200);
    expect(r.body.totalSlots).toBe(12);
    expect(r.body.totalUsers).toBe(2);
    expect(typeof r.body.todayRevenue).toBe("number");
  });
});
