const mongoose = require("mongoose");

const paymentSchema = new mongoose.Schema(
  {
    booking: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    method: {
      type: String,
      enum: ["bkash", "nagad", "rocket", "upay", "card", "cash"],
      required: true,
    },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: "BDT" },
    transactionId: { type: String }, // demo value, NOT unique (cash = empty, card = last 4 digits)
    status: {
      type: String,
      enum: ["pending", "success", "failed", "refunded"],
      default: "success", // payments are simulated in this project
    },
    paidAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

paymentSchema.index({ booking: 1 });
paymentSchema.index({ user: 1, createdAt: -1 });
paymentSchema.index({ transactionId: 1 }, { sparse: true });
paymentSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model("Payment", paymentSchema);
