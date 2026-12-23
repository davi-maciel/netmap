import { readJson, route } from "@/lib/server/api";
import { resolvePlaces } from "@/lib/server/geocode";
import { parseNewLocations } from "@/lib/server/validate";

export const maxDuration = 60;

export const POST = route(async ({ request, ids, db }) => {
  const locations = await resolvePlaces(parseNewLocations(await readJson(request)), db);
  return [await db("api_add_locations", { p_person_id: ids.id, p_locations: locations }), 201];
});
