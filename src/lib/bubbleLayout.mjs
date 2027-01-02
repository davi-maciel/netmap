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

// Each step replaces exactly one layer of parents with their children.
// A change of direction only changes the destination, never the current frame.
export function splitTimeline(groups, zoom) {
  const midpoint = group => (group.start + group.end) / 2
  const levels = [...new Set(groups.map(midpoint))].sort((a, b) => a - b)
  for (const group of groups) group.level = levels.indexOf(midpoint(group))
  let target = levels.filter(level => zoom >= level).length
  let position = target
  return {
    get position() { return position },
    aim(z) {
      // Keep tiny wheel/pinch corrections near a boundary from toggling it.
      while (target < levels.length && z >= levels[target] + .08) target++
      while (target > 0 && z < levels[target - 1] - .08) target--
    },
    advance(ms, reduced) {
      const delta = target - position
      const step = Math.min(50, Math.max(0, ms)) * Math.max(1, 2 * Math.abs(delta) - 1) / 320
      position = reduced || Math.abs(delta) <= step ? target : position + Math.sign(delta) * step
      for (const group of groups) group.progress = clamp(position - group.level)
      return position !== target
    },
  }
}

// Retain screen-space offsets per grouping level. Starting every collision
// pass at raw coordinates makes densely packed neighbors swap places on zoom.
export function stableSeparation() {
  const layouts = new Map()
  return (pins, level, zoom) => {
    const previous = layouts.get(level)
    const delta = previous ? Math.abs(zoom - previous.zoom) : Infinity
    if (!delta && pins.every(pin => previous.offsets.get(pin.node ?? pin)?.size === pin.size)) {
      for (const pin of pins) {
        const offset = previous.offsets.get(pin.node ?? pin)
        pin.x += offset.x
        pin.y += offset.y
      }
      return
    }
    const keep = Math.exp(-delta * .75)
    const offsets = new WeakMap()
    for (const pin of pins) {
      const key = pin.node ?? pin
      const old = previous?.offsets.get(key)
      offsets.set(key, { x: pin.x, y: pin.y, size: pin.size })
      if (old && old.size === pin.size) {
        // Release displacement progressively as the map makes room.
        pin.x += old.x * keep
        pin.y += old.y * keep
      }
    }
    separate(pins)
    for (const pin of pins) {
      const offset = offsets.get(pin.node ?? pin)
      offset.x = pin.x - offset.x
      offset.y = pin.y - offset.y
    }
    layouts.set(level, { zoom, offsets })
  }
}
