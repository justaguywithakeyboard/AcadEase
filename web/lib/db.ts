import { env } from "cloudflare:workers";

export const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export function getDb(): D1Database {
  return env.DB;
}

/**
 * Sanitize user search input into safe FTS5 prefix-AND query tokens
 * (e.g. "data struct" -> "data* AND struct*"). Returns "" if no valid tokens.
 */
export function sanitizeFtsQuery(raw: string | null | undefined): string {
  if (!raw) return "";
  const tokens = raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
  if (tokens.length === 0) return "";
  return tokens.map((t) => `${t}*`).join(" AND ");
}

export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function jsonOk(
  data: unknown,
  status = 200,
  cacheControl = "public, max-age=300, s-maxage=3600",
): Response {
  return Response.json(data, {
    status,
    headers: {
      ...CORS_HEADERS,
      ...(cacheControl ? { "Cache-Control": cacheControl } : {}),
    },
  });
}

export function jsonError(message: string, status = 400): Response {
  return Response.json({ error: message }, { status, headers: CORS_HEADERS });
}

export function handleOptions(): Response {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export const TOPIC_DEPARTMENTS: Record<string, string> = {
  CSE: "Computer Science & Engineering",
  AIML: "Artificial Intelligence & Machine Learning",
};

export function parseTopicDept(raw: string | null | undefined, fallback: string | null = "CSE"): string | null {
  if (!raw || !raw.trim()) return fallback;
  const code = raw.trim().toUpperCase();
  return code in TOPIC_DEPARTMENTS ? code : null;
}

export function inferDeptForCourse(courseCode: string, explicitDept?: string | null): string | null {
  if (explicitDept && explicitDept.trim()) {
    return parseTopicDept(explicitDept, null);
  }
  const code = courseCode.trim().toUpperCase();
  if (code.startsWith("P25CI") || code.startsWith("P25MACS")) {
    return "AIML";
  }
  return "CSE";
}
