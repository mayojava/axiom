// Draws one frame of the core on a 2D canvas context. Everything is in units of the size it is
// given, so the same code draws the 38px core in the header and the 300px one on an empty chat.
// It reads nothing but its arguments: the same frame always gives the same picture.
import { coreDetail } from './detail'
import type { CorePhase } from './presence'
import { PING_LIFE } from './signal'

export type CoreFrame = {
  time: number // seconds; drives the ripple and the slow nod
  spin: number // radians the globe has turned. The caller adds to it each frame, so a change of speed never makes it jump.
  phase: CorePhase
  energy: number // 0..1, see energyOf
  level: number // 0..1: how loud your voice is while listening, and Axiom's own while speaking
  lookX: number // -1..1, where the pointer is
  lookY: number
  pings: number[] // how many seconds ago each recent strike happened
}

/** The part of CanvasRenderingContext2D the drawing uses. */
export type CoreContext = Pick<
  CanvasRenderingContext2D,
  'clearRect' | 'createRadialGradient' | 'fillRect' | 'beginPath' | 'closePath' | 'arc' | 'ellipse' | 'moveTo' | 'lineTo' | 'stroke' | 'fill' | 'fillStyle' | 'strokeStyle' | 'lineWidth'
>

/**
 * "r,g,b" for each phase. A canvas cannot read the stylesheet, so these are copies of its
 * variables: --ion, --flare, --warn, and for offline --dim mixed 67% into --edge.
 * tests/theme.test.ts fails if a copy drifts, or if this file draws in any other colour.
 */
export const CORE_COLOURS: Record<CorePhase, string> = {
  idle: '255,181,97',
  thinking: '255,181,97',
  working: '255,181,97',
  listening: '255,224,166',
  speaking: '255,181,97',
  waiting: '142,203,255',
  offline: '128,121,146',
}

/** "r,g,b" for the glass body, from its lit upper left to its rim: --edge, --well, --shade. */
export const CORE_BODY = ['49,43,73', '20,16,34', '5,3,10'] as const

const TAU = Math.PI * 2
const ORBIT_ARCS = [[0.15, 2.25], [3.4, 5.25]] as const
const ORBIT_LEAN = -0.38

type GridPoint = { x: number; y: number; z: number; longitude: number; column: number }
const GRIDS = new Map<string, GridPoint[]>()

/** Points on a unit sphere, ring by ring from the top. The poles themselves are left open. */
function grid(rows: number, segments: number) {
  const key = `${rows}x${segments}`
  let points = GRIDS.get(key)
  if (!points) {
    points = []
    for (let row = 1; row <= rows; row++) {
      const latitude = (Math.PI * row) / (rows + 1)
      for (let column = 0; column < segments; column++) {
        const longitude = (TAU * column) / segments
        points.push({ x: Math.sin(latitude) * Math.cos(longitude), y: Math.cos(latitude), z: Math.sin(latitude) * Math.sin(longitude), longitude, column })
      }
    }
    GRIDS.set(key, points)
  }
  return points
}

const real = (value: number) => (Number.isFinite(value) ? value : 0)
const share = (value: number) => Math.max(0, Math.min(1, real(value)))
const side = (value: number) => Math.max(-1, Math.min(1, real(value)))

export function drawCore(context: CoreContext, size: number, frame: CoreFrame): void {
  if (!(size >= 4)) return // no room to draw anything; also catches a size that is not a number

  const detail = coreDetail(size)
  const { radius, tier } = detail
  const centre = size / 2
  const edge = centre - 0.5 // nothing reaches further than this from the centre
  const time = real(frame.time)
  const spin = real(frame.spin)
  const energy = share(frame.energy)
  const voiced = frame.phase === 'listening' || frame.phase === 'speaking' // a voice is sounding: yours or Axiom's
  const level = voiced ? share(frame.level) : 0
  const rgb = CORE_COLOURS[frame.phase] ?? CORE_COLOURS.idle
  const colour = (alpha: number) => `rgba(${rgb},${Math.max(0, Math.min(1, alpha)).toFixed(3)})`

  context.clearRect(0, 0, size, size)

  // The glow around the sphere. It is the one soft light in the drawing, and it follows the energy.
  const glow = 0.03 + 0.07 * energy
  const halo = context.createRadialGradient(centre, centre, radius * 0.4, centre, centre, Math.min(radius * 1.38, edge))
  halo.addColorStop(0, colour(glow * 0.7))
  halo.addColorStop(0.7, colour(glow))
  halo.addColorStop(1, colour(0))
  context.fillStyle = halo
  context.fillRect(0, 0, size, size)

  // The dark glass body, lit from the upper left.
  const body = context.createRadialGradient(centre - radius * 0.35, centre - radius * 0.5, 0, centre, centre, radius)
  body.addColorStop(0, `rgba(${CORE_BODY[0]},.68)`)
  body.addColorStop(0.48, `rgba(${CORE_BODY[1]},.85)`)
  body.addColorStop(1, `rgba(${CORE_BODY[2]},.9)`)
  context.fillStyle = body
  context.beginPath()
  context.arc(centre, centre, radius, 0, TAU)
  context.fill()

  // Where each grid point is on screen: turned, nodded, rippled, then given a little perspective.
  const pulse = 0.006 + 0.05 * energy + 0.03 * level
  const yaw = spin + side(frame.lookX) * 0.45
  const nod = 0.24 + Math.sin(time * 0.2) * 0.08 + side(frame.lookY) * 0.3
  const cosYaw = Math.cos(yaw)
  const sinYaw = Math.sin(yaw)
  const cosNod = Math.cos(nod)
  const sinNod = Math.sin(nod)
  const placed = grid(detail.rows, detail.segments).map((point) => {
    const ripple = 1 + pulse * Math.sin(point.y * 9 + time * 1.4) * Math.cos(point.longitude * 3 - time * 0.8)
    const across = (point.x * cosYaw - point.z * sinYaw) * ripple
    const depth = (point.x * sinYaw + point.z * cosYaw) * ripple
    const height = point.y * ripple
    const z = height * sinNod + depth * cosNod
    const perspective = 3 / (3 - z * 0.19)
    return { x: centre + across * radius * perspective, y: centre + (height * cosNod - depth * sinNod) * radius * perspective, z, point }
  })

  // The wireframe: every point joins its neighbour round the ring, and some join the ring below.
  // Fewer lines need to be brighter to read, so the smaller tiers get more gain.
  const gain = (tier === 'small' ? 2.1 : tier === 'medium' ? 1.45 : 1) * (1 + 0.3 * energy)
  context.lineWidth = detail.line
  for (let index = 0; index < placed.length; index++) {
    const from = placed[index]
    const { column } = from.point
    const along = placed[index - column + ((column + 1) % detail.segments)]
    const below = column % detail.meridianEvery === 0 ? placed[index + detail.segments] : undefined
    context.strokeStyle = colour((from.z > 0 ? 0.12 + from.z * 0.26 : 0.04) * gain)
    context.beginPath()
    context.moveTo(from.x, from.y)
    context.lineTo(along.x, along.y)
    if (below) {
      context.moveTo(from.x, from.y)
      context.lineTo(below.x, below.y)
    }
    context.stroke()
  }

  // A rim, so the sphere keeps a clean edge. It does most of the work when the core is small.
  context.strokeStyle = colour(tier === 'small' ? 0.5 : 0.16 + 0.1 * energy)
  context.beginPath()
  context.arc(centre, centre, radius, 0, TAU)
  context.stroke()

  // Dots on the grid, back to front so the near ones sit on top.
  if (detail.dot > 0) {
    const dots = placed.filter(({ point }) => point.column % detail.dotEvery === 0).sort((a, b) => a.z - b.z)
    for (const dot of dots) {
      const front = Math.max(0, dot.z)
      const light = Math.max(0, -dot.point.y * 0.25 + front * 0.7)
      context.fillStyle = colour(dot.z < 0 ? 0.1 : 0.28 + light * 0.58)
      context.beginPath()
      context.arc(dot.x, dot.y, detail.dot * (dot.z < 0 ? 0.55 : 0.65 + front * 0.5), 0, TAU)
      context.fill()
    }
  }

  // The outer ring of ticks. It drifts against the globe, and a bright patch travels round it faster the busier the core is.
  if (detail.ticks > 0) {
    const inner = size * 0.462
    const innerMajor = size * 0.452
    const outer = size * 0.478
    const drift = -spin * 0.15
    const bright = spin * 1.7
    context.lineWidth = detail.line
    for (let index = 0; index < detail.ticks; index++) {
      const angle = drift + (TAU * index) / detail.ticks
      const major = index % 4 === 0
      const away = Math.abs(((((angle - bright) % TAU) + TAU + Math.PI) % TAU) - Math.PI)
      const lit = Math.max(0, 1 - away / 0.9) * energy
      const cos = Math.cos(angle)
      const sin = Math.sin(angle)
      const start = major ? innerMajor : inner
      context.strokeStyle = colour((major ? 0.3 : 0.16) + 0.6 * lit)
      context.beginPath()
      context.moveTo(centre + cos * start, centre + sin * start)
      context.lineTo(centre + cos * outer, centre + sin * outer)
      context.stroke()
    }
  }

  // The orbit and its marker. While a voice sounds the aura takes its place.
  if (detail.orbit && !voiced) {
    const wide = radius * 1.21
    const tall = radius * 0.75
    context.strokeStyle = colour(0.22 + 0.12 * energy)
    context.lineWidth = Math.max(0.6, detail.line * 0.9)
    for (const [start, end] of ORBIT_ARCS) {
      context.beginPath()
      context.ellipse(centre, centre, wide, tall, ORBIT_LEAN, start, end)
      context.stroke()
    }
    const angle = spin * 2.6
    const alongOrbit = Math.cos(angle) * wide
    const acrossOrbit = Math.sin(angle) * tall
    const markerX = centre + alongOrbit * Math.cos(ORBIT_LEAN) - acrossOrbit * Math.sin(ORBIT_LEAN)
    const markerY = centre + alongOrbit * Math.sin(ORBIT_LEAN) + acrossOrbit * Math.cos(ORBIT_LEAN)
    const marker = Math.max(1.2, detail.dot * 1.5)
    context.fillStyle = colour(0.16)
    context.beginPath()
    context.arc(markerX, markerY, marker * 2.4, 0, TAU)
    context.fill()
    context.fillStyle = colour(0.95)
    context.beginPath()
    context.arc(markerX, markerY, marker, 0, TAU)
    context.fill()
  }

  // A ring for each recent strike, growing out from the sphere and fading.
  for (const age of frame.pings) {
    if (!(age >= 0) || age >= PING_LIFE) continue
    const progress = age / PING_LIFE
    const eased = 1 - (1 - progress) ** 2
    context.strokeStyle = colour(0.5 * (1 - progress) ** 1.5)
    context.lineWidth = Math.max(0.6, detail.line * (1.7 - progress))
    context.beginPath()
    context.arc(centre, centre, Math.min(radius * (1.03 + 0.34 * eased), edge - detail.line), 0, TAU)
    context.stroke()
  }

  // While listening or speaking: a closed line round the sphere that swells and wobbles with the voice.
  if (voiced) {
    const steps = tier === 'small' ? 36 : 96
    const limit = size * 0.445
    context.strokeStyle = colour(0.34 + 0.45 * level)
    context.lineWidth = Math.max(0.6, detail.line * 1.3)
    context.beginPath()
    for (let step = 0; step < steps; step++) {
      const angle = (TAU * step) / steps
      const wave = 0.09 + 0.06 * Math.sin(3 * angle + time * 2.1) + 0.04 * Math.sin(5 * angle - time * 3.3) + 0.02 * Math.sin(8 * angle + time * 5.7)
      const reach = Math.min(radius * (1.08 + level * wave), limit)
      const x = centre + Math.cos(angle) * reach
      const y = centre + Math.sin(angle) * reach
      if (step === 0) context.moveTo(x, y)
      else context.lineTo(x, y)
    }
    context.closePath()
    context.stroke()
  }
}
