import { Matrix4, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { partBox, partQuat, toAxisBox } from './geometry'
import { overlapsOf } from './joints'
import { placeOnSlope, slopeFaceAt, slopeFaces } from './slope'
import type { Part, Vec3 } from './types'

function at(id: string, profileId: string, length: number, rotation: Part['rotation'], min: Vec3, extra: Partial<Part> = {}): Part {
  const p: Part = { id, name: id, profileId, length, position: [0, 0, 0], rotation, ...extra }
  const b = toAxisBox(partBox(p))
  return { ...p, position: [0, 1, 2].map((i) => min[i] - b.min[i]) as Vec3 }
}
function world(p: Part, local: Vec3): Vector3 {
  const m = new Matrix4().compose(new Vector3(...p.position), partQuat(p), new Vector3(1, 1, 1))
  return new Vector3(...local).applyMatrix4(m)
}

// A post 45×95 standing, its top (end 1) cut 15° — like a post under a sloping roof
const post = at('post', 'konstruktion-45x95', 1000, [0, 0, 1], [0, 0, 0], { ends: [null, { plane: 'face', angle: 15 }] })

describe('lägg på sned yta (owner 2026-12-12)', () => {
  it('finds the slanted top of the post, tilted 15°', () => {
    const faces = slopeFaces(post)
    expect(faces).toHaveLength(1)
    const f = faces[0]
    expect(f.end).toBe(1)
    // Mostly up, 15° off vertical
    expect((Math.acos(f.normal.y) * 180) / Math.PI).toBeCloseTo(15, 1)
    // A tap with that normal finds it; a square face's normal doesn't
    expect(slopeFaceAt(post, f.normal.toArray() as Vec3)).not.toBeNull()
    expect(slopeFaceAt(post, [0, 1, 0])).toBeNull()
  })

  it('lays a board along the slope, flat on the cut and centred on it', () => {
    const f = slopeFaces(post)[0]
    const [along, across] = placeOnSlope('konstruktion-45x95', f)
    const p = { ...along.part, id: 'r', name: 'r' } as Part
    expect(along.note).toMatch(/längs lutningen/)
    // Its lower face lies in the cut's plane; the upper face 45 mm above it
    const dist = (v: Vector3) => v.clone().sub(f.centre).dot(f.normal)
    for (const local of [[0, 0, 0], [1000, 0, 0], [0, 0, 95], [1000, 0, 95]] as Vec3[]) expect(dist(world(p, local))).toBeCloseTo(0, 0)
    expect(dist(world(p, [500, 45, 47.5]))).toBeCloseTo(45, 0)
    // Centred on the face; rising 15°
    expect(world(p, [500, 0, 47.5]).distanceTo(f.centre)).toBeLessThan(1)
    const dir = world(p, [1, 0, 0]).sub(world(p, [0, 0, 0]))
    expect((Math.asin(Math.abs(dir.y)) * 180) / Math.PI).toBeCloseTo(15, 1)
    // Resting on the post is no collision
    expect(overlapsOf(p, [post])).toEqual([])
    // Across: level, along the post's other horizontal axis
    const q = { ...across.part, id: 'a', name: 'a' } as Part
    const dir2 = world(q, [1, 0, 0]).sub(world(q, [0, 0, 0]))
    expect(Math.abs(dir2.y)).toBeLessThan(1e-6)
    expect(overlapsOf(q, [post])).toEqual([])
  })
})
