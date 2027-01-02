import assert from 'node:assert/strict'
import test from 'node:test'
import { buildGroups, cityZoom, ringSlots, separate } from '../src/lib/bubbleLayout.mjs'

const paris = { longitude: 2.35, latitude: 48.85 }

test('53 co-located contacts unfold at city scale without moving their coordinates', () => {
  const locations = Array.from({ length: 53 }, (_, id) => ({ ...paris, id }))
  const roots = buildGroups(locations)
  assert.equal(roots.length, 1)
  const [root] = roots
  assert.equal(root.count, 53)
  assert.equal(root.start, 6)
  assert.equal(root.end, cityZoom)
  assert.deepEqual(new Set(root.children.map(child => child.location)), new Set(locations))
  for (const child of root.children) assert.deepEqual(child.coordinates, [2.35, 48.85])
})

test('nested clusters preserve every location through successive splits', () => {
  const locations = [paris, paris, { ...paris, longitude: 3 }, { ...paris, longitude: 19 }]
  function check(node, birth = 0) {
    if (!node.children) return 1
    assert.ok(node.start >= birth && node.end > node.start && node.end <= cityZoom)
    assert.equal(node.children.reduce((n, child) => n + check(child, node.end), 0), node.count)
    return node.count
  }
  assert.equal(buildGroups(locations).reduce((n, root) => n + check(root), 0), 4)
  assert.deepEqual(buildGroups([]), [])
})

test('ring layouts leave room for each pin, including partial outer rings', () => {
  for (const count of [1, 2, 3, 4, 7, 19, 32, 53, 64, 119]) {
    const slots = ringSlots(count)
    assert.equal(slots.length, count)
    for (const [i, [x, y]] of slots.entries()) {
      for (const [a, b] of slots.slice(i + 1)) assert.ok(Math.hypot(x - a, y - b) > .999)
    }
  }
})

test('adjacent locations separate while isolated pins stay anchored', () => {
  const pins = [0, 1, 2, 500].map(x => ({ x, y: 0, size: 70 }))
  separate(pins)
  assert.equal(pins.at(-1).x, 500)
  for (let i = 1; i < pins.length; i++) assert.ok(pins[i].x - pins[i - 1].x >= 74)
})
