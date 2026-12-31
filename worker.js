/**
 * JARVIS Groq proxy for Cloudflare Workers.
 *
 * Configure these Worker variables/secrets:
 *   GROQ_API_KEY       (secret)
 *   ALLOWED_ORIGIN     (variable; https://kkau789.github.io)
 * Google access tokens are verified against Google UserInfo on every chat request.
 *
 * Route: POST /api/chat
 */
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const MAX_BODY_BYTES = 64 * 1024;
const MAX_TOKENS = 900;
const ALLOWED_MODELS = new Set(["openai/gpt-oss-120b"]);

function allowedOrigins(env) {
  const configured = (env.ALLOWED_ORIGINS || env.ALLOWED_ORIGIN || "https://kkau789.github.io,https://jarvis.rweb.site")
    .split(",").map(value => value.trim()).filter(Boolean);
  return new Set([...configured, "https://jarvis.rweb.site", "https://localhost", "http://localhost"]);
}

function corsHeaders(origin, allowed) {
  return {
    "Access-Control-Allow-Origin": allowed.has(origin) ? origin : "null",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}

function json(body, status, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...headers },
  });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const allowed = allowedOrigins(env);
    const cors = corsHeaders(origin, allowed);

    if (request.method === "OPTIONS") {
      if (!allowed.has(origin)) return new Response(null, { status: 403 });
      return new Response(null, { status: 204, headers: cors });
    }

    const url = new URL(request.url);
    if (url.pathname !== "/api/chat" || request.method !== "POST") {
      return json({ error: { message: "Not found" } }, 404, cors);
    }
    if (!allowed.has(origin)) {
      return json({ error: { message: "Origin not allowed" } }, 403, cors);
    }
    if (!env.GROQ_API_KEY) {
      return json({ error: { message: "JARVIS backend is not configured." } }, 503, cors);
    }

    const authorization = request.headers.get("Authorization") || "";
    const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
    if (!tokenMatch) {
      return json({ error: { message: "Connect your Google Account to use JARVIS." } }, 401, cors);
    }

    let googleUser;
    try {
      const profileResponse = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
        headers: { "Authorization": "Bearer " + tokenMatch[1] },
      });
      if (!profileResponse.ok) {
        return json({ error: { message: "Google sign-in expired or is invalid. Please reconnect your account." } }, 401, cors);
      }
      googleUser = await profileResponse.json();
    } catch {
      return json({ error: { message: "Could not verify your Google Account. Please try again." } }, 502, cors);
    }
    if (!googleUser || typeof googleUser.sub !== "string" || !googleUser.sub) {
      return json({ error: { message: "Google did not provide a valid account identity." } }, 401, cors);
    }

    // Rate-limit by the verified Google account, not a client-supplied identity.
    const { success: withinRateLimit } = await env.MY_RATE_LIMITER.limit({
      key: `api-chat:${googleUser.sub}`,
    });
    if (!withinRateLimit) {
      return json({ error: { message: "Too many requests. Please wait a minute and try again." } }, 429, cors);
    }

    const declaredLength = Number(request.headers.get("Content-Length") || 0);
    if (declaredLength > MAX_BODY_BYTES) {
      return json({ error: { message: "Request is too large." } }, 413, cors);
    }

    let payload;
    try {
      const raw = await request.text();
      if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) {
        return json({ error: { message: "Request is too large." } }, 413, cors);
      }
      payload = JSON.parse(raw);
    } catch {
      return json({ error: { message: "Invalid JSON request." } }, 400, cors);
    }

    if (!payload || !Array.isArray(payload.messages) || payload.messages.length > 40) {
      return json({ error: { message: "Invalid chat messages." } }, 400, cors);
    }
    const model = ALLOWED_MODELS.has(payload.model) ? payload.model : "openai/gpt-oss-120b";
    const safePayload = {
      model,
      messages: payload.messages,
      tools: Array.isArray(payload.tools) ? payload.tools.slice(0, 12) : undefined,
      tool_choice: payload.tool_choice || "auto",
      temperature: typeof payload.temperature === "number"
        ? Math.min(1, Math.max(0, payload.temperature))
        : 0.5,
      max_tokens: Math.min(MAX_TOKENS, Math.max(1, Number(payload.max_tokens) || MAX_TOKENS)),
    };

    try {
      const upstream = await fetch(GROQ_URL, {
        method: "POST",
        headers: {
          "Authorization": "Bearer " + env.GROQ_API_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(safePayload),
      });
      const body = await upstream.text();
      return new Response(body, {
        status: upstream.status,
        headers: {
          ...cors,
          "Content-Type": upstream.headers.get("Content-Type") || "application/json",
          "Cache-Control": "no-store",
        },
      });
    } catch {
      return json({ error: { message: "Could not reach the AI service. Please try again." } }, 502, cors);
    }
  },
};
