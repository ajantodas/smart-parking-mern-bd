const mongoose = require("mongoose");

// Optional GeoJSON point (lng, lat). Left out entirely when not set, so the
// 2dsphere index simply skips slots without coordinates.
const pointSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ["Point"], required: true },
    coordinates: { type: [Number], required: true }, // [longitude, latitude]
  },
  { _id: false }
);

const slotSchema = new mongoose.Schema(
  {
    slotId: { type: String, required: true, unique: true }, // e.g. A1, B2, C3
    zone: { type: String, enum: ["A", "B", "C"], required: true },
    status: { type: String, enum: ["empty", "booked"], default: "empty" },
    rate: { type: Number, default: 50 }, // taka per hour
    location: { type: pointSchema, default: undefined },
    currentBooking: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", default: null },
  },
  { timestamps: true }
);

// Indexes
slotSchema.index({ zone: 1, status: 1 }); // "free slots in zone X"
slotSchema.index({ location: "2dsphere" }); // nearby-parking queries

module.exports = mongoose.model("Slot", slotSchema);
