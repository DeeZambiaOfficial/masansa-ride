// Masansa Ride API - Passenger Booking System

const headers = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "https://deezambiaofficial.github.io",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Cache-Control": "no-store"
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers
      });
    }

    // DATABASE HEALTH CHECK
    if (url.pathname === "/health") {
      try {
        await env.DB.prepare("SELECT 1").first();

        return json({
          app: "Masansa Ride",
          database: "Connected",
          status: "Online"
        });
      } catch {
        return json({
          database: "Connection failed"
        }, 500);
      }
    }

    // CREATE PASSENGER BOOKING
    if (
      url.pathname === "/api/bookings" &&
      request.method === "POST"
    ) {
      try {
        const body = await request.json();

        const name = String(body.name || "").trim();
        const phone = String(body.phone || "").trim();
        const pickup = String(body.pickup || "").trim();
        const destination = String(body.destination || "").trim();
        const notes = String(body.notes || "").trim();
        const fare = Number(body.offered_fare);

        if (
          !name ||
          !phone ||
          !pickup ||
          !destination ||
          !Number.isFinite(fare) ||
          fare <= 0
        ) {
          return json({
            success: false,
            message: "Please complete all required fields."
          }, 400);
        }

        const passengerId = crypto.randomUUID();
        const bookingId = crypto.randomUUID();

        await env.DB.batch([
          env.DB.prepare(`
            INSERT INTO passengers (id, name, phone)
            VALUES (?, ?, ?)
            ON CONFLICT(phone) DO NOTHING
          `).bind(passengerId, name, phone),

          env.DB.prepare(`
            INSERT INTO bookings (
              id, passenger_id, pickup,
              destination, offered_fare, notes, status
            )
            VALUES (
              ?,
              (SELECT id FROM passengers WHERE phone = ?),
              ?, ?, ?, ?, 'pending'
            )
          `).bind(
            bookingId,
            phone,
            pickup,
            destination,
            fare,
            notes
          )
        ]);

        return json({
          success: true,
          message: "Ride request submitted successfully!",
          booking_id: bookingId,
          status: "pending"
        }, 201);

      } catch {
        return json({
          success: false,
          message: "Unable to submit ride request."
        }, 500);
      }
    }

    return json({
      app: "Masansa Ride",
      status: "API running"
    });
  }
};
