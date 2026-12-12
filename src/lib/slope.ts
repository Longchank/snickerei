/**
 * Lägg på sned yta (owner 2026-12-12: "cut a board at an angle, then screw
 * more material onto the slanted face"). Tapping the angled end cut of a
 * board while placing lays the new board flat on that cut face: along the
 * slope (a rafter on a post cut at 15°) or across it. Centred on the face.
 * The new board is tilted about the cut post's third axis (see `partQuat`).
 */
import { Matrix4, Vector3 } from 'three'
import { getProfile } from './catalog'
import { cutSetback } from './cuts'
import { partQuat, partSize, splitTilt } from './geometry'
import type { Placement } from './place'
import { worldAxisOf } from './place'
import type { Part, Vec3 } from './types'

type Axis = 0 | 1 | 2
const DEFAULT_LENGTH = 1000

const axisVec = (i: number) => new Vector3(i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0)

export interface SlopeFace {
  end: 0 | 1
  /** World point at the middle of the cut face */
  centre: Vector3
  /** Outward unit normal (world) */
  normal: Vector3
  /** World axis the face is tilted about (the board's axis lying in the face, square to the slope) */
  axis: Axis
  /** The face's size: along the slope and along `axis` */
  slopeLength: number
  width: number
}

/** The angled end-cut faces of a board, in world coordinates. */
export function slopeFaces(part: Part): SlopeFace[] {
  if (part.tilt || getProfile(part.profileId).kind !== 'board') return []
  const size = partSize(part)
  const m = new Matrix4().compose(new Vector3(...part.position), partQuat(part), new Vector3(1, 1, 1))
  const rot = new Matrix4().extractRotation(m)
  const out: SlopeFace[] = []
  ;(part.ends ?? [null, null]).forEach((cut, i) => {
    if (!cut?.angle) return
    const end = i as 0 | 1
    const cross: Axis = cut.plane === 'face' ? 2 : 1
    const third: Axis = cross === 2 ? 1 : 2
    const span = size[cross]
    const tan = Math.tan((Math.abs(cut.angle) * Math.PI) / 180)
    const sx = end === 0 ? 1 : -1
    const sc = cut.angle >= 0 ? 1 : -1
    // The material is where (distance from the end) > depth(cross); the outward normal is minus its gradient
    const n = axisVec(0).multiplyScalar(-sx).addScaledVector(axisVec(cross), sc * tan).normalize()
    const depth = cutSetback(part, cut) / 2
    const local = new Vector3()
    local.setComponent(0, end === 0 ? depth : size[0] - depth)
    local.setComponent(cross, span / 2)
    local.setComponent(third, size[third] / 2)
    out.push({
      end,
      centre: local.applyMatrix4(m),
      normal: n.applyMatrix4(rot).normalize(),
      axis: worldAxisOf(part.rotation, third),
      slopeLength: span / Math.cos(Math.atan(tan)),
      width: size[third],
    })
  })
  return out
}

/** The slanted face a tap hit: its normal is (nearly) the tapped face's normal. */
export function slopeFaceAt(part: Part, normal: Vec3): SlopeFace | null {
  const n = new Vector3(...normal).normalize()
  // A square face's normal is axis-aligned: not a slope
  if (Math.max(...normal.map(Math.abs)) / n.length() > 0.999) return null
  let best: SlopeFace | null = null
  let dot = 0.98
  for (const f of slopeFaces(part)) {
    const d = f.normal.dot(n)
    if (d > dot) [best, dot] = [f, d]
  }
  return best
}

/**
 * Boards laid on a slanted face: along the slope first, then across it.
 * Each lies with its wide face on the cut, centred on it.
 */
export function placeOnSlope(profileId: string, face: SlopeFace, length = DEFAULT_LENGTH): Placement[] {
  const prof = getProfile(profileId)
  const n = face.normal
  const across = axisVec(face.axis)
  // Down the slope, pointing upwards where it can (so the board reads "rising")
  let along = across.clone().cross(n).normalize()
  if (along.y < -1e-6 || (Math.abs(along.y) < 1e-6 && along.x + along.z < 0)) along.negate()
  const build = (ex: Vector3, ez: Vector3, note: 'slope' | 'across'): Placement => {
    const ey = n.clone()
    // Right-handed: z = x × y
    const z = ex.clone().cross(ey)
    if (z.dot(ez) < 0) ex = ex.clone().negate()
    const zz = ex.clone().cross(ey).normalize()
    const width = prof.kind === 'sheet' ? (prof.width ?? 0) : prof.width
    const origin = face.centre.clone().addScaledVector(ex, -length / 2).addScaledVector(zz, -width / 2)
    const r1 = (x: number) => Math.round(x * 10) / 10
    return {
      part: {
        profileId,
        length,
        position: origin.toArray().map(r1) as Vec3,
        ...splitTilt(ex, ey, zz, face.axis),
      },
      anchor: 'mid',
      note: note === 'slope' ? 'På den sneda ytan, längs lutningen' : 'På den sneda ytan, tvärs lutningen',
    }
  }
  return [build(along, across, 'slope'), build(across.clone(), along, 'across')]
}
