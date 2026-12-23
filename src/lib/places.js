/**
 * Pick a short, readable name for a Nominatim result
 */
function simplifyLocationName(displayName, address) {
  if (address) {
    const name = [
      address.university,
      address.college,
      address.school,
      address.building,
      address.amenity,
      address.city,
      address.town,
      address.village,
      address.municipality,
      address.county,
      address.state,
      address.country,
    ].find(Boolean);

    if (name) {
      // Add country if it's in a city/town/village
      return address.city || address.town || address.village
        ? `${name}, ${address.country}`
        : name;
    }
  }

  // Fallback: first part + country (last part) of the full name
  const parts = displayName.split(",").map((part) => part.trim());
  return parts.length <= 2 ? displayName : `${parts[0]}, ${parts[parts.length - 1]}`;
}

/**
 * Convert a Nominatim result into the location shape the app stores
 */
export function toPlace(result) {
  return {
    label: simplifyLocationName(result.display_name, result.address),
    latitude: parseFloat(result.lat),
    longitude: parseFloat(result.lon),
  };
}
