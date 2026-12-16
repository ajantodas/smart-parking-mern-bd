const express = require("express");
const Slot = require("../models/Slot");
const Booking = require("../models/Booking");
const Payment = require("../models/Payment");
const User = require("../models/User");
const { protect, adminOnly } = require("../middleware/auth");

const router = express.Router();

const broadcastSlots = async (req) => {
  const slots = await Slot.find().sort({ slotId: 1 });
  req.app.get("io").emit("slotsUpdate", slots);
};

// POST /api/bookings  -> create a booking (login required)
router.post("/", protect, async (req, res) => {
  let claimedSlot = null;
  try {
    const {
      slotId,
      vehicleNumber,
      vehicleType,
      ownerName,
      phone,
      faceVerified,
      durationHours,
      paymentMethod,
      transactionId,
    } = req.body;

    const hours = Number(durationHours);
    if (!slotId || !vehicleNumber || !ownerName || !phone || !paymentMethod) {
      return res.status(400).json({ message: "সব ঘর পূরণ করুন" });
    }
    if (!Number.isFinite(hours) || hours < 1 || hours > 24) {
      return res.status(400).json({ message: "সময়কাল ১ থেকে ২৪ ঘণ্টার মধ্যে হতে হবে" });
    }

    // Atomically claim the slot: only one concurrent request can flip empty -> booked.
    claimedSlot = await Slot.findOneAndUpdate(
      { slotId, status: "empty" },
      { status: "booked" },
      { new: true }
    );
    if (!claimedSlot) {
      const exists = await Slot.exists({ slotId });
      return exists
        ? res.status(409).json({ message: "এই স্লটটি ইতিমধ্যে বুক্ড" })
        : res.status(404).json({ message: "স্লট খুঁজে পাওয়া যায়নি" });
    }

    const rate = claimedSlot.rate;
    const total = rate * hours;
    const endTime = new Date(Date.now() + hours * 60 * 60 * 1000);
    const userId = req.user.id !== "admin" ? req.user.id : undefined;

    const booking = await Booking.create({
      user: userId,
      slot: claimedSlot._id,
      slotId: claimedSlot.slotId,
      vehicleNumber,
      vehicleType,
      ownerName,
      phone,
      faceVerified: !!faceVerified,
      durationHours: hours,
      rate,
      total,
      paymentMethod,
      transactionId,
      endTime,
    });

    const payment = await Payment.create({
      booking: booking._id,
      user: userId,
      method: paymentMethod,
      amount: total,
      transactionId,
      status: "success",
    });

    booking.payment = payment._id;
    await booking.save();
    claimedSlot.currentBooking = booking._id;
    await claimedSlot.save();

    await broadcastSlots(req);
    req.app.get("io").emit("newBooking", booking);

    res.status(201).json({ message: "বুকিং সফল হয়েছে", booking });
  } catch (err) {
    // roll back the slot claim if anything after it failed
    if (claimedSlot) {
      await Slot.findByIdAndUpdate(claimedSlot._id, { status: "empty", currentBooking: null });
    }
    res.status(500).json({ message: "সার্ভার এরর", error: err.message });
  }
});

// GET /api/bookings/my  -> logged-in user's bookings
router.get("/my", protect, async (req, res) => {
  try {
    const bookings = await Booking.find({ user: req.user.id }).sort({ createdAt: -1 });
    res.json(bookings);
  } catch (err) {
    res.status(500).json({ message: "সার্ভার এরর", error: err.message });
  }
});

// PATCH /api/bookings/:id/cancel -> owner (or admin) cancels an ACTIVE booking
router.patch("/:id/cancel", protect, async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ message: "বুকিং পাওয়া যায়নি" });

    const isOwner = booking.user && String(booking.user) === String(req.user.id);
    if (!isOwner && req.user.role !== "admin") {
      return res.status(403).json({ message: "এই বুকিং বাতিল করার অনুমতি নেই" });
    }
    if (booking.status !== "active") {
      return res.status(400).json({ message: "শুধু সক্রিয় বুকিং বাতিল করা যায়" });
    }

    booking.status = "cancelled";
    await booking.save();
    await Payment.updateOne({ booking: booking._id }, { status: "refunded" });
    await Slot.updateOne(
      { _id: booking.slot, currentBooking: booking._id },
      { status: "empty", currentBooking: null }
    );

    await broadcastSlots(req);
    res.json({ message: "বুকিং বাতিল হয়েছে", booking });
  } catch (err) {
    res.status(500).json({ message: "সার্ভার এরর", error: err.message });
  }
});

// GET /api/bookings/admin/all -> admin: full booking list
router.get("/admin/all", protect, adminOnly, async (req, res) => {
  try {
    const bookings = await Booking.find().sort({ createdAt: -1 });
    res.json(bookings);
  } catch (err) {
    res.status(500).json({ message: "সার্ভার এরর", error: err.message });
  }
});

// GET /api/bookings/admin/stats -> admin dashboard numbers
router.get("/admin/stats", protect, adminOnly, async (req, res) => {
  try {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const [totalSlots, emptySlots, bookedSlots, totalBookings, totalUsers, revenue] =
      await Promise.all([
        Slot.countDocuments(),
        Slot.countDocuments({ status: "empty" }),
        Slot.countDocuments({ status: "booked" }),
        Booking.countDocuments(),
        User.countDocuments(),
        Payment.aggregate([
          { $match: { status: "success", createdAt: { $gte: todayStart } } },
          { $group: { _id: null, total: { $sum: "$amount" } } },
        ]),
      ]);

    res.json({
      totalSlots,
      emptySlots,
      bookedSlots,
      totalBookings,
      todayRevenue: revenue[0]?.total || 0,
      totalUsers,
    });
  } catch (err) {
    res.status(500).json({ message: "সার্ভার এরর", error: err.message });
  }
});

module.exports = router;
