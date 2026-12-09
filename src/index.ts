import { lookupEircode } from "./eircode";

interface Env {
  GOOGLE_MAPS_API_KEY: string;
  RAPIDAPI_PROXY_SECRET?: string;
}

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, X-RapidAPI-Key, X-RapidAPI-Host, X-RapidAPI-Proxy-Secret",
  "Access-Control-Max-Age": "86400",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders },
  });
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
}

function checkAuth(request: Request, env: Env): Response | null {
  // If RAPIDAPI_PROXY_SECRET is unset, the API is open (useful for self-hosting).
  if (!env.RAPIDAPI_PROXY_SECRET) return null;
  const got = request.headers.get("X-RapidAPI-Proxy-Secret") ?? "";
  if (!got || !safeEqual(got, env.RAPIDAPI_PROXY_SECRET)) {
    return json({ ok: false, error: "Unauthorized" }, 401);
  }
  return null;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (url.pathname === "/" || url.pathname === "/health") {
      return json({ ok: true, service: "eircode-api" });
    }

    if (url.pathname === "/eircode") {
      const denied = checkAuth(request, env);
      if (denied) return denied;

      try {
        let query = "";
        if (request.method === "GET") {
          query = url.searchParams.get("q") ?? "";
        } else if (request.method === "POST") {
          const body = (await request.json()) as { query?: string; q?: string };
          query = body.query ?? body.q ?? "";
        } else {
          return json({ ok: false, error: "Method not allowed" }, 405);
        }

        const result = await lookupEircode(query, env.GOOGLE_MAPS_API_KEY);
        return json(result, result.ok ? 200 : 400);
      } catch (e: any) {
        return json({ ok: false, error: e?.message ?? "Invalid request" }, 400);
      }
    }

    return json({ ok: false, error: "Not found" }, 404);
  },
};
