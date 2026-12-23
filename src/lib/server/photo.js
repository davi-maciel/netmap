import sharp from "sharp";
import { invalid } from "./apiError";

/**
 * Convert an uploaded image to the same format the website stores: WebP, at most 400x400.
 * Re-encoding also strips metadata such as the GPS position where the photo was taken.
 */
export async function processPhoto(buffer) {
  if (buffer.length === 0) throw invalid("Send the image file as the request body");

  try {
    const image = sharp(buffer, { limitInputPixels: 50_000_000 });
    const { format } = await image.metadata();
    if (!["jpeg", "png", "webp"].includes(format)) throw new Error(`Unsupported format: ${format}`);

    return await image
      .autoOrient()
      .resize(400, 400, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 85 })
      .toBuffer();
  } catch {
    throw invalid("The photo must be a valid JPEG, PNG or WebP image of at most 50 megapixels");
  }
}
