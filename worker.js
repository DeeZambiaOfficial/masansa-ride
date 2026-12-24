// Masansa Ride API - First automatic deployment
export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/health") {
      try {
        await env.DB.prepare("SELECT 1").first();

        return Response.json({
          app: "Masansa Ride",
          database: "Connected",
          status: "Online"
        });
      } catch {
        return Response.json({
          database: "Connection failed"
        }, { status: 500 });
      }
    }

    return new Response("Masansa Ride API is running!");
  }
};
