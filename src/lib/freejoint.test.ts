import { Matrix4, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { buildBrace, defaultBrace } from './brace'
import { isCutAway } from './cuts'
import { partBox, partQuat, partSize, toAxisBox } from './geometry'
import { placeOnSlope, slopeFaces } from './slope'
import { planJoint, screwJoints, screwLines, type ScrewEdit } from './screws'
import type { Part, Vec3 } from './types'

function at(id: string, profileId: string, length: number, rotation: Part['rotation'], min: Vec3, extra: Partial<Part> = {}): Part {
  const p: Part = { id, name: id, profileId, length, position: [0, 0, 0], rotation, ...extra }
  const b = toAxisBox(partBox(p))
  return { ...p, position: [0, 1, 2].map((i) => min[i] - b.min[i]) as Vec3 }
}
const matrix = (p: Part) => new Matrix4().compose(new Vector3(...p.position), partQuat(p), new Vector3(1, 1, 1))
const world = (p: Part, local: Vec3) => new Vector3(...local).applyMatrix4(matrix(p)).toArray() as Vec3
const axis = (p: Part, k: 0 | 1 | 2) => new Vector3(k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0).applyQuaternion(partQuat(p)).toArray() as Vec3
/** A world point inside the part's wood */
function inWood(p: Part, w: Vec3): boolean {
  const l = new Vector3(...w).applyMatrix4(matrix(p).invert()).toArray() as Vec3
  const s = partSize(p)
  return l.every((v, i) => v > -0.5 && v < s[i] + 0.5) && !isCutAway(p, l)
}
const along = (a: Vec3, d: Vec3, k: number) => a.map((v, i) => v + d[i] * k) as Vec3
const UP: Part['rotation'] = [0, 0, 1]

describe('Ny fog on tilted parts (owner 2026-12-13)', () => {
  // A post whose top is cut 15°, and a board laid along the slanted cut
  const post = at('post', 'konstruktion-45x95', 1000, UP, [0, 0, 0], { ends: [null, { plane: 'face', angle: 15 }] })
  const board = { ...placeOnSlope('konstruktion-45x95', slopeFaces(post)[0])[0].part, id: 'board', name: 'board' } as Part

  it('screws down through a board lying on a slanted cut into the post', () => {
    const hit = world(board, [500, 45, 47.5])
    const plan = planJoint([post, board], 'board', hit, axis(board, 1), { count: 2 })!
    expect(plan).not.toBeNull()
    expect(plan.into.id).toBe('post')
    expect(plan.free).toBeDefined()
    expect(plan.t).toBeCloseTo(45, 0)
    expect(plan.depth).toBeGreaterThan(100)
    expect(plan.points).toHaveLength(2)
    expect(plan.poke).toBe(false)
    // Every screw: through the board, then into the post's wood
    for (const p of plan.points) {
      expect(inWood(board, along(p, plan.dir, 20))).toBe(true)
      expect(inWood(post, along(p, plan.dir, plan.t + 10))).toBe(true)
    }
  })

  it('is stored on the board and follows it', () => {
    const plan = planJoint([post, board], 'board', world(board, [500, 45, 47.5]), axis(board, 1))!
    const edits: Record<string, ScrewEdit> = { [plan.key]: { manual: true, free: plan.free } }
    const [j] = screwJoints([post, board], edits)
    expect(j.free).toBe(true)
    expect(j.key).toBe('board|post')
    expect(j.count).toBe(2)
    expect(j.canReverse).toBe(false)
    expect(j.predrill).not.toBeNull()
    j.points.forEach((p, k) => p.forEach((v, i) => expect(v).toBeCloseTo(plan.points[k][i], 0)))
    // Both moved 100 mm: the screws go with them
    const shift = (p: Part) => ({ ...p, position: [p.position[0] + 100, p.position[1], p.position[2]] as Vec3 })
    const [moved] = screwJoints([shift(post), shift(board)], edits)
    moved.points.forEach((p, k) => expect(p[0]).toBeCloseTo(plan.points[k][0] + 100, 0))
    expect(moved.depth).toBeCloseTo(j.depth, 0)
  })

  it('straight joints between square boards stay as before (no angled storage)', () => {
    const a = at('a', 'konstruktion-45x95', 600, [0, 0, 0], [0, 45, 0])
    const b = at('b', 'konstruktion-45x95', 600, [0, 0, 0], [0, 0, 0])
    const plan = planJoint([a, b], 'a', [300, 90, 47.5], [0, 1, 0])!
    expect(plan.into.id).toBe('b')
    expect(plan.free).toBeUndefined()
  })

  describe('into a Snedslå', () => {
    const left = at('left', 'konstruktion-45x70', 800, UP, [0, 0, 0])
    const right = at('right', 'konstruktion-45x70', 800, UP, [645, 0, 0])
    const brace = buildBrace(left, right, defaultBrace(left, right)!, { id: 'br', name: 'Snedslå' }).part!
    const parts = [left, right, brace]
    // Where the brace meets the left leg: the middle of its end cut, on the leg's inner face (x = 45)
    const ends = [0, 1].map((k) => world(brace, [k ? brace.length : 0, 22.5, 35]))
    const low = ends.reduce((m, e) => (Math.abs(e[0] - 45) < Math.abs(m[0] - 45) ? e : m))

    it('through a leg from its outside into the brace', () => {
      const hit: Vec3 = [0, low[1], 35]
      const plan = planJoint(parts, 'left', hit, [-1, 0, 0], { count: 2 })!
      expect(plan).not.toBeNull()
      expect(plan.into.id).toBe('br')
      expect(plan.free).toBeDefined()
      expect(plan.t).toBeCloseTo(45, 0)
      expect(plan.depth).toBeGreaterThan(20)
      for (const p of plan.points) expect(inWood(brace, along(p, plan.dir, plan.t + 5))).toBe(true)
      // Stored, it replaces nothing else and draws through the leg into the brace
      const joints = screwJoints(parts, { [plan.key]: { manual: true, free: plan.free } })
      expect(joints).toHaveLength(1)
      expect(screwLines(joints[0])).toHaveLength(plan.points.length)
    })

    it('nothing behind: no joint', () => {
      expect(planJoint(parts, 'left', [0, 790, 35], [-1, 0, 0])).toBeNull()
    })
  })
})
