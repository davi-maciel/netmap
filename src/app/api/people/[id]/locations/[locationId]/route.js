import { readJson, route } from "@/lib/server/api";
import { resolvePlaces } from "@/lib/server/geocode";
import { parseLocationPatch } from "@/lib/server/validate";

export const PATCH = route(async ({ request, ids, db }) => {
  const [patch] = await resolvePlaces([parseLocationPatch(await readJson(request))], db);
  return db("api_update_location", {
    p_person_id: ids.id,
    p_location_id: ids.locationId,
    p_patch: patch,
  });
});

export const DELETE = route(({ ids, db }) =>
  db("api_delete_location", { p_person_id: ids.id, p_location_id: ids.locationId })
);
