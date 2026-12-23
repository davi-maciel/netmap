import { route } from "@/lib/server/api";
import { invalid } from "@/lib/server/apiError";
import { findPlaces } from "@/lib/server/geocode";

export const GET = route(async ({ request, db }) => {
  const query = (new URL(request.url).searchParams.get("q") || "").trim();
  if (query.length < 2 || query.length > 200) throw invalid("q must have between 2 and 200 characters");

  await db("api_whoami"); // Only real users can trigger lookups
  return { places: await findPlaces(query) };
});
