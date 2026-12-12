import { Box3, Euler, Matrix4, Quaternion, Vector3 } from 'three'
import { getProfile } from './catalog'
import type { Part, QuarterTurns, Vec3 } from './types'

export function partSize(part: Part): Vec3 {
  const prof = getProfile(part.profileId)
  return [part.length, prof.thickness, prof.kind === 'sheet' ? (part.width ?? prof.width) : prof.width]
}

export function eulerOf(rot: QuarterTurns): Euler {
  return new Euler(rot[0] * (Math.PI / 2), rot[1] * (Math.PI / 2), rot[2] * (Math.PI / 2), 'XYZ')
}

/** The part's full orientation: its quarter turns, then any tilt (braces). */
export function partQuat(part: Part): Quaternion {
  const q = new Quaternion().setFromEuler(eulerOf(part.rotation))
  if (!part.tilt?.deg) return q
  const n = part.tilt.axis
  const axis = new Vector3(n === 0 ? 1 : 0, n === 1 ? 1 : 0, n === 2 ? 1 : 0)
  return new Quaternion().setFromAxisAngle(axis, (part.tilt.deg * Math.PI) / 180).multiply(q)
}

/**
 * A part whose local axes point along ex, ey, ez (world unit vectors, right-handed),
 * where the tilt is about world axis `axis` (ex and one of ey/ez lie across it):
 * split into quarter turns plus a tilt of at most ±45°.
 */
export function splitTilt(ex: Vector3, ey: Vector3, ez: Vector3, axis: 0 | 1 | 2): Pick<Part, 'rotation' | 'tilt'> {
  const N = new Vector3(axis === 0 ? 1 : 0, axis === 1 ? 1 : 0, axis === 2 ? 1 : 0)
  const q = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(ex, ey, ez))
  // A local axis lying across the tilt axis, and the axis-aligned direction closest to it
  const V = [ex, ey, ez].reduce((m, v) => (Math.abs(v.dot(N)) < Math.abs(m.dot(N)) ? v : m))
  let U = new Vector3()
  let best = -Infinity
  for (const i of [0, 1, 2])
    for (const s of [1, -1]) {
      if (i === axis) continue
      const v = new Vector3(i === 0 ? s : 0, i === 1 ? s : 0, i === 2 ? s : 0)
      if (v.dot(V) > best) [best, U] = [v.dot(V), v]
    }
  const theta = Math.atan2(U.clone().cross(V).dot(N), U.dot(V))
  const q0 = new Quaternion().setFromAxisAngle(N, -theta).multiply(q)
  const e = new Euler().setFromQuaternion(q0, 'XYZ')
  const rotation = [e.x, e.y, e.z].map((r) => (((Math.round(r / (Math.PI / 2)) % 4) + 4) % 4)) as QuarterTurns
  const deg = Math.round(((theta * 180) / Math.PI) * 1000) / 1000
  return { rotation, tilt: deg ? { axis, deg } : undefined }
}

/** World-space axis-aligned bounding box of a part. */
export function partBox(part: Part): Box3 {
  const [l, t, w] = partSize(part)
  const m = new Matrix4().compose(new Vector3(...part.position), partQuat(part), new Vector3(1, 1, 1))
  const box = new Box3(new Vector3(0, 0, 0), new Vector3(l, t, w)).applyMatrix4(m)
  // Remove floating-point noise from the 90° rotations
  box.min.set(round(box.min.x), round(box.min.y), round(box.min.z))
  box.max.set(round(box.max.x), round(box.max.y), round(box.max.z))
  return box
}

/** World size (x, y, z) of a part after rotation. */
export function worldSize(part: Part): Vec3 {
  const s = partBox(part).getSize(new Vector3())
  return [s.x, s.y, s.z]
}

/**
 * Rotate a part a quarter turn around a world axis while keeping the minimum
 * corner of its bounding box in place, so it doesn't jump across the scene.
 */
export function rotatePart(part: Part, axis: 0 | 1 | 2): Part {
  const before = partBox(part).min
  const q = new Quaternion().setFromEuler(eulerOf(part.rotation))
  const turn = new Quaternion().setFromAxisAngle(
    new Vector3(axis === 0 ? 1 : 0, axis === 1 ? 1 : 0, axis === 2 ? 1 : 0),
    Math.PI / 2,
  )
  const e = new Euler().setFromQuaternion(turn.multiply(q), 'XYZ')
  const rotation = [e.x, e.y, e.z].map((a) => (((Math.round(a / (Math.PI / 2)) % 4) + 4) % 4)) as QuarterTurns
  const rotated: Part = { ...part, rotation }
  const after = partBox(rotated).min
  return {
    ...rotated,
    position: [
      round(part.position[0] + before.x - after.x),
      round(part.position[1] + before.y - after.y),
      round(part.position[2] + before.z - after.z),
    ],
  }
}

export function round(v: number, step = 0.5): number {
  return Math.round(v / step) * step || 0
}

export interface AxisBox {
  min: Vec3
  max: Vec3
}

/**
 * Snap a moving box to nearby parts: for each active axis, if one of its faces
 * is within `threshold` of a face of a neighbouring part (touching or flush),
 * return the offset that lines them up. Only parts within `reach` of the
 * moving box count, so far-away parts don't pull it around.
 */
export function snapOffset(
  box: AxisBox,
  others: AxisBox[],
  axes: [boolean, boolean, boolean],
  threshold: number,
  reach = 300,
): Vec3 {
  const near = others.filter((o) =>
    [0, 1, 2].every((i) => o.min[i] - reach <= box.max[i] && o.max[i] + reach >= box.min[i]),
  )
  return [0, 1, 2].map((i) => {
    if (!axes[i]) return 0
    let best = 0
    let bestDist = threshold
    for (const o of near) {
      for (const target of [o.min[i], o.max[i]]) {
        for (const edge of [box.min[i], box.max[i]]) {
          const d = target - edge
          if (Math.abs(d) < bestDist) {
            bestDist = Math.abs(d)
            best = d
          }
        }
      }
    }
    return best
  }) as Vec3
}

export function toAxisBox(box: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } }): AxisBox {
  return { min: [box.min.x, box.min.y, box.min.z], max: [box.max.x, box.max.y, box.max.z] }
}
