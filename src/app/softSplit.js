import { buildGroups, clamp, ringSlots, separate, smooth } from '../lib/bubbleLayout.mjs'
import { getAvatarUrl } from '../lib/avatar'
import styles from './page.module.css'

// A smooth union of circle distance fields makes a single continuous rim.
// Only rasterize the changing part of the map while bubbles are touching.
function liquid(canvas, drops, width, height) {
  canvas.hidden = !drops.length
  if (!drops.length) return
  const left = Math.max(0, Math.floor(Math.min(...drops.map(d => d.x - d.r)) - 12))
  const top = Math.max(0, Math.floor(Math.min(...drops.map(d => d.y - d.r)) - 12))
  const right = Math.min(width, Math.ceil(Math.max(...drops.map(d => d.x + d.r)) + 12))
  const bottom = Math.min(height, Math.ceil(Math.max(...drops.map(d => d.y + d.r)) + 12))
  const w = right - left, h = bottom - top
  if (w <= 0 || h <= 0) {
    canvas.hidden = true
    return
  }
  canvas.style.transform = `translate(${left}px,${top}px)`
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  const image = ctx.createImageData(w, h)
  const field = new Float32Array(w * h).fill(100)
  for (const { x, y, r } of drops) {
    const cx = x - left, cy = y - top, margin = r + 18
    for (let j = Math.max(0, Math.floor(cy - margin)); j < Math.min(h, cy + margin); j++) {
      const dy = (j - cy) ** 2
      for (let i = Math.max(0, Math.floor(cx - margin)); i < Math.min(w, cx + margin); i++) {
        const k = j * w + i
        const d = Math.sqrt((i - cx) ** 2 + dy) - r
        const blend = Math.max(0, 18 - Math.abs(field[k] - d))
        field[k] = Math.min(field[k], d) - blend * blend / 72
      }
    }
  }
  const pixels = image.data
  for (let k = 0; k < field.length; k++) {
    const d = field[k]
    if (d > .5) continue
    const inside = clamp(-d - 2.5)
    pixels[k * 4] = 255 - 21 * inside
    pixels[k * 4 + 1] = 255 - 11 * inside
    pixels[k * 4 + 2] = 255
    pixels[k * 4 + 3] = 255 * clamp(.5 - d)
  }
  ctx.putImageData(image, 0, 0)
}

export function mountBubbles(map, locations, { select, expand }) {
  const roots = buildGroups(locations)
  const layer = document.createElement('div')
  layer.className = styles.bubbles
  const canvas = document.createElement('canvas')
  canvas.setAttribute('aria-hidden', 'true')
  layer.append(canvas)
  map.getCanvasContainer().append(layer)
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
  const groups = []
  const coincident = new Map()
  let visible = new Set()
  let selected = false
  let pending = 0
  let last = 0

  function prepare(node) {
    if (node.children) {
      groups.push(node)
      node.children.forEach(prepare)
    } else {
      const key = node.coordinates.join()
      if (!coincident.has(key)) coincident.set(key, [])
      coincident.get(key).push(node)
    }
  }
  roots.forEach(prepare)
  for (const list of coincident.values()) {
    const slots = ringSlots(list.length)
    const rings = Math.max(...slots.map(([x, y]) => Math.hypot(x, y)))
    list.forEach((node, i) => {
      node.slot = slots[i]
      node.rings = rings
    })
  }

  function button(node) {
    const el = document.createElement('button')
    el.type = 'button'
    el.className = `maplibregl-marker ${styles.marker}`
    if (node.children) {
      el.classList.add('cluster-marker', styles.cluster)
      el.textContent = node.count
      el.setAttribute('aria-label', `Zoom to ${node.count} locations`)
    } else {
      const person = node.location.person
      el.dataset.personId = person.id
      el.setAttribute('aria-label', `${person.first_name} ${person.last_name}`)
      el.style.backgroundImage = `url("${getAvatarUrl(person.first_name, person.last_name, person.profile_picture_url)}")`
    }
    el.onclick = event => {
      event.stopPropagation()
      if (node.children) expand(node.coordinates, node.end)
      else select(node.location.person.id)
    }
    return el
  }

  function draw() {
    const width = layer.clientWidth, height = layer.clientHeight
    const base = width < 768 ? 50 : 70
    const center = map.getCenter().lng
    const pins = [], drops = [], next = new Set()
    function drop(x, y, r) {
      if (r > .5 && x > -r && x < width + r && y > -r && y < height + r) {
        drops.push({ x, y, r })
      }
    }
    function project(node) {
      const [lng, lat] = node.coordinates
      const point = map.project([lng + 360 * Math.round((center - lng) / 360), lat])
      node.x = point.x
      node.y = point.y
      node.size = base
      if (node.slot && node.rings) {
        const available = Math.min(width, height) - 32
        node.size = Math.max(28, Math.min(base, Math.floor(available / (2 * node.rings + 1)) - 6))
        node.x += node.slot[0] * (node.size + 6)
        node.y += node.slot[1] * (node.size + 6)
      }
      if (node.children && node.progress > 0) node.children.forEach(project)
      else pins.push(node)
    }
    roots.forEach(project)
    separate(pins)

    function paint(node, x, y, scale, alpha) {
      const p = node.progress || 0
      if (p > 0) {
        const u = smooth(0, 1, p)
        if (p < 1 && p < .56) {
          drop(x, y, base / 2 * (1 - smooth(.12, .56, p)))
        }
        for (const child of node.children) {
          const cx = x + (child.x - x) * u
          const cy = y + (child.y - y) * u
          const radius = Math.sqrt(u)
          if (p < .95) drop(cx, cy, child.size * radius / 2)
          paint(child, cx, cy, scale * radius, alpha * smooth(.18, .83, p))
        }
        alpha *= 1 - smooth(.05, .36, p)
        scale *= 1 - smooth(.1, .65, p)
      }
      if (alpha <= 0 || x < -base || x > width + base || y < -base || y > height + base) return
      const el = node.el ??= button(node)
      next.add(node)
      if (!visible.has(node)) layer.append(el)
      el.classList.toggle(styles.markerHighlighted, node.matches)
      el.style.width = el.style.height = node.size + 'px'
      el.style.transform = `translate3d(${x}px,${y}px,0) translate(-50%,-50%) scale(${scale})`
      el.style.opacity = alpha * (selected && !node.matches ? .3 : 1)
      el.disabled = alpha < .5
    }
    for (const root of roots) paint(root, root.x, root.y, 1, 1)
    for (const old of visible) if (!next.has(old)) old.el.remove()
    visible = next
    liquid(canvas, drops, width, height)
  }

  // Zoom drives the split in both directions. Settle fractional zoom stops so
  // nobody is left half faded or trapped under the parent after a pinch.
  function animate(now) {
    pending = 0
    const step = reduced.matches ? 1 : Math.max(0, Math.min(64, now - last)) / 440
    last = now
    let moving = false
    for (const group of groups) {
      const delta = group.target - group.progress
      if (Math.abs(delta) <= step) group.progress = group.target
      else {
        group.progress += Math.sign(delta) * step
        moving = true
      }
    }
    draw()
    if (moving) pending = requestAnimationFrame(animate)
  }

  function zoom(event) {
    const z = map.getZoom()
    for (const group of groups) {
      const amount = clamp((z - group.start) / (group.end - group.start))
      if (event?.type === 'zoom' && !reduced.matches) {
        // Resume from a settled endpoint instead of replaying a partial
        // transition on every notch of the wheel.
        const start = group.rest
        if (start > 0 && start < .5 && amount >= start) {
          group.target = (amount - start) / (1 - start)
        } else if (start >= .5 && start < 1 && amount <= start) {
          group.target = amount / start
        } else if (start > 0 && start < 1) {
          group.target = Math.round(start)
        } else {
          group.target = amount
        }
      } else {
        group.rest = amount
        group.target = Math.round(amount)
      }
      if (!event || reduced.matches) group.progress = group.target
    }
    if (!pending) {
      last = performance.now()
      pending = requestAnimationFrame(animate)
    }
  }
  function move() {
    if (!pending) draw()
  }
  zoom()
  map.on('move', move)
  map.on('zoom', zoom)
  map.on('zoomend', zoom)
  map.on('resize', move)
  return {
    highlight(id) {
      function mark(node) {
        if (node.children) {
          node.children.forEach(mark)
          node.matches = node.children.some(child => child.matches)
        } else node.matches = node.location.person.id === id
      }
      roots.forEach(mark)
      selected = roots.some(root => root.matches)
      draw()
    },
    remove() {
      cancelAnimationFrame(pending)
      map.off('move', move)
      map.off('zoom', zoom)
      map.off('zoomend', zoom)
      map.off('resize', move)
      layer.remove()
    },
  }
}
