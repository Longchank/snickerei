/**
 * Snedsträva — a diagonal brace between two boards that meet at a right
 * angle (owner 2026-12-12: "in the plane, two distances from the corner").
 *
 * The brace lies in the plane of the two boards, between them. Its outer
 * long edge runs from `a` mm along board A (measured from the inner corner)
 * to `b` mm along board B; both ends are cut flush with the faces they meet.
 * The length is measured on that outer (long) edge, like every angled cut.
 *
 * The brace is the one kind of part that isn't axis-aligned: it keeps its
 * quarter-turn `rotation` plus a `tilt` about one world axis (the normal of
 * the plane), see `partQuat`.
 */
import { Euler, Matrix4, Quaternion, Vector3 } from 'three'
import { getProfile } from './catalog'
import { partBox, toAxisBox, type AxisBox } from './geometry'
import { worldAxisOf } from './place'
import type { BraceSettings, Part, QuarterTurns, Vec3 } from './types'

type Axis = 0 | 1 | 2
const TOL = 1
/** Room needed along each board from the corner */
const MIN_ROOM = 80
/** Steepest/flattest brace: end cuts stay within 10–80° like the Ändar fields */
export const MIN_ANGLE = 10
export const MAX_ANGLE = 80

const unit = (axis: number, sign = 1) =>
  new Vector3(axis === 0 ? sign : 0, axis === 1 ? sign : 0, axis === 2 ? sign : 0)

/** One inner corner the brace can sit in: which side of each board, and how much room. */
export interface BraceSide {
  /** World axis along board A (u) and board B (v), and the plane's normal */
  u: Axis
  v: Axis
  n: Axis
  /** Direction from the corner along A (±u) and along B (±v) */
  su: 1 | -1
  sv: 1 | -1
  /** The inner corner, in u and v */
  cu: number
  cv: number
  roomA: number
  roomB: number
  /** Where A and B overlap along the normal */
  n0: number
  n1: number
}

const isBoard = (p: Part) => getProfile(p.profileId).kind === 'board' && !p.tilt

/** The inner corners between two boards where a brace fits, best first. */
export function braceSides(A: Part, B: Part): BraceSide[] {
  if (!isBoard(A) || !isBoard(B) || A.id === B.id) return []
  const u = worldAxisOf(A.rotation, 0)
  const v = worldAxisOf(B.rotation, 0)
  if (u === v) return []
  const n = (3 - u - v) as Axis
  const a = toAxisBox(partBox(A))
  const b = toAxisBox(partBox(B))
  const n0 = Math.max(a.min[n], b.min[n])
  const n1 = Math.min(a.max[n], b.max[n])
  if (n1 - n0 < TOL) return []
  // They must meet: touch or cross in the plane
  const meet = (x: AxisBox, y: AxisBox, k: Axis) => x.min[k] - TOL <= y.max[k] && y.min[k] - TOL <= x.max[k]
  if (!meet(a, b, u) || !meet(a, b, v)) return []
  const out: BraceSide[] = []
  for (const su of [1, -1] as const)
    for (const sv of [1, -1] as const) {
      const cu = su > 0 ? b.max[u] : b.min[u]
      const cv = sv > 0 ? a.max[v] : a.min[v]
      const roomA = su > 0 ? a.max[u] - cu : cu - a.min[u]
      const roomB = sv > 0 ? b.max[v] - cv : cv - b.min[v]
      if (roomA >= MIN_ROOM && roomB >= MIN_ROOM) out.push({ u, v, n, su, sv, cu, cv, roomA, roomB, n0, n1 })
    }
  // Most room first; on a tie, the side below (a knee brace under a beam)
  const below = (s: BraceSide) => (s.v === 1 ? -s.sv : s.u === 1 ? -s.su : 0)
  return out.sort((x, y) => Math.min(y.roomA, y.roomB) - Math.min(x.roomA, x.roomB) || below(y) - below(x))
}

/** Which board's profile a new brace takes: the standing one, else B. */
function sourceProfile(A: Part, B: Part): string {
  if (worldAxisOf(A.rotation, 0) === 1) return A.profileId
  return B.profileId
}

/** Starting settings: equal distances (45°), 300 mm or what fits. */
export function defaultBrace(A: Part, B: Part, side = 0): BraceSettings | null {
  const sides = braceSides(A, B)
  const s = sides[side % Math.max(1, sides.length)]
  if (!s) return null
  const room = Math.min(s.roomA, s.roomB)
  const d = Math.max(MIN_ROOM, Math.min(300, Math.floor((room * 0.6) / 10) * 10))
  return { of: [A.id, B.id], a: d, b: d, side: side % sides.length, profileId: sourceProfile(A, B) }
}

export interface BraceResult {
  part: Part | null
  /** Why it can't be built ("för kort" …), in Swedish for the UI */
  problem?: string
  /** Angle against board A, degrees */
  angle: number
  roomA: number
  roomB: number
  sides: number
}

/**
 * Build the brace part for two boards and settings. `base` carries id, name,
 * group … (kept). Returns `part: null` with a reason if it doesn't fit.
 */
export function buildBrace(A: Part, B: Part, s: BraceSettings, base: Pick<Part, 'id' | 'name'> & Partial<Part>): BraceResult {
  const sides = braceSides(A, B)
  const side = sides[s.side % Math.max(1, sides.length)]
  const angle = (Math.atan2(s.b, s.a) * 180) / Math.PI
  if (!side) return { part: null, problem: 'Brädorna möts inte i ett rätt hörn', angle, roomA: 0, roomB: 0, sides: 0 }
  const info = { angle, roomA: side.roomA, roomB: side.roomB, sides: sides.length }
  const prof = getProfile(s.profileId)
  if (prof.kind !== 'board') return { ...info, part: null, problem: 'Välj en bräda, inte en skiva' }
  if (s.a > side.roomA + TOL || s.b > side.roomB + TOL) return { ...info, part: null, problem: 'Räcker inte till — brädan är för kort' }
  if (angle < MIN_ANGLE || angle > MAX_ANGLE) return { ...info, part: null, problem: `Vinkeln ska vara ${MIN_ANGLE}–${MAX_ANGLE}°` }

  // Which section size lies across the plane: the one closest to how deep the two boards overlap
  const overlap = side.n1 - side.n0
  let flatIn = Math.abs(prof.width - overlap) <= Math.abs(prof.thickness - overlap) // width along the normal
  if (s.turned) flatIn = !flatIn
  const depth = flatIn ? prof.width : prof.thickness
  const w = flatIn ? prof.thickness : prof.width // across the brace, in the plane
  const L0 = Math.hypot(s.a, s.b)
  // The inner edge must still have some length
  if ((w * L0) / (s.a * s.b) > 0.9) return { ...info, part: null, problem: 'För kort för den bredden — öka avstånden' }

  const U = unit(side.u, side.su)
  const V = unit(side.v, side.sv)
  const N = unit(side.n)
  const corner = new Vector3()
  corner.setComponent(side.u, side.cu)
  corner.setComponent(side.v, side.cv)
  const P1 = corner.clone().addScaledVector(U, s.a) // on board A
  const P2 = corner.clone().addScaledVector(V, s.b) // on board B
  const D = P1.clone().sub(P2).normalize()
  const outward = U.clone().multiplyScalar(s.b).addScaledVector(V, s.a).normalize()
  const inward = outward.clone().negate()
  // Local axes: x along the brace; the in-plane cross axis points into the corner, so the
  // long (outer) edge is at local 0 — the side a positive end-cut angle keeps long.
  const crossLocal: Axis = flatIn ? 1 : 2
  const ex = D
  let ey: Vector3
  let ez: Vector3
  if (crossLocal === 2) {
    ez = inward
    ey = ez.clone().cross(ex)
  } else {
    ey = inward
    ez = ex.clone().cross(ey)
  }
  const q = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(ex, ey, ez))
  // Split into a quarter-turn part and a tilt about the normal
  const theta = Math.atan2(U.clone().cross(D).dot(N), U.dot(D))
  const q0 = new Quaternion().setFromAxisAngle(N, -theta).multiply(q)
  const e = new Euler().setFromQuaternion(q0, 'XYZ')
  const rotation = [e.x, e.y, e.z].map((r) => (((Math.round(r / (Math.PI / 2)) % 4) + 4) % 4)) as QuarterTurns
  // Origin: the outer edge's end on board B, centred across the overlap
  const depthDir = crossLocal === 2 ? ey : ez
  const sign = Math.sign(depthDir.dot(N)) || 1
  const nMid = (side.n0 + side.n1) / 2
  const origin = P2.clone()
  origin.setComponent(side.n, nMid - (sign * depth) / 2)
  const r1 = (x: number) => Math.round(x * 10) / 10
  const plane = crossLocal === 2 ? 'face' : 'edge'
  const part: Part = {
    ...base,
    profileId: s.profileId,
    length: Math.round(L0 * 2) / 2,
    width: undefined,
    position: origin.toArray().map(r1) as Vec3,
    rotation,
    tilt: { axis: side.n, deg: Math.round(((theta * 180) / Math.PI) * 1000) / 1000 },
    ends: [
      { plane, angle: r1((Math.atan2(s.b, s.a) * 180) / Math.PI) },
      { plane, angle: r1((Math.atan2(s.a, s.b) * 180) / Math.PI) },
    ],
    notches: undefined,
    rip: undefined,
    brace: { ...s, side: s.side % sides.length },
  }
  return { ...info, part }
}

/** The two boards a brace was made between, if they still exist. */
export function braceBoards(brace: Part, parts: Part[]): [Part, Part] | null {
  if (!brace.brace) return null
  const [a, b] = brace.brace.of
  const A = parts.find((p) => p.id === a)
  const B = parts.find((p) => p.id === b)
  return A && B ? [A, B] : null
}

/**
 * Braces follow their boards: after a change, every brace whose two boards
 * changed (moved, turned, longer …) is built again from its settings. If it
 * no longer fits it stays as it was. A brace whose board is gone becomes a
 * plain tilted board (its settings are dropped).
 */
export function followBraces(before: Part[], after: Part[]): Part[] {
  if (!after.some((p) => p.brace)) return after
  const old = new Map(before.map((p) => [p.id, p]))
  const now = new Map(after.map((p) => [p.id, p]))
  let changed = false
  const out = after.map((p) => {
    if (!p.brace) return p
    const [A, B] = p.brace.of.map((id) => now.get(id))
    if (!A || !B) {
      changed = true
      return { ...p, brace: undefined }
    }
    if (old.get(A.id) === A && old.get(B.id) === B) return p
    const r = buildBrace(A, B, p.brace, p)
    if (!r.part) return p
    changed = true
    return r.part
  })
  return changed ? out : after
}

/** Copies: a brace copied with both its boards braces the copies; otherwise it's a plain board. */
export function remapBrace(p: Part, newIds: Map<string, string>): Part['brace'] {
  if (!p.brace) return undefined
  const [a, b] = p.brace.of.map((id) => newIds.get(id))
  return a && b ? { ...p.brace, of: [a, b] } : undefined
}
