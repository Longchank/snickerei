import { Matrix4, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { partBox, partQuat, partSize, toAxisBox } from './geometry'
import { overlapsOf } from './joints'
import { buildRoof, defaultRoof, roofBase, roofSummary, type RoofSettings } from './roof'
import type { Part, Vec3 } from './types'

function at(id: string, profileId: string, length: number, rotation: Part['rotation'], min: Vec3): Part {
  const p: Part = { id, name: id, profileId, length, position: [0, 0, 0], rotation }
  const b = toAxisBox(partBox(p))
  return { ...p, position: [0, 1, 2].map((i) => min[i] - b.min[i]) as Vec3 }
}
const world = (p: Part, local: Vec3) =>
  new Vector3(...local).applyMatrix4(new Matrix4().compose(new Vector3(...p.position), partQuat(p), new Vector3(1, 1, 1))).toArray() as Vec3
let n = 0
const ids = () => `r${n++}`
const tan = (d: number) => Math.tan((d * Math.PI) / 180)

// Two top plates 45×95 lying along x, 2400 long, 2000 apart outside to outside, tops at 1800
const near = at('near', 'konstruktion-45x95', 2400, [0, 0, 0], [0, 1755, 0])
const far = at('far', 'konstruktion-45x95', 2400, [0, 0, 0], [0, 1755, 1905])

describe('tak (owner 2026-12-13)', () => {
  it('finds the footprint and suggests a sadeltak along the long side', () => {
    const base = roofBase([near, far])!
    expect(base).toMatchObject({ x0: 0, x1: 2400, z0: 0, z1: 2000 })
    expect(base.top).toEqual({ x0: 1800, x1: 1800, z0: 1800, z1: 1800 })
    expect(base.inner.z0).toBe(95)
    expect(base.inner.z1).toBe(1905)
    const s = defaultRoof('t', base)
    expect(s).toMatchObject({ type: 'sadel', axis: 0, pitch: 27, ridge: true })
  })

  it('sadeltak: pairs at most 600 c/c, resting on the plates’ outer edges, up against the ridge board', () => {
    const s = defaultRoof('t', roofBase([near, far])!)
    const r = buildRoof(s, ids)
    expect(r.problem).toBeUndefined()
    expect(r.count).toBe(5) // (2400 − 45) / 600 → 4 gaps
    const rafters = r.parts.filter((p) => p.name.startsWith('Sparre'))
    const ridge = r.parts.find((p) => p.name === 'Nockbräda')!
    expect(rafters).toHaveLength(10)
    const [, , w] = partSize(rafters[0])
    for (const p of rafters) {
      expect(p.roof?.id).toBe('t')
      expect(p.ends).toEqual([{ plane: 'face', angle: 27 }, { plane: 'face', angle: -27 }])
      // Tail long point: 200 mm out from the wall, on the underside
      const tail = world(p, [0, 0, 0])
      expect(Math.abs(tail[2] - 1000)).toBeCloseTo(1200, 0)
      // Lowered by the bird's mouth: a seat over the plate's whole 95 mm top
      expect(tail[1]).toBeCloseTo(1800 - 95 * tan(27) - 200 * tan(27), 0)
      // Head long point: on top, against the ridge board's side, level with its top
      const head = world(p, [p.length, 0, w])
      expect(Math.abs(head[2] - 1000)).toBeCloseTo(22.5, 0)
      expect(head[1]).toBeCloseTo(toAxisBox(partBox(ridge)).max[1], 0)
      // The head cut is plumb: its other corner straight below
      const low = world(p, [p.length - w * tan(27), 0, 0])
      expect(low[2]).toBeCloseTo(head[2], 0)
      // No clash with the plates, the ridge or the rafter next to it
      expect(overlapsOf(p, [near, far, ridge])).toEqual([])
    }
    // The ridge board covers the whole plumb cut: 120 / cos 27° = 135 → 45x145
    expect(ridge.profileId).toBe('konstruktion-45x145')
    const rb = toAxisBox(partBox(ridge))
    const plumbLow = world(rafters[0], [rafters[0].length - w * tan(27), 0, 0])
    expect(rb.min[1]).toBeLessThanOrEqual(plumbLow[1] + 0.5)
    // Rafters flush with the gable ends
    const b = toAxisBox(partBox(ridge))
    expect(b.min[0]).toBeCloseTo(0, 1)
    expect(b.max[0]).toBeCloseTo(2400, 1)
    expect(roofSummary(s, r)).toMatch(/^5 par sparrar · .* mm · kapas 27° \/ 27° · fågelmun · nock 45x145$/)
  })

  it('sadeltak without a ridge board: the rafters meet in the middle', () => {
    const s = { ...defaultRoof('t', roofBase([near, far])!), ridge: false }
    const r = buildRoof(s, ids)
    expect(r.parts).toHaveLength(10)
    const [a, b] = r.parts
    expect(overlapsOf(a, [b])).toEqual([])
    const [, , w] = partSize(a)
    expect(world(a, [a.length, 0, w])[2]).toBeCloseTo(1000, 0)
    expect(world(b, [b.length, 0, w])[2]).toBeCloseTo(1000, 0)
  })

  it('pulpettak: one wall higher → slopes up to it, whole degrees, resting on both', () => {
    const high = at('high', 'konstruktion-45x95', 2400, [0, 0, 0], [0, 2255, 1905]) // top 2300
    const base = roofBase([near, high])!
    const s = defaultRoof('t', base)
    expect(s.type).toBe('pulpet')
    expect(s.highFar).toBe(true)
    expect(Number.isInteger(s.pitch)).toBe(true)
    const r = buildRoof(s, ids)
    expect(r.count).toBe(5)
    // The steepest whole degree that still reaches the high wall: a small bird's mouth there
    expect(r.highGap).toBeLessThanOrEqual(0)
    expect(r.highGap).toBeGreaterThan(-40)
    expect(r.highDeep).toBe(false)
    expect(r.parts[0].cutouts).toHaveLength(r.highGap! < 0 ? 2 : 1)
    for (const p of r.parts) expect(overlapsOf(p, [near, high])).toEqual([])
    // Too flat: the rafters would go into the high wall
    const flat = buildRoof({ ...s, pitch: s.pitch - 3 } as RoofSettings, ids)
    expect(flat.highGap).toBeLessThan(0)
  })

  it('refuses what it can’t build', () => {
    const s = defaultRoof('t', roofBase([near, far])!)
    expect(buildRoof({ ...s, pitch: 70 }, ids).problem).toMatch(/3–60/)
    expect(buildRoof({ ...s, profileId: 'plywood-12' }, ids).problem).toBeDefined()
  })

  it('the ridge board matches the plumb cut at any pitch', () => {
    for (const pitch of [5, 15, 27, 35, 45, 55]) {
      const s = { ...defaultRoof('t', roofBase([near, far])!), pitch }
      const r = buildRoof(s, ids)
      const ridge = r.parts.find((p) => p.name === 'Nockbräda')!
      const rb = toAxisBox(partBox(ridge))
      const rafter = r.parts.find((p) => p.name === 'Sparre 1a')!
      const [, , w] = partSize(rafter)
      const top = world(rafter, [rafter.length, 0, w])
      const low = world(rafter, [rafter.length - w * tan(pitch), 0, 0])
      expect(top[1]).toBeCloseTo(rb.max[1], 0)
      if (!r.ridgeShort) expect(rb.min[1]).toBeLessThanOrEqual(low[1] + 0.5)
      // The plumb face lies against the ridge board's side
      expect(Math.abs(top[2] - 1000)).toBeCloseTo(22.5, 0)
      expect(Math.abs(low[2] - 1000)).toBeCloseTo(22.5, 0)
    }
    // 45x120 at 60°: needs 240 mm, the widest is 220
    const steep = buildRoof({ ...defaultRoof('t', roofBase([near, far])!), pitch: 60 }, ids)
    expect(steep.ridgeProfileId).toBe('konstruktion-45x220')
    expect(steep.ridgeShort).toBe(20)
  })

  it('every rafter sits on its wall with a bird’s mouth, with or without an overhang', () => {
    for (const overhang of [200, 0]) {
      const s = { ...defaultRoof('t', roofBase([near, far])!), overhang }
      const r = buildRoof(s, ids)
      expect(r.seat).toBe(95)
      // 95 · sin 27° = 43 mm of the 120: more than a third, so the bar warns
      expect(r.mouthDeep).toBe(43)
      for (const p of r.parts.filter((q) => q.name.startsWith('Sparre'))) {
        const [m] = p.cutouts!
        // The corner of the cut: in line with the wall's outside, on the plate's top
        const c = world(p, [m.points[0][0], 0, m.points[0][1]])
        expect(c[1]).toBeCloseTo(1800, 0)
        expect(Math.min(Math.abs(c[2]), Math.abs(c[2] - 2000))).toBeCloseTo(0, 0)
        // The rafter rests on the plate, not in it
        expect(overlapsOf(p, [near, far])).toEqual([])
        expect(m.label).toBe(`Fågelmun 48 mm lodrätt × 95 mm vågrätt, ${overhang ? 224 : 0} mm från början (längs undersidan)`)
      }
      // Without an overhang the plumb end is the bird's mouth's plumb cut
      if (!overhang) {
        const p = r.parts[0]
        expect(Math.abs(world(p, [0, 0, 0])[2])).toBeCloseTo(0, 0)
      }
    }
  })

  it('the bird’s mouth covers the whole top of four 45×45 posts, even with 45×45 rafters', () => {
    const post = (id: string, x: number, z: number): Part => ({ id, name: id, profileId: 'konstruktion-45x45', length: 1800, position: [x, 0, z], rotation: [0, 0, 1] })
    const posts = [post('a', 0, 0), post('b', 1155, 0), post('c', 0, 755), post('d', 1155, 755)]
    for (const profileId of ['konstruktion-45x120', 'konstruktion-45x45']) {
      const s = { ...defaultRoof('t', roofBase(posts)!), profileId }
      const r = buildRoof(s, ids)
      expect(r.seat).toBe(45)
      for (const p of r.parts.filter((q) => q.name.startsWith('Sparre'))) {
        const pts = p.cutouts![0].points
        // Corner over the post's outer face, seat end over its inner face, both on its top
        const c = world(p, [pts[0][0], 0, pts[0][1]])
        const seatEnd = world(p, [pts[0][0] + (pts[0][1] / Math.sin((27 * Math.PI) / 180)) * Math.cos((27 * Math.PI) / 180), 0, 0])
        expect(c[1]).toBeCloseTo(1800, 0)
        expect(seatEnd[1]).toBeCloseTo(1800, 0)
        expect(Math.abs(seatEnd[2] - c[2])).toBeCloseTo(45, 0)
        expect(overlapsOf(p, posts)).toEqual([])
      }
    }
  })
  it('a level foot (vågrätt snitt): the rafters lie flat on the wall’s top from its outer edge, no takfot (owner 2026-12-19)', () => {
    const post = (id: string, x: number, z: number): Part => ({ id, name: id, profileId: 'konstruktion-45x45', length: 1800, position: [x, 0, z], rotation: [0, 0, 1] })
    const posts = [post('a', 0, 0), post('b', 1155, 0), post('c', 0, 755), post('d', 1155, 755)]
    for (const support of [[near, far], posts]) {
      for (const pitch of [27, 45, 60]) {
        const s: RoofSettings = { ...defaultRoof('t', roofBase(support)!), pitch, foot: 'level' }
        const r = buildRoof(s, ids)
        expect(r.problem).toBeUndefined()
        expect(r.seat).toBe(0)
        expect(r.mouthDeep).toBeUndefined()
        expect(roofSummary(s, r)).toContain(`kapas vågrätt / ${pitch}°`)
        const outer = support === posts ? [0, 800] : [0, 2000]
        for (const p of r.parts.filter((q) => q.name.startsWith('Sparre'))) {
          expect(p.cutouts).toBeUndefined()
          const w = 120
          const depth = w / tan(pitch)
          expect(p.ends![0]).toEqual({ plane: 'face', angle: -(90 - pitch) })
          // The cut face: from the top corner (on the wall's outer edge) to the underside, all at the wall's top
          const tip = world(p, [0, 0, w])
          const under = world(p, [depth, 0, 0])
          expect(tip[1]).toBeCloseTo(1800, 1)
          expect(under[1]).toBeCloseTo(1800, 1)
          expect(outer.some((o) => Math.abs(tip[2] - o) < 0.01)).toBe(true)
          expect(Math.abs(under[2] - tip[2])).toBeCloseTo(w / Math.sin((pitch * Math.PI) / 180), 1)
          expect(overlapsOf(p, support)).toEqual([])
        }
        const ridge = r.parts.find((q) => q.name === 'Nockbräda')!
        for (const p of r.parts.filter((q) => q.name.startsWith('Sparre'))) expect(overlapsOf(p, [ridge])).toEqual([])
      }
    }
  })

  it('a level foot on a pulpettak: the low wall gets the level cut, the walls’ pitch still fits', () => {
    const high = at('far', 'konstruktion-45x95', 2400, [0, 0, 0], [0, 2255, 1905])
    const s0 = defaultRoof('t', roofBase([near, high])!)
    const s: RoofSettings = { ...s0, foot: 'level' }
    const r = buildRoof(s, ids)
    expect(r.problem).toBeUndefined()
    for (const p of r.parts) {
      expect(p.ends![0]!.angle).toBeCloseTo(-(90 - s.pitch))
      expect(world(p, [0, 0, 120])[1]).toBeCloseTo(1800, 1)
      expect(overlapsOf(p, [near])).toEqual([])
    }
  })
})
