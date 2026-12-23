import { createClient } from "@supabase/supabase-js";
import { ApiError, invalid } from "./apiError";

const MAX_JSON_BYTES = 1024 * 1024;
const KEY_PATTERN = /^nm_[0-9a-f]{64}$/;
const UUID_PATTERN = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const ERROR_CODES = {
  PT400: "INVALID_INPUT",
  PT401: "UNAUTHORIZED",
  PT404: "NOT_FOUND",
  PT409: "DUPLICATE",
  PT429: "RATE_LIMITED",
};

// Only the public anon key is used here. The database resolves the caller's API key
// to a user, so this server has no credential that could reach anyone else's data.
function createSupabase(headers = {}) {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers },
    }
  );
}

const supabase = createSupabase();

function readApiKey(request) {
  const [scheme, key] = (request.headers.get("authorization") || "").split(" ");
  if (scheme.toLowerCase() !== "bearer" || !KEY_PATTERN.test(key || "")) {
    throw new ApiError(
      401,
      "UNAUTHORIZED",
      "Send your API key in the header 'Authorization: Bearer nm_...'. Create one on the NetMap website under API keys"
    );
  }
  return key;
}

function json(body, status = 200, headers = {}) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });
}

/**
 * Wrap a route: authenticates the request format, validates ids, and turns errors into JSON.
 * The callback returns the response body, or [body, status].
 */
export function route(callback) {
  return async (request, { params }) => {
    try {
      const key = readApiKey(request);
      const ids = (await params) ?? {}; // undefined for routes without an id
      for (const [name, value] of Object.entries(ids)) {
        if (!UUID_PATTERN.test(value)) throw invalid(`${name} in the URL is not a valid id`);
      }

      // Runs one database function as the key's owner
      const db = async (name, args = {}) => {
        const { data, error } = await supabase.rpc(name, { p_key: key, ...args });
        if (!error) return data;
        if (!ERROR_CODES[error.code]) throw error;
        throw new ApiError(
          Number(error.code.slice(2)),
          ERROR_CODES[error.code],
          error.message,
          error.code === "PT409" ? { existing: JSON.parse(error.details) } : {}
        );
      };
      const photos = () =>
        createSupabase({ "x-netmap-key": key }).storage.from("profile-pictures");

      const result = await callback({ request, ids, db, photos });
      return Array.isArray(result) ? json(...result) : json(result);
    } catch (error) {
      if (error instanceof ApiError) {
        return json(
          { error: error.message, code: error.code, ...error.extra },
          error.status,
          error.status === 429 ? { "Retry-After": "60" } : {}
        );
      }
      console.error("API error:", error);
      return json({ error: "Something went wrong. Try again", code: "INTERNAL_ERROR" }, 500);
    }
  };
}

/**
 * Read a request body, stopping as soon as it exceeds the limit
 */
export async function readBody(request, maxBytes) {
  const tooLarge = new ApiError(
    413,
    "TOO_LARGE",
    `Request body exceeds ${maxBytes / 1024 / 1024} MB`
  );
  if (Number(request.headers.get("content-length")) > maxBytes) throw tooLarge;

  const chunks = [];
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.length;
    if (size > maxBytes) throw tooLarge;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function readJson(request) {
  const body = await readBody(request, MAX_JSON_BYTES);
  try {
    return JSON.parse(body.toString("utf8"));
  } catch {
    throw invalid("The request body is not valid JSON");
  }
}
