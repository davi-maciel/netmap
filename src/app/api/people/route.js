import { readJson, route } from "@/lib/server/api";
import { invalid } from "@/lib/server/apiError";
import { resolvePlaces } from "@/lib/server/geocode";
import { parseNewPeople, parseQueryInteger } from "@/lib/server/validate";

export const maxDuration = 60; // Looking up many places takes about a second each

export const GET = route(async ({ request, db }) => {
  const params = new URL(request.url).searchParams;
  const query = params.get("q") || "";
  if (query.length > 200) throw invalid("q can have at most 200 characters");

  return db("api_list_people", {
    p_query: query,
    p_limit: parseQueryInteger(params, "limit", 100, 1, 500),
    p_offset: parseQueryInteger(params, "offset", 0, 0, 1_000_000),
  });
});

export const POST = route(async ({ request, db }) => {
  const { people, allowDuplicates, isBatch } = parseNewPeople(await readJson(request));

  // Resolve all places together, then hand each person their own back
  const resolved = await resolvePlaces(people.flatMap((person) => person.locations), db);
  for (const person of people) {
    person.locations = resolved.splice(0, person.locations.length);
  }

  const created = await db("api_create_people", {
    p_people: people,
    p_allow_duplicates: allowDuplicates,
  });
  return [isBatch ? { people: created } : created[0], 201];
});
