import Supercluster from 'supercluster'

export const cityZoom = 10
export const clamp = value => Math.max(0, Math.min(1, value))
export function smooth(start, end, value) {
  const t = clamp((value - start) / (end - start))
  return t * t * (3 - 2 * t)
}

// Keep Supercluster's actual parent/child relationships. This way a reverse
// gesture can use exactly the same path even if the camera has also panned.
export function buildGroups(locations) {
  const index = new Supercluster({ radius: 76, maxZoom: cityZoom - 1 })
  index.load(locations.map(location => ({
    type: 'Feature',
    properties: { location },
    geometry: { type: 'Point', coordinates: [+location.longitude, +location.latitude] },
  })))

  function visit(feature, birthZoom) {
    const coordinates = feature.geometry.coordinates
    if (!feature.properties.cluster) {
      return { coordinates, location: feature.properties.location, count: 1 }
    }
    const end = index.getClusterExpansionZoom(feature.id)
    // Co-located contacts have room to unfold over the entire city approach.
    const start = Math.max(birthZoom, end === cityZoom ? 6 : end - 1)
    const children = index.getChildren(feature.id).map(child => visit(child, end))
    return { coordinates, children, start, end, count: feature.properties.point_count }
  }

  return index.getClusters([-180, -90, 180, 90], 0).map(feature => visit(feature, 0))
}

// Pixel offsets, never latitude/longitude edits. Use concentric rings sized for
// the actual population, including odd groups and a partially filled last ring.
export function ringSlots(count) {
  if (count === 1) return [[0, 0]]
  const rings = []
  for (let left = count; left > 0;) {
    const capacity = 6 * (rings.length + 1)
    rings.push(Math.min(capacity, left))
    left -= capacity
  }
  // Spread spare capacity across the rings, keeping the outer ring populated.
  for (let i = rings.length - 1; i > 0; i--) {
    while (rings[i] < rings[i - 1] && rings[i - 1] > 2) {
      rings[i]++
      rings[i - 1]--
    }
  }
  return rings.flatMap((n, ring) => Array.from({ length: n }, (_, i) => {
    const angle = 2 * Math.PI * (i + (ring % 2) / 2) / n - Math.PI / 2
    const radius = rings.length === 1 && n < 5 ? 0.8 : ring + 1
    return [radius * Math.cos(angle), radius * Math.sin(angle)]
  }))
}

// Move nearby pins apart equally. Identical positions are already fanned out
// by ringSlots. Sorting by x avoids comparing distant pairs across the map.
export function separate(pins) {
  for (let pass = 0; pass < 16; pass++) {
    pins.sort((a, b) => a.x - b.x)
    let moved = false
    for (let i = 0; i < pins.length; i++) {
      const a = pins[i]
      for (let j = i + 1; j < pins.length; j++) {
        const b = pins[j]
        const dx = b.x - a.x
        if (dx > 80) break
        const dy = b.y - a.y
        const spacing = (a.size + b.size) / 2 + 5
        if (Math.abs(dy) >= spacing) continue
        const distance = Math.hypot(dx, dy)
        if (distance >= spacing - 0.1) continue
        const shift = (spacing - distance) / 2
        const x = distance ? dx * shift / distance : shift
        const y = distance ? dy * shift / distance : 0
        a.x -= x
        a.y -= y
        b.x += x
        b.y += y
        moved = true
      }
    }
    if (!moved) break
  }
}
