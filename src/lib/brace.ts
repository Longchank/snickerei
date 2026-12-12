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
import { Vector3 } from 'three'
import { getProfile } from './catalog'
import { partBox, splitTilt, toAxisBox, type AxisBox } from './geometry'
import { worldAxisOf } from './place'
import type { BraceSettings, Part, Vec3 } from './types'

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

export type BraceKind = 'corner' | 'parallel'
export const NOT_BRACEABLE =
  'En snedslå går mellan två brädor som står mittemot varandra, eller som möts i ett hörn'

/** Can these two boards get a brace, and which kind? */
export function braceKind(A: Part, B: Part): BraceKind | null {
  if (parallelSetup(A, B)) return 'parallel'
  return braceSides(A, B).length ? 'corner' : null
}

/**
 * Two parallel boards opposite each other (owner 2026-12-12: "snedslå kan
 * bara fungera om brädorna är mittemot varandra") — two legs, two rails. The
 * brace lies in their common plane, from one board's inner face to the
 * other's, and leans along them.
 */
export interface ParallelSetup {
  A: Part
  B: Part
  /** Along the boards (l), from A to B (s), the plane's normal (n) */
  l: Axis
  s: Axis
  n: Axis
  /** Inner faces, on s */
  sA: number
  sB: number
  /** Where the boards overlap along l — positions a and b are measured from l0 */
  l0: number
  l1: number
  /** Each board's own range along l */
  aRange: [number, number]
  bRange: [number, number]
  n0: number
  n1: number
}

/** Smallest gap between the boards for a brace */
const MIN_GAP = 40

export function parallelSetup(A: Part, B: Part): ParallelSetup | null {
  if (!isBoard(A) || !isBoard(B) || A.id === B.id) return null
  const l = worldAxisOf(A.rotation, 0)
  if (worldAxisOf(B.rotation, 0) !== l) return null
  const a = toAxisBox(partBox(A))
  const b = toAxisBox(partBox(B))
  const l0 = Math.max(a.min[l], b.min[l])
  const l1 = Math.min(a.max[l], b.max[l])
  if (l1 - l0 < MIN_ROOM) return null
  const [k1, k2] = ([0, 1, 2] as Axis[]).filter((k) => k !== l)
  const gapOn = (k: Axis) => Math.max(b.min[k] - a.max[k], a.min[k] - b.max[k])
  const overlapOn = (k: Axis) => Math.min(a.max[k], b.max[k]) - Math.max(a.min[k], b.min[k])
  // Apart along one axis, overlapping along the other: they face each other in one plane
  let s: Axis
  let n: Axis
  if (gapOn(k1) >= MIN_GAP && overlapOn(k2) >= TOL) [s, n] = [k1, k2]
  else if (gapOn(k2) >= MIN_GAP && overlapOn(k1) >= TOL) [s, n] = [k2, k1]
  else return null
  const aFirst = a.max[s] <= b.min[s]
  return {
    A,
    B,
    l,
    s,
    n,
    sA: aFirst ? a.max[s] : a.min[s],
    sB: aFirst ? b.min[s] : b.max[s],
    l0,
    l1,
    aRange: [a.min[l] - l0, a.max[l] - l0],
    bRange: [b.min[l] - l0, b.max[l] - l0],
    n0: Math.max(a.min[n], b.min[n]),
    n1: Math.min(a.max[n], b.max[n]),
  }
}

/** Section of a brace profile in this plane: its depth across the plane and its width in it */
function section(profileId: string, overlap: number, turned?: boolean) {
  const prof = getProfile(profileId)
  let flatIn = Math.abs(prof.width - overlap) <= Math.abs(prof.thickness - overlap)
  if (turned) flatIn = !flatIn
  return { flatIn, depth: flatIn ? prof.width : prof.thickness, w: flatIn ? prof.thickness : prof.width }
}

/** Half the length a brace end covers on the face it meets, along the boards */
const halfContact = (w: number, gap: number, dl: number) => ((w / 2) * Math.hypot(gap, dl)) / gap

/** Starting settings: from low on A to high on B, as steep as the overlap allows. */
function defaultParallel(A: Part, B: Part, p: ParallelSetup): BraceSettings | null {
  const profileId = sourceProfile(A, B)
  const { w } = section(profileId, p.n1 - p.n0)
  const gap = Math.abs(p.sB - p.sA)
  const span = p.l1 - p.l0
  let h = halfContact(w, gap, span)
  for (let i = 0; i < 6; i++) h = halfContact(w, gap, Math.max(0, span - 2 * h))
  const a = Math.ceil((h + 10) / 10) * 10
  const b = Math.floor((span - h - 10) / 10) * 10
  // Too steep (two close boards): bring the far end down to 60°
  const maxDl = gap * Math.tan(((90 - 30) * Math.PI) / 180)
  const s: BraceSettings = { of: [A.id, B.id], a, b: b - a > maxDl ? Math.round((a + maxDl) / 10) * 10 : b, side: 0, profileId }
  return s.b > s.a ? s : null
}

function buildParallel(p: ParallelSetup, s: BraceSettings, base: Pick<Part, 'id' | 'name'> & Partial<Part>): BraceResult {
  const gap = Math.abs(p.sB - p.sA)
  const dl = s.b - s.a
  // Angle against the boards (like "lutar" for a corner brace)
  const angle = (Math.atan2(gap, Math.abs(dl)) * 180) / Math.PI
  const info = { angle, roomA: p.aRange[1], roomB: p.bRange[1], sides: 1, kind: 'parallel' as const }
  const prof = getProfile(s.profileId)
  if (prof.kind !== 'board') return { ...info, part: null, problem: 'Välj en bräda, inte en skiva' }
  if (angle < MIN_ANGLE || angle > MAX_ANGLE)
    return { ...info, part: null, problem: `Snedslån ska luta ${MIN_ANGLE}–${MAX_ANGLE}° — ändra höjderna` }
  const { flatIn, depth, w } = section(s.profileId, p.n1 - p.n0, s.turned)
  const h = halfContact(w, gap, dl)
  const fits = (pos: number, r: [number, number]) => pos - h >= r[0] - TOL && pos + h <= r[1] + TOL
  if (!fits(s.a, p.aRange) || !fits(s.b, p.bRange))
    return { ...info, part: null, problem: 'Räcker inte till — snedslån går förbi brädans ände' }

  const PA = new Vector3()
  PA.setComponent(p.l, p.l0 + s.a)
  PA.setComponent(p.s, p.sA)
  const PB = new Vector3()
  PB.setComponent(p.l, p.l0 + s.b)
  PB.setComponent(p.s, p.sB)
  const len = PA.distanceTo(PB)
  const D = PB.clone().sub(PA).normalize()
  const N = unit(p.n)
  // In-plane cross direction, chosen so the edge at local 0 is long at the A end (positive cut)
  let C = N.clone().cross(D).normalize()
  if (C.getComponent(p.s) * D.getComponent(p.s) > 0) C = C.negate()
  const crossLocal: Axis = flatIn ? 1 : 2
  const ex = D
  let ey: Vector3
  let ez: Vector3
  if (crossLocal === 2) {
    ez = C
    ey = ez.clone().cross(ex)
  } else {
    ey = C
    ez = ex.clone().cross(ey)
  }
  const { rotation, tilt } = splitTilt(ex, ey, ez, p.n)
  // Origin: the long point at the A end, on the edge at local 0, centred across the plane
  const t0 = ((w / 2) * C.getComponent(p.s)) / D.getComponent(p.s)
  const origin = PA.clone().addScaledVector(D, t0).addScaledVector(C, -w / 2)
  const depthDir = crossLocal === 2 ? ey : ez
  const sign = Math.sign(depthDir.dot(N)) || 1
  origin.setComponent(p.n, (p.n0 + p.n1) / 2 - (sign * depth) / 2)
  const r1 = (x: number) => Math.round(x * 10) / 10
  const cut = r1(90 - angle)
  const plane = crossLocal === 2 ? 'face' : 'edge'
  const part: Part = {
    ...base,
    profileId: s.profileId,
    // Tip to tip: what to cut from the board
    length: Math.round((len + (w * Math.abs(dl)) / gap) * 2) / 2,
    width: undefined,
    position: origin.toArray().map(r1) as Vec3,
    rotation,
    tilt,
    ends: [
      { plane, angle: cut },
      { plane, angle: -cut },
    ],
    notches: undefined,
    rip: undefined,
    brace: { ...s, side: 0 },
  }
  return { ...info, part }
}

/** Which board's profile a new brace takes: the standing one, else B. */
function sourceProfile(A: Part, B: Part): string {
  if (worldAxisOf(A.rotation, 0) === 1) return A.profileId
  return B.profileId
}

/** Starting settings: equal distances (45°), 300 mm or what fits. */
export function defaultBrace(A: Part, B: Part, side = 0): BraceSettings | null {
  const par = parallelSetup(A, B)
  if (par) return defaultParallel(A, B, par)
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
  /** 'corner' = two boards meeting at a right angle; 'parallel' = two boards opposite each other */
  kind?: BraceKind
}

/**
 * Build the brace part for two boards and settings. `base` carries id, name,
 * group … (kept). Returns `part: null` with a reason if it doesn't fit.
 */
export function buildBrace(A: Part, B: Part, s: BraceSettings, base: Pick<Part, 'id' | 'name'> & Partial<Part>): BraceResult {
  const par = parallelSetup(A, B)
  if (par) return buildParallel(par, s, base)
  const sides = braceSides(A, B)
  const side = sides[s.side % Math.max(1, sides.length)]
  const angle = (Math.atan2(s.b, s.a) * 180) / Math.PI
  if (!side) return { part: null, problem: NOT_BRACEABLE, angle, roomA: 0, roomB: 0, sides: 0 }
  const info = { angle, roomA: side.roomA, roomB: side.roomB, sides: sides.length, kind: 'corner' as const }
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
  const { rotation, tilt } = splitTilt(ex, ey, ez, side.n)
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
    tilt,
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
