import assert from 'node:assert/strict'
import test from 'node:test'
import { buildGroups, cityZoom, ringSlots, separate, splitTimeline, stableSeparation } from '../src/lib/bubbleLayout.mjs'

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

test('reversing a merge retraces the current split without resetting it', () => {
  const group = { start: 6, end: 10 }
  const timeline = splitTimeline([group], 10)
  timeline.aim(7)
  timeline.advance(40)
  const previous = group.progress
  timeline.advance(40)
  const interrupted = group.progress
  assert.ok(interrupted > 0 && interrupted < previous && previous < 1)
  timeline.aim(9)
  timeline.advance(0)
  assert.equal(group.progress, interrupted)
  timeline.advance(40)
  assert.equal(group.progress, previous)
})

test('small corrections around a boundary leave a settled group intact', () => {
  const group = { start: 4, end: 5 }
  const timeline = splitTimeline([group], 4)
  for (const z of [4.52, 4.48, 4.55]) {
    timeline.aim(z)
    assert.equal(timeline.advance(16), false)
    assert.equal(group.progress, 0)
  }
  timeline.aim(5)
  assert.equal(timeline.advance(0, true), false)
  assert.equal(group.progress, 1)
  timeline.aim(4.47)
  assert.equal(timeline.advance(16), false)
  assert.equal(group.progress, 1)
})

test('fast zoom across multiple levels never paints two nested splits at once', () => {
  const groups = Array.from({ length: 9 }, (_, start) => ({ start, end: start + 1 }))
  const timeline = splitTimeline(groups, 0)
  for (const [zoom, frames] of [[10, 6], [0, 3], [10, 60], [0, 60]]) {
    timeline.aim(zoom)
    for (let i = 0; i < frames; i++) {
      timeline.advance(16)
      for (let j = 1; j < groups.length; j++) {
        assert.ok(groups[j].progress === 0 || groups[j - 1].progress === 1)
      }
    }
    if (frames === 60) assert.ok(groups.every(group => group.progress === (zoom ? 1 : 0)))
  }
})

test('dense nearby pins retain their neighbors through small zoom reversals and pans', () => {
  const place = stableSeparation()
  const nodes = Array.from({ length: 53 }, (_, i) => ({ i }))
  let previous
  for (const z of [10, 10.01, 10.02, 10.01, 10, 10]) {
    const pins = nodes.map(node => ({
      node, size: 70,
      x: 50 * Math.sin(node.i * 31) * 2 ** (z - 10),
      y: 60 * Math.cos(node.i * 17) * 2 ** (z - 10),
    }))
    place(pins, 3, z)
    if (previous) {
      for (const pin of pins) {
        const last = previous.get(pin.node)
        assert.ok(Math.hypot(pin.x - last.x, pin.y - last.y) < 25)
      }
    }
    previous = new Map(pins.map(pin => [pin.node, { ...pin }]))
    for (const pin of pins) {
      pin.x = 50 * Math.sin(pin.node.i * 31) * 2 ** (z - 10) + 75
      pin.y = 60 * Math.cos(pin.node.i * 17) * 2 ** (z - 10)
    }
    place(pins, 3, z)
    for (const pin of pins) {
      const last = previous.get(pin.node)
      assert.ok(Math.hypot(pin.x - 75 - last.x, pin.y - last.y) < 1e-6)
    }
  }
})
