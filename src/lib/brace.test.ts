import { Matrix4, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { braceKind, braceSides, buildBrace, defaultBrace, followBraces, remapBrace } from './brace'
import { cutSetback, isCutAway } from './cuts'
import { planScrews, screwClashes, screwJoints, screwLines } from './screws'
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

describe('snedslå between two boards opposite each other (owner 2026-12-12)', () => {
  // Two legs 45×70 standing, 600 mm apart (x 0..45 and 645..690), 800 high, both z 0..70
  const left = at('left', 'konstruktion-45x70', 800, UP, [0, 0, 0])
  const right = at('right', 'konstruktion-45x70', 800, UP, [645, 0, 0])

  it('is offered for parallel boards facing each other, not for boards side by side or apart in two ways', () => {
    expect(braceKind(left, right)).toBe('parallel')
    expect(braceKind(beam, post)).toBe('corner')
    const touching = at('t', 'konstruktion-45x70', 800, UP, [45, 0, 0])
    expect(braceKind(left, touching)).toBeNull()
    const offset = at('o', 'konstruktion-45x70', 800, UP, [645, 0, 500])
    expect(braceKind(left, offset)).toBeNull()
  })

  it('goes from low on one leg to high on the other, both ends cut flush against the inner faces', () => {
    const s = defaultBrace(left, right)!
    expect(s.a).toBeLessThan(s.b)
    const r = buildBrace(left, right, s, base)
    const p = r.part!
    expect(r.kind).toBe('parallel')
    const [a, b] = p.ends!.map((e) => e!.angle)
    expect(a).toBeCloseTo(-b, 5)
    expect(Math.abs(a)).toBeGreaterThan(10)
    const [L, T, W] = partSize(p)
    const crossAxis = p.ends![0]!.plane === 'face' ? 2 : 1
    const span = [L, T, W][crossAxis]
    const d = cutSetback(p, p.ends![0]!)
    const edge = (x: number, c: number): Vec3 => (crossAxis === 2 ? [x, 0, c] : [x, c, 0])
    // Every corner of both end cuts lies on a leg's inner face
    expect(world(p, edge(0, 0))[0]).toBeCloseTo(45, 0)
    expect(world(p, edge(d, span))[0]).toBeCloseTo(45, 0)
    expect(world(p, edge(L, span))[0]).toBeCloseTo(645, 0)
    expect(world(p, edge(L - d, 0))[0]).toBeCloseTo(645, 0)
    // Centre of the ends at the chosen heights
    expect((world(p, edge(0, 0))[1] + world(p, edge(d, span))[1]) / 2).toBeCloseTo(s.a, 0)
    expect((world(p, edge(L, span))[1] + world(p, edge(L - d, 0))[1]) / 2).toBeCloseTo(s.b, 0)
    // Within the legs' height, flush across the plane, no clash with the legs
    const bb = box(p)
    expect(bb.min[1]).toBeGreaterThanOrEqual(-0.5)
    expect(bb.max[1]).toBeLessThanOrEqual(800.5)
    expect(bb.min[2]).toBeCloseTo(0, 0)
    expect(bb.max[2]).toBeCloseTo(70, 0)
    expect(overlapsOf(p, [left, right])).toEqual([])
  })

  it('leans the other way when the heights swap; refuses past the end or too flat', () => {
    const s = defaultBrace(left, right)!
    const back = buildBrace(left, right, { ...s, a: s.b, b: s.a }, base).part!
    // Starts high at the left leg's face, ends low at the right leg's
    const [L] = partSize(back)
    const startY = world(back, [0, 0, 0])[1]
    const endY = world(back, [L, 0, 0])[1]
    expect(world(back, [0, 0, 0])[0]).toBeCloseTo(45, 0)
    expect(startY).toBeGreaterThan(endY + 300)
    expect(overlapsOf(back, [left, right])).toEqual([])
    expect(buildBrace(left, right, { ...s, b: 790 }, base).problem).toMatch(/förbi/)
    expect(buildBrace(left, right, { ...s, a: 400, b: 420 }, base).problem).toMatch(/luta/)
  })

  it('follows the legs when one moves', () => {
    const s = defaultBrace(left, right)!
    const p = buildBrace(left, right, s, base).part!
    const moved = { ...right, position: [right.position[0] + 100, right.position[1], right.position[2]] as Vec3 }
    const after = followBraces([left, right, p], [left, moved, p])
    expect(after[2].length).toBeGreaterThan(p.length)
  })
})

describe('screws in a snedslå (owner 2026-12-12)', () => {
  const left = at('left', 'konstruktion-45x70', 800, UP, [0, 0, 0])
  const right = at('right', 'konstruktion-45x70', 800, UP, [645, 0, 0])
  /** A world point inside the brace's wood (not outside its box, not cut away) */
  function inBrace(p: Part, w: Vec3): boolean {
    const m = new Matrix4().compose(new Vector3(...p.position), partQuat(p), new Vector3(1, 1, 1)).invert()
    const l = new Vector3(...w).applyMatrix4(m).toArray() as Vec3
    const s = partSize(p)
    return l.every((v, i) => v > -0.5 && v < s[i] + 0.5) && !isCutAway(p, l)
  }
  const cases: [string, Part, Part][] = [
    ['two legs opposite each other', left, right],
    ['a post under a beam', beam, post],
  ]
  for (const [name, A, B] of cases)
    it(`${name}: through each board from outside, every screw ends inside the brace`, () => {
      const brace = buildBrace(A, B, defaultBrace(A, B)!, base).part!
      const joints = screwJoints([A, B, brace], {}, { all: true }).filter((j) => j.into.id === 'br')
      expect(joints.map((j) => j.through.id).sort()).toEqual([A.id, B.id].sort())
      for (const j of joints) {
        expect(j.into.id).toBe('br')
        expect(j.count).toBeGreaterThanOrEqual(2)
        expect(j.predrill).not.toBeNull()
        expect(j.canReverse).toBe(false)
        for (const line of screwLines(j)) {
          // Starts on the board's outer face, crosses it, ends in the brace's wood
          const tb = box(j.through)
          const enter = line.a.map((v, i) => v + j.dir[i] * (j.t + 2)) as Vec3
          expect(inBrace(brace, enter)).toBe(true)
          expect(inBrace(brace, line.b)).toBe(true)
          expect(tb.min.every((v, i) => line.a[i] >= v - 0.5 && line.a[i] <= tb.max[i] + 0.5)).toBe(true)
        }
      }
      expect(screwClashes(joints)).toEqual([])
    })

  it('are opt-in like other joints, and "Fyll i" for the brace takes them in', () => {
    const brace = buildBrace(left, right, defaultBrace(left, right)!, base).part!
    const parts = [left, right, brace]
    expect(screwJoints(parts, {})).toEqual([])
    const plan = planScrews(parts, {}, [], new Set(['br']))
    expect(Object.keys(plan).sort()).toEqual(['left|br', 'right|br'])
    expect(screwJoints(parts, plan)).toHaveLength(2)
  })
})
