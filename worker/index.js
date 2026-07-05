// Warragul Courtside — Cloudflare Worker
// Serves the built React app (static assets) and a tiny KV-backed API.

const JSON_HEADERS = { "Content-Type": "application/json" };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith("/api/")) {
      // --- auth: shared club passphrase, set via `wrangler secret put ACCESS_KEY`
      const auth = (request.headers.get("Authorization") || "").replace("Bearer ", "");
      if (!env.ACCESS_KEY || auth !== env.ACCESS_KEY) {
        return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401, headers: JSON_HEADERS });
      }

      if (url.pathname === "/api/mentions") {
        if (request.method === "GET") {
          const data = await env.MENTIONS.get("mentions");
          return new Response(data || "[]", { headers: JSON_HEADERS });
        }
        if (request.method === "PUT") {
          const body = await request.text();
          try {
            const parsed = JSON.parse(body);
            if (!Array.isArray(parsed)) throw new Error("expected an array");
          } catch (e) {
            return new Response(JSON.stringify({ error: "invalid payload" }), { status: 400, headers: JSON_HEADERS });
          }
          // Keep a rolling backup of the previous state, just in case.
          const previous = await env.MENTIONS.get("mentions");
          if (previous) await env.MENTIONS.put("mentions-backup", previous);
          await env.MENTIONS.put("mentions", body);
          return new Response(JSON.stringify({ ok: true }), { headers: JSON_HEADERS });
        }
        return new Response(JSON.stringify({ error: "method not allowed" }), { status: 405, headers: JSON_HEADERS });
      }

      return new Response(JSON.stringify({ error: "not found" }), { status: 404, headers: JSON_HEADERS });
    }

    // Everything else: serve the built site
    return env.ASSETS.fetch(request);
  },
};
