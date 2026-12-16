const mongoose = require("mongoose");

const bookingSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    slot: { type: mongoose.Schema.Types.ObjectId, ref: "Slot", required: true },
    slotId: { type: String, required: true },
    vehicleNumber: { type: String, required: true, trim: true },
    vehicleType: {
      type: String,
      enum: ["car", "suv", "bike", "truck"],
      default: "car",
    },
    ownerName: { type: String, required: true },
    phone: { type: String, required: true },
    faceVerified: { type: Boolean, default: false },
    durationHours: { type: Number, required: true, min: 1, max: 24 },
    rate: { type: Number, required: true },
    total: { type: Number, required: true },
    paymentMethod: {
      type: String,
      enum: ["bkash", "nagad", "rocket", "upay", "card", "cash"],
      required: true,
    },
    transactionId: { type: String },
    payment: { type: mongoose.Schema.Types.ObjectId, ref: "Payment" },
    status: {
      type: String,
      enum: ["active", "completed", "cancelled"],
      default: "active",
    },
    startTime: { type: Date, default: Date.now },
    endTime: { type: Date, required: true },
  },
  { timestamps: true }
);

// Indexes
bookingSchema.index({ user: 1, createdAt: -1 }); // "my bookings"
bookingSchema.index({ status: 1, endTime: 1 }); // auto-expire job
bookingSchema.index({ slot: 1, status: 1 });
bookingSchema.index({ createdAt: -1 }); // admin list + today's stats
// DB-level guarantee: a slot can have at most ONE active booking.
bookingSchema.index(
  { slot: 1 },
  { unique: true, partialFilterExpression: { status: "active" } }
);

module.exports = mongoose.model("Booking", bookingSchema);
