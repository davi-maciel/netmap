import { INPUT_LIMITS } from "../limits";
import { invalid } from "./apiError";

const MAX_PEOPLE = 50;
const MAX_LOCATIONS = 20;

const PERSON_FIELDS = ["first_name", "last_name", "bio", "locations"];
const LOCATION_FIELDS = ["place", "label", "latitude", "longitude", "connection", "is_current"];

function checkObject(value, path, allowed) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw invalid(`${path || "The request body"} must be a JSON object`);
  }
  const unknown = Object.keys(value).find((field) => !allowed.includes(field));
  if (unknown) {
    throw invalid(`Unknown field '${unknown}'${path ? ` in ${path}` : ""}. Allowed: ${allowed.join(", ")}`);
  }
}

const field = (path, name) => (path ? `${path}.${name}` : name);

// Removes invisible control characters; keeps line breaks and tabs only in multiline text
function clean(value, multiline) {
  return value
    .toWellFormed()
    .normalize("NFC")
    .replace(/\r\n?/g, "\n")
    .replace(multiline ? /[\u0000-\u0008\u000b-\u001f\u007f]/g : /[\u0000-\u001f\u007f]/g, multiline ? "" : " ")
    .trim();
}

// Names and labels are plain text: drop HTML tags, repeating so nested ones cannot survive
function stripTags(value) {
  let previous;
  do {
    previous = value;
    value = value.replace(/<\/?[a-z!][^>]*>/gi, "");
  } while (value !== previous);
  return value.trim();
}

function text(value, path, { max, multiline = false, allowEmpty = false }) {
  if (typeof value !== "string") throw invalid(`${path} must be a string`);
  // Bios are Markdown and rendered by react-markdown, which never outputs raw HTML
  const result = multiline ? clean(value, true) : stripTags(clean(value, false));
  if (!result && !allowEmpty) throw invalid(`${path} cannot be empty`);
  if (result.length > max) throw invalid(`${path} is ${result.length} characters long. The maximum is ${max}`);
  return result;
}

function coordinate(value, path, max) {
  if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > max) {
    throw invalid(`${path} must be a number between -${max} and ${max}`);
  }
  return value;
}

// A location is either { place } to look up, or { label, latitude, longitude }
function location(input, path, partial) {
  checkObject(input, path, LOCATION_FIELDS);
  const result = {};
  const has = (name) => input[name] !== undefined;

  if (has("is_current")) {
    if (typeof input.is_current !== "boolean") throw invalid(`${field(path, "is_current")} must be a boolean`);
    result.is_current = input.is_current;
  }
  if (has("connection") || !partial) {
    if (!has("connection")) {
      throw invalid(`${field(path, "connection")} is required, e.g. Hometown, Home, Work, College, Grad School, School, Family, Travel, Other`);
    }
    result.connection = text(input.connection, field(path, "connection"), { max: INPUT_LIMITS.CONNECTION });
  }
  if (has("label")) {
    result.label = text(input.label, field(path, "label"), { max: INPUT_LIMITS.LOCATION_LABEL });
  }

  if (has("place")) {
    if (has("latitude") || has("longitude")) {
      throw invalid(`${path || "The location"} must have either 'place' or 'latitude' and 'longitude', not both`);
    }
    result.place = text(input.place, field(path, "place"), { max: INPUT_LIMITS.LOCATION_LABEL });
    return result;
  }

  if (has("latitude") !== has("longitude")) {
    throw invalid(`${path || "The location"} needs both 'latitude' and 'longitude'`);
  }
  if (has("latitude")) {
    result.latitude = coordinate(input.latitude, field(path, "latitude"), 90);
    result.longitude = coordinate(input.longitude, field(path, "longitude"), 180);
  }
  if (!partial && !(has("label") && has("latitude"))) {
    throw invalid(`${path || "The location"} needs either 'place' (e.g. "Paris, France") or 'label', 'latitude' and 'longitude'`);
  }
  return result;
}

function locationList(input, path) {
  if (!Array.isArray(input)) throw invalid(`${path} must be an array`);
  if (input.length > MAX_LOCATIONS) throw invalid(`${path} can have at most ${MAX_LOCATIONS} items`);
  const locations = input.map((item, index) => location(item, `${path}[${index}]`, false));
  if (locations.filter(item => item.is_current).length > 1) throw invalid("Only one location can be current");
  return locations;
}

function person(input, path, partial, extraFields = []) {
  checkObject(input, path, [...PERSON_FIELDS, ...extraFields]);
  const result = {};

  if (input.first_name !== undefined || !partial) {
    if (input.first_name === undefined) throw invalid(`${field(path, "first_name")} is required`);
    result.first_name = text(input.first_name, field(path, "first_name"), { max: INPUT_LIMITS.NAME });
  }
  for (const [name, options] of [
    ["last_name", { max: INPUT_LIMITS.NAME, allowEmpty: true }],
    ["bio", { max: INPUT_LIMITS.BIO, allowEmpty: true, multiline: true }],
  ]) {
    if (input[name] !== undefined) result[name] = text(input[name], field(path, name), options);
    else if (!partial) result[name] = "";
  }
  if (input.locations !== undefined || !partial) {
    result.locations = locationList(input.locations ?? [], field(path, "locations"));
    if (!partial && result.locations.length === 0) {
      throw invalid(`${field(path, "locations")} needs at least one location, otherwise the person cannot appear on the map`);
    }
  }
  return result;
}

function requireChange(patch) {
  if (Object.keys(patch).length === 0) throw invalid("Send at least one field to change");
  return patch;
}

/**
 * Body of POST /people: one person, or { people: [...] }
 */
export function parseNewPeople(body) {
  const allowDuplicates = body?.allow_duplicates ?? false;
  if (typeof allowDuplicates !== "boolean") throw invalid("allow_duplicates must be true or false");

  if (body?.people === undefined) {
    return { people: [person(body, "", false, ["allow_duplicates"])], allowDuplicates, isBatch: false };
  }

  checkObject(body, "", ["people", "allow_duplicates"]);
  if (!Array.isArray(body.people) || body.people.length < 1 || body.people.length > MAX_PEOPLE) {
    throw invalid(`people must be an array of 1 to ${MAX_PEOPLE} people`);
  }
  return {
    people: body.people.map((item, index) => person(item, `people[${index}]`, false)),
    allowDuplicates,
    isBatch: true,
  };
}

export const parsePersonPatch = (body) => requireChange(person(body, "", true));

export const parseLocationPatch = (body) => requireChange(location(body, "", true));

/**
 * Body of POST /people/:id/locations: one location, or { locations: [...] }
 */
export function parseNewLocations(body) {
  if (body?.locations === undefined) return [location(body, "", false)];
  checkObject(body, "", ["locations"]);
  const locations = locationList(body.locations, "locations");
  if (locations.length === 0) throw invalid("locations cannot be empty");
  return locations;
}

export function parseQueryInteger(params, name, fallback, min, max) {
  const raw = params.get(name);
  if (raw === null) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw invalid(`${name} must be a whole number between ${min} and ${max}`);
  }
  return value;
}
