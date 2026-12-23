import { readJson, route } from "@/lib/server/api";
import { resolvePlaces } from "@/lib/server/geocode";
import { parsePersonPatch } from "@/lib/server/validate";

export const maxDuration = 60;

export const GET = route(({ ids, db }) => db("api_get_person", { p_id: ids.id }));

export const PATCH = route(async ({ request, ids, db }) => {
  const patch = parsePersonPatch(await readJson(request));
  if (patch.locations) patch.locations = await resolvePlaces(patch.locations, db);
  return db("api_update_person", { p_id: ids.id, p_patch: patch });
});

export const DELETE = route(async ({ ids, db, photos }) => {
  const { person, photo_path } = await db("api_delete_person", { p_id: ids.id });

  if (person.profile_picture_url) {
    // The person is already gone, so a leftover file must not turn this into a failure
    const { error } = await photos().remove([photo_path]);
    if (error) console.error("Could not delete photo:", error);
  }
  return { deleted: person };
});
