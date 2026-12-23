import { readBody, route } from "@/lib/server/api";
import { processPhoto } from "@/lib/server/photo";

const MAX_PHOTO_BYTES = 4 * 1024 * 1024; // Vercel rejects larger request bodies

export const PUT = route(async ({ request, ids, db, photos }) => {
  const path = await db("api_photo_path", { p_person_id: ids.id });
  const photo = await processPhoto(await readBody(request, MAX_PHOTO_BYTES));

  const { error } = await photos().upload(path, photo, { upsert: true, contentType: "image/webp" });
  if (error) throw error;

  // The timestamp stops browsers from showing the previous photo
  const { publicUrl } = photos().getPublicUrl(path).data;
  return db("api_set_photo", { p_person_id: ids.id, p_url: `${publicUrl}?t=${Date.now()}` });
});

export const DELETE = route(async ({ ids, db, photos }) => {
  const path = await db("api_photo_path", { p_person_id: ids.id });
  const { error } = await photos().remove([path]);
  if (error) throw error;
  return db("api_set_photo", { p_person_id: ids.id, p_url: null });
});
