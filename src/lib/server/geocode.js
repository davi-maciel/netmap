import { toPlace } from "../places";
import { INPUT_LIMITS } from "../limits";
import { ApiError, invalid } from "./apiError";

const MAX_LOOKUPS = 20;
const LOOKUP_INTERVAL_MS = 1100; // Nominatim allows one request per second
const CACHE_SECONDS = 30 * 24 * 60 * 60;

const recent = new Map();
let queue = Promise.resolve();
let nextSlot = 0;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchPlaces(query) {
  const params = new URLSearchParams({
    q: query,
    format: "json",
    limit: "5",
    addressdetails: "1",
    "accept-language": "en",
  });
  const response = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, {
    headers: { "User-Agent": "NetMap/1.0" },
    signal: AbortSignal.timeout(8000),
    next: { revalidate: CACHE_SECONDS },
  });
  if (!response.ok) throw new Error(`Nominatim responded with ${response.status}`);

  return (await response.json()).map((result) => {
    const place = toPlace(result);
    return {
      ...place,
      label: place.label.slice(0, INPUT_LIMITS.LOCATION_LABEL),
      full_name: result.display_name,
      type: result.type,
    };
  });
}

/**
 * Find places by name, best match first. Lookups run one at a time to respect Nominatim's limit.
 */
export function findPlaces(query) {
  const cacheKey = query.toLowerCase();
  if (recent.has(cacheKey)) return recent.get(cacheKey);

  const lookup = queue.then(async () => {
    await sleep(Math.max(0, nextSlot - Date.now()));
    nextSlot = Date.now() + LOOKUP_INTERVAL_MS;
    try {
      return await fetchPlaces(query);
    } catch (error) {
      recent.delete(cacheKey);
      console.error("Place lookup failed:", error);
      throw new ApiError(
        502,
        "PLACE_LOOKUP_FAILED",
        "The place lookup service is unavailable. Retry later, or send 'label', 'latitude' and 'longitude' instead of 'place'"
      );
    }
  });

  queue = lookup.catch(() => {});
  if (recent.size >= 500) recent.delete(recent.keys().next().value);
  recent.set(cacheKey, lookup);
  return lookup;
}

/**
 * Replace each location's 'place' with coordinates. Checks the API key first, so that
 * only real users can trigger lookups.
 */
export async function resolvePlaces(locations, db) {
  const names = new Set(locations.flatMap(({ place }) => (place ? [place.toLowerCase()] : [])));
  if (names.size === 0) return locations;
  if (names.size > MAX_LOOKUPS) {
    throw invalid(`A request can look up at most ${MAX_LOOKUPS} different places. Split it, or send coordinates`);
  }
  await db("api_whoami");

  return Promise.all(
    locations.map(async ({ place, ...location }) => {
      if (!place) return location;
      const [match] = await findPlaces(place);
      if (!match) {
        throw new ApiError(422, "PLACE_NOT_FOUND", `Could not find '${place}'. Try a simpler name such as "City, Country", or send 'label', 'latitude' and 'longitude'`);
      }
      return { label: match.label, latitude: match.latitude, longitude: match.longitude, ...location };
    })
  );
}
