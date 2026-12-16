# Database Design – Smart Parking BD (MongoDB + Mongoose)

Collections: **users**, **slots** (parking spots), **bookings**, **payments**.

## ERD

```mermaid
erDiagram
    USERS ||--o{ BOOKINGS : makes
    SLOTS ||--o{ BOOKINGS : "is reserved by"
    BOOKINGS ||--|| PAYMENTS : "is paid by"
    USERS ||--o{ PAYMENTS : pays

    USERS {
        ObjectId _id PK
        string fullName
        string phone UK
        string email
        string password "bcrypt hash"
        string role "user | admin"
        date createdAt
    }
    SLOTS {
        ObjectId _id PK
        string slotId UK "A1..C4"
        string zone "A | B | C"
        string status "empty | booked"
        number rate "BDT per hour"
        GeoJSON location "optional Point [lng,lat]"
        ObjectId currentBooking FK
    }
    BOOKINGS {
        ObjectId _id PK
        ObjectId user FK
        ObjectId slot FK
        string slotId
        string vehicleNumber
        string vehicleType "car | suv | bike | truck"
        number durationHours "1-24"
        number rate
        number total
        string paymentMethod
        ObjectId payment FK
        string status "active | completed | cancelled"
        date startTime
        date endTime
    }
    PAYMENTS {
        ObjectId _id PK
        ObjectId booking FK
        ObjectId user FK
        string method "bkash | nagad | rocket | upay | card | cash"
        number amount
        string currency "BDT"
        string transactionId
        string status "pending | success | failed | refunded"
        date paidAt
    }
```

(GitHub and VS Code's Markdown preview render the Mermaid block. For the report, screenshot the rendered diagram, or paste the code into https://mermaid.live and export PNG.)

## Indexes

| Collection | Index | Purpose |
|---|---|---|
| users | `{ phone: 1 }` unique | login + no duplicate accounts |
| users | `{ email: 1 }` sparse, `{ role: 1 }` | lookup / admin filtering |
| slots | `{ slotId: 1 }` unique | direct slot lookup when booking |
| slots | `{ zone: 1, status: 1 }` | free slots per zone |
| slots | `{ location: "2dsphere" }` | nearby-parking queries (slots without coordinates are skipped) |
| bookings | `{ user: 1, createdAt: -1 }` | "My Bookings" |
| bookings | `{ status: 1, endTime: 1 }` | 30-second auto-expire job |
| bookings | `{ slot: 1, status: 1 }` | slot history |
| bookings | `{ slot: 1 }` **unique, partial (status = "active")** | DB-level guarantee: max one active booking per slot |
| bookings | `{ createdAt: -1 }` | admin list, today's stats |
| payments | `{ booking: 1 }`, `{ user: 1, createdAt: -1 }`, `{ transactionId: 1 }` sparse, `{ status: 1, createdAt: -1 }` | payment lookup / revenue reports |

## Double-booking protection

1. `Slot.findOneAndUpdate({ slotId, status: "empty" }, { status: "booked" })` is atomic, so only one concurrent request wins.
2. The partial unique index on bookings is a second safety net.
3. If anything fails after the slot is claimed, the slot is released again.

## Demo data

The 12 slots (A1–A4, B1–B4, C1–C4) are seeded automatically on first start. The `location` field is optional; add coordinates to slots if you want to demo the 2dsphere index, e.g.
`db.slots.updateOne({slotId:"A1"},{$set:{location:{type:"Point",coordinates:[91.8687,24.8949]}}})`
