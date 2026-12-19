/**
 * Tak (owner 2026-12-13: "roofs for a greenhouse — sadeltak, angle …, as a
 * function of its own"): rafters (sparrar) built on top of the selected
 * walls / frame, like "Ram under skivan" builds a frame. The roof's settings
 * live on every part it made (`part.roof`), so any of them reopens the bar
 * and the whole roof is rebuilt on each change.
 *
 * Geometry, in the vertical plane across the ridge: each rafter's underside
 * runs over the support's outer top edge, rising at `pitch`. Both ends are
 * plumb cuts (vertical): at the eaves `overhang` mm out from the wall, at
 * the ridge against the ridge board (nockbräda) or the other rafter. A
 * plumb cut is `pitch` degrees off square, so both ends are cut at the
 * pitch; the long point is on the underside at the eaves and on the top at
 * the ridge. Each rafter sits on its wall with a bird's mouth (fågelmun,
 * owner 2026-12-19: "more stable", also with an overhang): a plumb cut in
 * line with the wall's outside and a level seat on its top, at most a third
 * of the rafter deep — so the roof sits that much lower than the wall's
 * outer top edge. A pulpettak that goes into its high wall gets one there
 * too.
 */
import { Vector3 } from 'three'
import { PROFILES, getProfile } from './catalog'
import { partBox, splitTilt, toAxisBox } from './geometry'
import type { Cutout, Part, Vec3 } from './types'

export type RoofType = 'sadel' | 'pulpet'

export interface RoofSettings {
  /** Shared by every part of this roof */
  id: string
  type: RoofType
  /** What it rests on: the supports' outer footprint (x, z) and the height of their tops by each edge */
  base: { x0: number; x1: number; z0: number; z1: number; top: Edges; inner: Edges }
  /** The ridge runs along x (0) or z (2); the roof slopes across the other way */
  axis: 0 | 2
  /** Whole degrees */
  pitch: number
  /** How far the rafters reach out past the wall, horizontally (mm) */
  overhang: number
  profileId: string
  /** Rafter spacing, centre to centre (at most) */
  cc: number
  /** Sadeltak: a ridge board between the rafter pairs */
  ridge: boolean
  /** Pulpettak: the high side is the far one (x1/z1) */
  highFar: boolean
  /**
   * How the rafters' feet sit on the wall: a bird's mouth (default) or one
   * level cut straight across, resting flat on the wall's top with no takfot
   * (owner 2026-12-19: better at steep pitches, where a bird's mouth cuts
   * too deep).
   */
  foot?: 'level'
}

/** A value per footprint edge */
export interface Edges {
  x0: number
  x1: number
  z0: number
  z1: number
}

export interface RoofResult {
  parts: Part[]
  /** Rafters per side (sadeltak: pairs) */
  count: number
  rafterLength: number
  /** Pulpettak: how much the high wall's top is under (+) or over (−) the rafters there */
  highGap: number | null
  /** Pulpettak: the rafters go into the high wall deeper than a bird's mouth may cut */
  highDeep?: boolean
  /** The bird's mouth seat on the (low) wall, horizontal mm (0 = none) */
  seat?: number
  /** The bird's mouth cuts more than a third of the rafter away: how deep (mm, square to the rafter) */
  mouthDeep?: number
  /** The rafters end in a level cut on the (low) wall: its length along the wall's top (mm) */
  levelSeat?: number
  /** Sadeltak with a ridge board: its profile, deep enough for the rafters' plumb cut */
  ridgeProfileId?: string
  /** The ridge board is less deep than the plumb cut (no deeper board in the catalog) */
  ridgeShort?: number
  problem?: string
}

/**
 * The ridge board: same sort and thickness as the rafters, the smallest
 * width that covers the rafters' plumb cut at the ridge (w / cos pitch), so
 * the cut lies against it at any pitch. The widest one if none is deep
 * enough.
 */
export function ridgeProfile(profileId: string, pitch: number): { id: string; short: number } {
  const prof = getProfile(profileId)
  const need = prof.width / Math.cos(rad(pitch))
  const same = PROFILES.filter((p) => p.kind === 'board' && p.category === prof.category && p.thickness === prof.thickness && p.width >= prof.width).sort((a, b) => a.width - b.width)
  const fit = same.find((p) => p.width >= need - 0.5)
  const pick = fit ?? same[same.length - 1] ?? prof
  return { id: pick.id, short: fit ? 0 : Math.round(need - pick.width) }
}

const rad = (d: number) => (d * Math.PI) / 180
const unit = (i: number) => new Vector3(i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0)

/** The supports' footprint and the tops along each edge (a part within 100 mm of an edge counts for it) */
export function roofBase(parts: Part[]): RoofSettings['base'] | null {
  const boxes = parts.filter((p) => !p.tilt).map((p) => toAxisBox(partBox(p)))
  if (!boxes.length) return null
  const x0 = Math.min(...boxes.map((b) => b.min[0]))
  const x1 = Math.max(...boxes.map((b) => b.max[0]))
  const z0 = Math.min(...boxes.map((b) => b.min[2]))
  const z1 = Math.max(...boxes.map((b) => b.max[2]))
  type B = { min: Vec3; max: Vec3 }
  const near: Record<keyof Edges, (b: B) => boolean> = {
    x0: (b) => b.min[0] <= x0 + 100,
    x1: (b) => b.max[0] >= x1 - 100,
    z0: (b) => b.min[2] <= z0 + 100,
    z1: (b) => b.max[2] >= z1 - 100,
  }
  const by = (f: (k: keyof Edges, bs: B[]) => number): Edges => ({
    x0: f('x0', boxes.filter(near.x0)),
    x1: f('x1', boxes.filter(near.x1)),
    z0: f('z0', boxes.filter(near.z0)),
    z1: f('z1', boxes.filter(near.z1)),
  })
  return {
    x0,
    x1,
    z0,
    z1,
    top: by((_, bs) => Math.max(...bs.map((b) => b.max[1]))),
    // The wall's inner face at each edge (a rafter rising over a higher wall rests on that edge)
    inner: by((k, bs) => {
      const i = k[0] === 'x' ? 0 : 2
      return k[1] === '0' ? Math.max(...bs.map((b) => b.max[i])) : Math.min(...bs.map((b) => b.min[i]))
    }),
  }
}

/** The two side tops across the span: [near edge, far edge] */
function sideTops(s: RoofSettings): [number, number] {
  return s.axis === 0 ? [s.base.top.z0, s.base.top.z1] : [s.base.top.x0, s.base.top.x1]
}

/** Horizontal run of a pulpettak from the low wall's outer edge to the high wall's inner edge */
function pulpetRun(s: RoofSettings, highFar: boolean): number {
  const b = s.base
  return s.axis === 0 ? (highFar ? b.inner.z1 - b.z0 : b.z1 - b.inner.z0) : highFar ? b.inner.x1 - b.x0 : b.x1 - b.inner.x0
}

/** How deep the walls are at the two sides across the span: [near edge, far edge] */
function wallDepths(s: RoofSettings): [number, number] {
  const b = s.base
  return s.axis === 0 ? [b.inner.z0 - b.z0, b.z1 - b.inner.z1] : [b.inner.x0 - b.x0, b.x1 - b.inner.x1]
}

/**
 * The bird's mouth seat: over the wall's whole top (owner 2026-12-19: "over
 * the whole surface", e.g. a 45×45 post), never cutting more than half the
 * rafter's depth. Horizontal mm (0 = none). Past a third the bar warns.
 */
export function seatLength(wallDepth: number, rafterWidth: number, pitch: number): number {
  const most = rafterWidth / 2 / Math.sin(rad(pitch))
  return Math.max(0, Math.round(Math.min(wallDepth, most)))
}

/** How deep a bird's mouth with this seat cuts into the rafter, square to it (mm) */
export const mouthCut = (seat: number, pitch: number) => Math.round(seat * Math.sin(rad(pitch)))

/**
 * How far below the wall's top the rafters' underside is at the wall's
 * outer edge: a bird's mouth lowers it by seat · tan; a level foot puts the
 * rafter's top corner on the outer edge, so the underside is w / cos lower.
 */
function footDrop(foot: RoofSettings['foot'], seat: number, w: number, pitch: number): number {
  return foot === 'level' ? w / Math.cos(rad(pitch)) : seat * Math.tan(rad(pitch))
}

/** Pulpettak: the low wall's seat and how far the rafters' underside clears the high wall's inner top edge (− = into it) */
function pulpetFit(s: RoofSettings, pitch: number, highFar: boolean): { seat: number; gap: number } {
  const [a, b] = sideTops(s)
  const [low, high] = highFar ? [a, b] : [b, a]
  const depth = wallDepths(s)[highFar ? 0 : 1]
  const w = getProfile(s.profileId).width
  const tan = Math.tan(rad(pitch))
  const seat = s.foot === 'level' ? 0 : seatLength(depth, w, pitch)
  return { seat, gap: low - footDrop(s.foot, seat, w, pitch) + pulpetRun(s, highFar) * tan - high }
}

/**
 * Pitch that makes a pulpettak rest on both walls, or null if they're level.
 * Whole degrees: the steepest one where the rafters still reach down onto
 * the high wall (they get a small bird's mouth there rather than a gap).
 */
export function pitchFromWalls(s: RoofSettings): number | null {
  const [a, b] = sideTops(s)
  if (Math.abs(b - a) < 20) return null
  const highFar = b > a
  let best = 3
  for (let p = 3; p <= 60; p++) if (pulpetFit(s, p, highFar).gap <= 0.5) best = p
  return best
}

/** First settings for a roof on these supports: ridge along the long side, pulpet if one side is higher */
export function defaultRoof(id: string, base: RoofSettings['base']): RoofSettings {
  const axis: 0 | 2 = base.x1 - base.x0 >= base.z1 - base.z0 ? 0 : 2
  const s: RoofSettings = { id, type: 'sadel', base, axis, pitch: 27, overhang: 200, profileId: 'konstruktion-45x120', cc: 600, ridge: true, highFar: false }
  const walls = pitchFromWalls(s)
  if (walls === null) return s
  const [a, b] = sideTops(s)
  return { ...s, type: 'pulpet', pitch: walls, highFar: b > a }
}

/**
 * One rafter. `edge` = the support's outer edge (world coord along the span
 * axis), `sgn` = which way the rafter rises (+1 towards larger coords),
 * `hTail`/`hHead` = its plumb cuts, horizontally from the edge (tail < 0
 * when it overhangs). `r` = its min coordinate along the ridge axis.
 */
function rafter(
  s: RoofSettings,
  id: string,
  name: string,
  r: number,
  edge: number,
  y: number,
  sgn: 1 | -1,
  hTail: number,
  hHead: number,
  mouths: { at: number; drop: number }[] = [],
  level = false,
): Part {
  const prof = getProfile(s.profileId)
  const w = prof.width
  const t = prof.thickness
  const R = s.axis
  const S = R === 0 ? 2 : 0
  const th = rad(s.pitch)
  const eS = unit(S).multiplyScalar(sgn)
  const ex = eS.clone().multiplyScalar(Math.cos(th)).add(unit(1).multiplyScalar(Math.sin(th)))
  const ez = eS.clone().multiplyScalar(-Math.sin(th)).add(unit(1).multiplyScalar(Math.cos(th)))
  const ey = ez.clone().cross(ex)
  // Along the underside: from the tail's plumb cut (its long point) to the head's top long point
  const sTail = hTail / Math.cos(th)
  const length = (hHead + w * Math.sin(th)) / Math.cos(th) - sTail
  const origin = unit(S).multiplyScalar(edge).add(unit(1).multiplyScalar(y)).add(ex.clone().multiplyScalar(sTail))
  origin.setComponent(R, ey.getComponent(R) > 0 ? r : r + t)
  const cutouts = mouths.filter((m) => m.drop > 0.5).map((m) => birdsMouth((m.at - hTail) / Math.cos(th), m.drop, th))
  return {
    id,
    name,
    profileId: s.profileId,
    length: Math.round(length * 10) / 10,
    position: origin.toArray().map((v) => Math.round(v * 1000) / 1000) as Vec3,
    ...splitTilt(ex, ey, ez, R),
    ends: [
      // A level foot: the top corner is the long point, the cut lies flat on the wall
      level ? { plane: 'face', angle: -(90 - s.pitch) } : { plane: 'face', angle: s.pitch },
      { plane: 'face', angle: -s.pitch },
    ],
    ...(cutouts.length ? { cutouts } : {}),
    roof: s,
  }
}

/**
 * A bird's mouth in a rafter's local x/z (z = 0 the underside): the plumb
 * cut starts on the underside at `x`, rises `drop` mm, and the level seat
 * runs back down to the underside. Padded below the underside so the cut
 * is clean.
 */
function birdsMouth(x: number, drop: number, th: number): Cutout {
  const a: [number, number] = [x, 0]
  const c: [number, number] = [x + drop * Math.sin(th), drop * Math.cos(th)]
  const b: [number, number] = [x + drop / Math.sin(th), 0]
  const k = 5 / c[1]
  const past = (p: [number, number]): [number, number] => [p[0] + (p[0] - c[0]) * k, p[1] + (p[1] - c[1]) * k]
  const plumb = Math.round(drop)
  const seat = Math.round(drop / Math.tan(th))
  return {
    points: [c, past(a), past(b)],
    label: `Fågelmun ${plumb} mm lodrätt × ${seat} mm vågrätt, ${Math.round(x)} mm från början (längs undersidan)`,
  }
}

/** The whole roof from its settings */
export function buildRoof(s: RoofSettings, ids: () => string): RoofResult {
  const prof = getProfile(s.profileId)
  const R = s.axis
  const [r0, r1] = R === 0 ? [s.base.x0, s.base.x1] : [s.base.z0, s.base.z1]
  const [e0, e1] = R === 0 ? [s.base.z0, s.base.z1] : [s.base.x0, s.base.x1]
  const span = e1 - e0
  const along = r1 - r0
  const empty = (problem: string): RoofResult => ({ parts: [], count: 0, rafterLength: 0, highGap: null, problem })
  if (prof.kind !== 'board') return empty('Sparrarna ska vara virke')
  if (span < 300) return empty('För smalt för ett tak')
  if (along < prof.thickness) return empty('För kort för en sparre')
  if (s.pitch < 3 || s.pitch > 60) return empty('Lutningen ska vara 3–60°')
  const t = prof.thickness
  const count = Math.max(2, Math.ceil((along - t) / s.cc) + 1)
  const step = (along - t) / (count - 1)
  const at = (k: number) => Math.round((r0 + k * step) * 10) / 10
  const [top0, top1] = sideTops(s)
  const th = rad(s.pitch)
  const w = prof.width
  const parts: Part[] = []
  let rafterLength = 0
  let highGap: number | null = null
  let ridgeProfileId: string | undefined
  let ridgeShort: number | undefined
  let seat = 0
  let highDeep = false
  const level = s.foot === 'level'
  // A level foot starts at the wall's outer edge (its local x = 0 lies w · sin inside it, on the underside's line)
  const tail = level ? w * Math.sin(th) : -s.overhang
  if (s.type === 'sadel') {
    // Both sides sit equally deep, so the pairs meet at the ridge
    const [d0, d1] = wallDepths(s)
    seat = level ? 0 : seatLength(Math.min(d0, d1), w, s.pitch)
    const y = Math.max(top0, top1) - footDrop(s.foot, seat, w, s.pitch)
    const hHead = span / 2 - (s.ridge ? t / 2 : 0)
    const mouth = level ? [] : [{ at: 0, drop: seat * Math.tan(th) }]
    for (let k = 0; k < count; k++) {
      const a = rafter(s, ids(), `Sparre ${k + 1}a`, at(k), e0, y, 1, tail, hHead, mouth, level)
      const b = rafter(s, ids(), `Sparre ${k + 1}b`, at(k), e1, y, -1, tail, hHead, mouth, level)
      parts.push(a, b)
      rafterLength = a.length
    }
    if (s.ridge) {
      // Standing on edge between the pairs, its top level with the rafters' tops
      // and deep enough that the whole plumb cut lies against it
      const rp = ridgeProfile(s.profileId, s.pitch)
      ridgeProfileId = rp.id
      ridgeShort = rp.short
      const topY = y + hHead * Math.tan(th) + w / Math.cos(th)
      const c = (e0 + e1) / 2
      const min = [0, 0, 0] as Vec3
      min[R] = r0
      min[R === 0 ? 2 : 0] = c - t / 2
      min[1] = topY - getProfile(rp.id).width
      parts.push(placed({ id: ids(), name: 'Nockbräda', profileId: rp.id, length: Math.round(along * 10) / 10, roof: s }, R, min))
    }
  } else {
    const low = s.highFar ? top0 : top1
    const edge = s.highFar ? e0 : e1
    const sgn = s.highFar ? 1 : -1
    const fit = pulpetFit(s, s.pitch, s.highFar)
    seat = fit.seat
    const drop = seat * Math.tan(th)
    // Into the high wall: a bird's mouth there too, unless that would cut too deep
    highDeep = fit.gap < -0.5 && -fit.gap * Math.cos(th) > w / 2
    const mouths = [...(level ? [] : [{ at: 0, drop }]), ...(fit.gap < -0.5 && !highDeep ? [{ at: pulpetRun(s, s.highFar), drop: -fit.gap }] : [])]
    for (let k = 0; k < count; k++) {
      const p = rafter(s, ids(), `Sparre ${k + 1}`, at(k), edge, low - footDrop(s.foot, seat, w, s.pitch), sgn, tail, span + s.overhang, mouths, level)
      parts.push(p)
      rafterLength = p.length
    }
    // The rafters' underside over the high wall's inner edge, against that wall's top
    highGap = Math.round(fit.gap)
  }
  const cut = mouthCut(seat, s.pitch)
  const mouthDeep = cut > w / 3 + 0.5 ? cut : undefined
  const levelSeat = level ? Math.round(w / Math.sin(th)) : undefined
  return { parts, count, rafterLength, highGap, highDeep, seat, mouthDeep, levelSeat, ridgeProfileId, ridgeShort }
}

/** An axis-aligned board along axis R, standing on edge (width up), with its box min at `min` */
function placed(p: Omit<Part, 'position' | 'rotation'>, R: 0 | 2, min: Vec3): Part {
  const ex = unit(R)
  const ez = unit(1)
  const ey = ez.clone().cross(ex)
  const part: Part = { ...p, position: [0, 0, 0], ...splitTilt(ex, ey, ez, R) }
  const b = toAxisBox(partBox(part))
  return { ...part, tilt: undefined, position: [0, 1, 2].map((i) => Math.round((min[i] - b.min[i]) * 1000) / 1000) as Vec3 }
}

/** "7 par sparrar · 2 985 mm · kapas 27° / 27°" */
export function roofSummary(s: RoofSettings, r: RoofResult): string {
  const mm = Math.round(r.rafterLength).toLocaleString('sv-SE')
  const n = s.type === 'sadel' ? `${r.count} par sparrar` : `${r.count} sparrar`
  const ridge = r.ridgeProfileId ? ` · nock ${getProfile(r.ridgeProfileId).name}` : ''
  const mouth = r.seat ? ' · fågelmun' : ''
  const foot = r.levelSeat ? `kapas vågrätt / ${s.pitch}°` : `kapas ${s.pitch}° / ${s.pitch}°`
  return `${n} · ${mm} mm · ${foot}${mouth}${ridge}`
}
