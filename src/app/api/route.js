import { apiGuide } from "@/lib/server/guide";

// Public: tells an agent everything it needs to use the API
export function GET(request) {
  return new Response(apiGuide(`${new URL(request.url).origin}/api`), {
    headers: { "Content-Type": "text/markdown; charset=utf-8" },
  });
}
