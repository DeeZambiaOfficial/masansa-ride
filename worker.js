// Masansa Ride API

const headers = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "https://deezambiaofficial.github.io",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Cache-Control": "no-store"
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers
  });
}

async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );

  const hash = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt,
      iterations: 100000,
      hash: "SHA-256"
    },
    key,
    256
  );

  const hex = bytes =>
    Array.from(bytes, b =>
      b.toString(16).padStart(2, "0")
    ).join("");

  return "pbkdf2$100000$" +
    hex(salt) + "$" +
    hex(new Uint8Array(hash));
}

async function verifyPassword(password, storedHash) {
  const parts = String(storedHash).split("$");

  if (
    parts.length !== 4 ||
    parts[0] !== "pbkdf2" ||
    parts[1] !== "100000" ||
    !/^[0-9a-f]{32}$/i.test(parts[2]) ||
    !/^[0-9a-f]{64}$/i.test(parts[3])
  ) {
    return false;
  }

  const fromHex = value =>
    Uint8Array.from(
      value.match(/.{2}/g),
      byte => parseInt(byte, 16)
    );

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );

  const hash = new Uint8Array(
    await crypto.subtle.deriveBits({
      name: "PBKDF2",
      salt: fromHex(parts[2]),
      iterations: 100000,
      hash: "SHA-256"
    }, key, 256)
  );

  const expected = fromHex(parts[3]);
  let difference = 0;

  for (let i = 0; i < hash.length; i++) {
    difference |= hash[i] ^ expected[i];
  }

  return difference === 0;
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

  // MOTORBIKER LOGIN
if (
  url.pathname === "/api/motorbikers/login" &&
  request.method === "POST"
) {
  try {
    const body = await request.json();

    const phone = String(body.phone || "").trim();
    const password = String(body.password || "");

    if (!phone || !password) {
      return json({
        success: false,
        message: "Enter your phone and password."
      }, 400);
    }

    const rider = await env.DB.prepare(`
      SELECT id, name, phone, bike_registration,
             password_hash, status
      FROM motorbikers
      WHERE phone = ?
    `).bind(phone).first();

    if (!rider ||
        !(await verifyPassword(password, rider.password_hash))) {
      return json({
        success: false,
        message: "Invalid phone or password."
      }, 401);
    }

    if (rider.status !== "approved") {
      return json({
        success: false,
        message: "Account is not approved."
      }, 403);
    }

    return json({
      success: true,
      message: "Login successful.",
      motorbiker: {
        id: rider.id,
        name: rider.name,
        phone: rider.phone,
        bike_registration: rider.bike_registration,
        status: rider.status
      }
    });

  } catch {
    return json({
      success: false,
      message: "Unable to login."
    }, 500);
  }
}
    
    // MOTORBIKER REGISTRATION
    if (
      url.pathname === "/api/motorbikers/register" &&
      request.method === "POST"
    ) {
      try {
        const body = await request.json();

        const name = String(body.name || "").trim();
        const phone = String(body.phone || "").trim();
        const bike = String(
          body.bike_registration || ""
        ).trim();

        const password = String(body.password || "");

        if (!name || !phone || !bike) {
          return json({
            success: false,
            message: "Complete all required fields."
          }, 400);
        }

        if (password.length < 8) {
          return json({
            success: false,
            message: "Password must have at least 8 characters."
          }, 400);
        }

        const existing = await env.DB.prepare(`
          SELECT id FROM motorbikers WHERE phone = ?
        `).bind(phone).first();

        if (existing) {
          return json({
            success: false,
            message: "Phone number already registered."
          }, 409);
        }

        const id = crypto.randomUUID();
        const passwordHash = await hashPassword(password);

        await env.DB.prepare(`
          INSERT INTO motorbikers (
            id, name, phone, bike_registration,
            password_hash, status
          )
          VALUES (?, ?, ?, ?, ?, 'pending')
        `).bind(
          id,
          name,
          phone,
          bike,
          passwordHash
        ).run();

        return json({
          success: true,
          message: "Registration submitted for approval.",
          motorbiker_id: id,
          status: "pending"
        }, 201);

      } catch {
        return json({
          success: false,
          message: "Unable to register motorbiker."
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
        const destination = String(
          body.destination || ""
        ).trim();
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

      // MOTORBIKER RIDE REQUESTS
    if (
      [
        "/api/motorbikers/available-rides",
        "/api/motorbikers/accepted-rides",
        "/api/motorbikers/accept-ride"
      ].includes(url.pathname) &&
      request.method === "POST"
    ) {
      try {
        const body = await request.json();

        const phone = String(body.phone || "").trim();
        const password = String(body.password || "");

        const rider = await env.DB.prepare(`
          SELECT id, password_hash, status
          FROM motorbikers
          WHERE phone = ?
        `).bind(phone).first();

        if (
          !rider ||
          rider.status !== "approved" ||
          !(await verifyPassword(password, rider.password_hash))
        ) {
          return json({
            success: false,
            message: "Please log in again."
          }, 401);
        }

        // AVAILABLE RIDES
        if (url.pathname ===
            "/api/motorbikers/available-rides") {

          const result = await env.DB.prepare(`
            SELECT id, pickup, destination,
                   offered_fare, notes, status, created_at
            FROM bookings
            WHERE status = 'pending'
              AND rider_id IS NULL
            ORDER BY created_at DESC
          `).all();

          return json({
            success: true,
            rides: result.results
          });
        }

        // MY ACCEPTED RIDES
        if (url.pathname ===
            "/api/motorbikers/accepted-rides") {

          const result = await env.DB.prepare(`
            SELECT id, pickup, destination,
                   offered_fare, agreed_fare,
                   notes, status, created_at
            FROM bookings
            WHERE rider_id = ?
            ORDER BY created_at DESC
          `).bind(rider.id).all();

          return json({
            success: true,
            rides: result.results
          });
        }

        // ACCEPT RIDE
        if (url.pathname ===
            "/api/motorbikers/accept-ride") {

          const bookingId =
            String(body.booking_id || "").trim();

          if (!bookingId) {
            return json({
              success: false,
              message: "Booking ID is required."
            }, 400);
          }

          const result = await env.DB.prepare(`
            UPDATE bookings
            SET rider_id = ?,
                agreed_fare = offered_fare,
                status = 'accepted'
            WHERE id = ?
              AND status = 'pending'
              AND rider_id IS NULL
          `).bind(rider.id, bookingId).run();

          if (!result.meta.changes) {
            return json({
              success: false,
              message: "This ride is no longer available."
            }, 409);
          }

          return json({
            success: true,
            message: "Ride accepted successfully."
          });
        }

      } catch {
        return json({
          success: false,
          message: "Unable to process ride request."
        }, 500);
      }
    } 
        // PASSENGER RIDE STATUS
    if (
      url.pathname === "/api/bookings/status" &&
      request.method === "POST"
    ) {
      try {
        const body = await request.json();
        const bookingId = String(body.booking_id || "").trim();
        const phone = String(body.phone || "").trim();

        if (!bookingId || !phone) {
          return json({
            success: false,
            message: "Enter your booking ID and phone number."
          }, 400);
        }

        const booking = await env.DB.prepare(`
          SELECT
            b.id, b.pickup, b.destination,
            b.offered_fare, b.agreed_fare, b.status,
            r.name AS rider_name,
            r.bike_registration
          FROM bookings b
          JOIN passengers p ON p.id = b.passenger_id
          LEFT JOIN riders r ON r.id = b.rider_id
          WHERE b.id = ? AND p.phone = ?
        `).bind(bookingId, phone).first();

        if (!booking) {
          return json({
            success: false,
            message: "Booking not found. Check your details."
          }, 404);
        }

        return json({
          success: true,
          booking
        });
      } catch {
        return json({
          success: false,
          message: "Unable to check ride status."
        }, 500);
      }
    }
    // ADMIN MOTORBIKER MANAGEMENT
    if (url.pathname.startsWith("/api/admin/")) {
      const authorization =
        request.headers.get("Authorization");

      if (
        !env.ADMIN_PASSWORD ||
        authorization !== "Bearer " + env.ADMIN_PASSWORD
      ) {
        return json({
          success: false,
          message: "Admin access required."
        }, 401);
      }

      // VIEW MOTORBIKERS
      if (
        url.pathname === "/api/admin/motorbikers" &&
        request.method === "GET"
      ) {
        try {
          const result = await env.DB.prepare(`
            SELECT
              id, name, phone,
              bike_registration, status, created_at
            FROM motorbikers
            ORDER BY created_at DESC
          `).all();

          return json({
            success: true,
            motorbikers: result.results
          });

        } catch {
          return json({
            success: false,
            message: "Unable to load motorbikers."
          }, 500);
        }
      }

      // APPROVE OR REJECT MOTORBIKER
      if (
        url.pathname === "/api/admin/motorbikers/status" &&
        request.method === "POST"
      ) {
        try {
          const body = await request.json();

          const id = String(body.id || "").trim();
          const status = String(body.status || "").trim();

          if (
            !id ||
            !["approved", "rejected"].includes(status)
          ) {
            return json({
              success: false,
              message: "Invalid motorbiker or status."
            }, 400);
          }

          const result = await env.DB.prepare(`
            UPDATE motorbikers
            SET status = ?
            WHERE id = ?
          `).bind(status, id).run();

          if (!result.meta.changes) {
            return json({
              success: false,
              message: "Motorbiker not found."
            }, 404);
          }

          return json({
            success: true,
            message: "Motorbiker status updated.",
            motorbiker_id: id,
            status
          });

              } catch (error) {
        console.error("Ride request error:", error);

        return json({
          success: false,
          message: "Ride error: " + error.message
        }, 500);
      }
      }
    }

    return json({
      app: "Masansa Ride",
      status: "API running"
    });
  }
};
