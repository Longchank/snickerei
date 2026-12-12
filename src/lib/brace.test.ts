import { Matrix4, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { braceSides, buildBrace, defaultBrace, followBraces, remapBrace } from './brace'
import { cutSetback } from './cuts'
import { partBox, partQuat, partSize, toAxisBox } from './geometry'
import { overlapsOf } from './joints'
import type { Part, Vec3 } from './types'

const box = (p: Part) => toAxisBox(partBox(p))
function at(id: string, profileId: string, length: number, rotation: Part['rotation'], min: Vec3): Part {
  const p: Part = { id, name: id, profileId, length, position: [0, 0, 0], rotation }
  const b = box(p)
  return { ...p, position: [0, 1, 2].map((i) => min[i] - b.min[i]) as Vec3 }
}
const UP: Part['rotation'] = [0, 0, 1]
/** A local point of a part in world coordinates */
function world(p: Part, local: Vec3): Vec3 {
  const m = new Matrix4().compose(new Vector3(...p.position), partQuat(p), new Vector3(1, 1, 1))
  return new Vector3(...local).applyMatrix4(m).toArray() as Vec3
}
const near = (a: Vec3, b: Vec3, tol = 0.6) => a.forEach((v, i) => expect(Math.abs(v - b[i])).toBeLessThan(tol))

// A post (45×70 standing, x 0..45, z 0..70) with a beam lying on top (x 0..1000, y 1000..1045)
const post = at('post', 'konstruktion-45x70', 1000, UP, [0, 0, 0])
const beam = at('beam', 'konstruktion-45x70', 1000, [0, 0, 0], [0, 1000, 0])
const base = { id: 'br', name: 'Snedsträva' }

describe('snedsträva (owner 2026-12-12: in the plane, two distances from the corner)', () => {
  it('finds the inner corner under the beam, beside the post', () => {
    const sides = braceSides(beam, post)
    expect(sides).toHaveLength(1)
    expect(sides[0]).toMatchObject({ u: 0, v: 1, n: 2, su: 1, sv: -1, cu: 45, cv: 1000 })
  })

  it('reaches from 300 mm along the beam to 300 mm down the post, both ends cut flush at 45°', () => {
    const s = defaultBrace(beam, post)!
    expect(s).toMatchObject({ a: 300, b: 300, profileId: 'konstruktion-45x70' })
    const r = buildBrace(beam, post, s, base)
    const p = r.part!
    expect(p.length).toBeCloseTo(Math.hypot(300, 300), 0)
    expect(p.ends!.map((e) => e!.angle)).toEqual([45, 45])
    const [L, T, W] = partSize(p)
    // The outer (long) edge runs from the post's face 300 mm down to the beam 300 mm out
    near(world(p, [0, 0, 0]).slice(0, 2) as Vec3, [45, 700, 0])
    near(world(p, [L, 0, 0]).slice(0, 2) as Vec3, [345, 1000, 0])
    // The inner edge, after the cuts, lies on the same two faces
    const crossAxis = p.ends![0]!.plane === 'face' ? 2 : 1
    const span = [L, T, W][crossAxis]
    const inner = (x: number): Vec3 => (crossAxis === 2 ? [x, 0, span] : [x, span, 0])
    const d = cutSetback(p, p.ends![0]!)
    expect(world(p, inner(d))[0]).toBeCloseTo(45, 0)
    expect(world(p, inner(L - d))[1]).toBeCloseTo(1000, 0)
    // Flush with the post and beam across the plane (both 70 deep)
    const b = box(p)
    expect(b.min[2]).toBeCloseTo(0, 0)
    expect(b.max[2]).toBeCloseTo(70, 0)
  })

  it('is no collision with the boards it braces', () => {
    const p = buildBrace(beam, post, defaultBrace(beam, post)!, base).part!
    expect(overlapsOf(p, [post, beam])).toEqual([])
  })

  it('still collides with a board it really goes through', () => {
    const p = buildBrace(beam, post, defaultBrace(beam, post)!, base).part!
    // A rail across the middle of the brace
    const rail = at('rail', 'konstruktion-45x70', 400, [0, 0, 0], [0, 830, 0])
    expect(overlapsOf(p, [post, beam, rail]).map((o) => o.other.id)).toEqual(['rail'])
  })

  it('unequal distances give unequal end cuts; too far is refused', () => {
    const r = buildBrace(beam, post, { ...defaultBrace(beam, post)!, a: 300, b: 600 }, base)
    // Steep brace: long cut on the post end, short on the beam end
    expect(r.part!.ends!.map((e) => e!.angle)).toEqual([63.4, 26.6])
    expect(Math.round(r.angle)).toBe(63)
    const far = buildBrace(beam, post, { ...defaultBrace(beam, post)!, a: 1200 }, base)
    expect(far.part).toBeNull()
    expect(far.problem).toMatch(/för kort/)
  })

  it('a post in the middle of a beam has two sides; the brace can go on either', () => {
    const mid = at('mid', 'konstruktion-45x70', 1000, UP, [480, 0, 0])
    const sides = braceSides(beam, mid)
    expect(sides).toHaveLength(2)
    // The outer edge meets the beam 280 mm out (what fits on the short side) on one side of the post and on the other
    const ends = [0, 1].map((side) => {
      const p = buildBrace(beam, mid, { ...defaultBrace(beam, mid)!, side }, base).part!
      return Math.round(world(p, [p.length, 0, 0])[0])
    })
    expect(ends.sort((a, b) => a - b)).toEqual([200, 805])
    for (const side of [0, 1]) {
      const p = buildBrace(beam, mid, { ...defaultBrace(beam, mid)!, side }, base).part!
      expect(overlapsOf(p, [beam, mid])).toEqual([])
    }
  })

  it('boards that are parallel or apart get no brace', () => {
    const other = at('o', 'konstruktion-45x70', 1000, UP, [600, 0, 500])
    expect(braceSides(beam, other)).toEqual([])
    const parallel = at('p', 'konstruktion-45x70', 1000, [0, 0, 0], [0, 0, 0])
    expect(braceSides(beam, parallel)).toEqual([])
  })
})

describe('a brace follows its boards', () => {
  const brace = buildBrace(beam, post, defaultBrace(beam, post)!, base).part!
  const before = [post, beam, brace]

  it('moves with them and rebuilds when the post gets taller', () => {
    const taller = { ...post, length: 1200 }
    const raised = { ...beam, position: [beam.position[0], beam.position[1] + 200, beam.position[2]] as Vec3 }
    const after = followBraces(before, [taller, raised, brace])
    const p = after[2]
    expect(p).not.toBe(brace)
    // Still 300 mm along each board from the corner, now 200 mm higher
    near(world(p, [p.length, 0, 0]).slice(0, 2) as Vec3, [345, 1200, 0])
    expect(overlapsOf(p, [taller, raised])).toEqual([])
  })

  it('is left alone when its boards are unchanged, and loses its settings when a board is gone', () => {
    expect(followBraces(before, before)).toBe(before)
    const after = followBraces(before, [beam, brace])
    expect(after[1].brace).toBeUndefined()
    expect(after[1].tilt).toEqual(brace.tilt)
  })

  it('a copy braces the copied boards, or becomes a plain board without them', () => {
    expect(remapBrace(brace, new Map([['post', 'p2'], ['beam', 'b2']]))!.of).toEqual(['b2', 'p2'])
    expect(remapBrace(brace, new Map([['br', 'x']]))).toBeUndefined()
  })
})
