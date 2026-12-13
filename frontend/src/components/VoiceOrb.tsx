import { useEffect, useRef } from 'react'

export type OrbPhase = 'idle' | 'thinking' | 'working' | 'waiting' | 'offline'

type Point = { x: number; y: number; z: number; longitude: number; column: number }
const SEGMENTS = 48
const POINTS: Point[] = []
for (let row = 1; row <= 21; row++) {
  const latitude = Math.PI * row / 22
  for (let column = 0; column < SEGMENTS; column++) {
    const longitude = Math.PI * 2 * column / SEGMENTS
    POINTS.push({ x: Math.sin(latitude) * Math.cos(longitude), y: Math.cos(latitude), z: Math.sin(latitude) * Math.sin(longitude), longitude, column })
  }
}

/** Decorative intelligence core. It never requests microphone access. */
export function VoiceOrb({ phase }: { phase: OrbPhase }) {
  const host = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const phaseRef = useRef(phase)
  const redraw = useRef<() => void>(() => {})

  useEffect(() => {
    phaseRef.current = phase
    redraw.current()
  }, [phase])

  useEffect(() => {
    const element = host.current
    const surface = canvas.current
    const context = surface?.getContext('2d')
    if (!element || !surface || !context) return

    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    let frame = 0
    let visible = true
    let width = 0
    let scale = 1
    let previous = 0
    let disposed = false

    const draw = (milliseconds: number) => {
      if (!width || disposed) return
      const state = phaseRef.current
      const t = milliseconds / 1000
      const offline = state === 'offline'
      const rgb = offline ? '108,133,116' : state === 'waiting' ? '201,192,137' : '145,232,173'
      const colour = (alpha: number) => `rgba(${rgb},${alpha})`
      const radius = width * .345
      const center = width / 2
      const pulse = state === 'working' ? .043 : state === 'thinking' ? .025 : .012
      context.setTransform(scale, 0, 0, scale, 0, 0)
      context.clearRect(0, 0, width, width)
      element.dataset.rendered = 'true'

      const halo = context.createRadialGradient(center, center, radius * .4, center, center, radius * 1.35)
      halo.addColorStop(0, colour(.025))
      halo.addColorStop(.7, colour(.035))
      halo.addColorStop(1, colour(0))
      context.fillStyle = halo
      context.fillRect(0, 0, width, width)

      const sphere = context.createRadialGradient(center - radius * .35, center - radius * .5, 0, center, center, radius)
      sphere.addColorStop(0, 'rgba(39,70,44,.68)')
      sphere.addColorStop(.48, 'rgba(12,31,18,.85)')
      sphere.addColorStop(1, 'rgba(3,10,5,.9)')
      context.fillStyle = sphere
      context.beginPath()
      context.arc(center, center, radius, 0, Math.PI * 2)
      context.fill()

      const yaw = t * (state === 'working' ? .14 : .075)
      const tilt = .24 + Math.sin(t * .2) * .08
      const cos = Math.cos(yaw), sin = Math.sin(yaw), ct = Math.cos(tilt), st = Math.sin(tilt)
      const positions = POINTS.map((point) => {
        const ripple = 1 + pulse * Math.sin(point.y * 9 + t * 1.4) * Math.cos(point.longitude * 3 - t * .8)
        const x = (point.x * cos - point.z * sin) * ripple
        const zz = (point.x * sin + point.z * cos) * ripple
        const y = point.y * ct - zz * st
        const z = point.y * st + zz * ct
        const perspective = 3 / (3 - z * .19)
        return { x: center + x * radius * perspective, y: center + y * radius * perspective, z, point }
      })
      context.lineWidth = .45
      for (let index = 0; index < positions.length; index++) {
        const point = positions[index]
        const neighbour = positions[index - point.point.column + (point.point.column + 1) % SEGMENTS]
        const forward = positions[index + SEGMENTS]
        context.strokeStyle = colour(point.z > 0 ? .12 + point.z * .26 : .04)
        context.beginPath()
        context.moveTo(point.x, point.y)
        context.lineTo(neighbour.x, neighbour.y)
        if (forward && point.point.column % 3 === 0) {
          context.moveTo(point.x, point.y)
          context.lineTo(forward.x, forward.y)
        }
        context.stroke()
      }
      for (const point of positions.slice().sort((a, b) => a.z - b.z)) {
        const front = Math.max(0, point.z)
        const light = Math.max(0, -point.point.y * .25 + front * .7)
        context.fillStyle = colour(point.z < 0 ? .1 : .28 + light * .58)
        context.beginPath()
        context.arc(point.x, point.y, point.z < 0 ? .42 : .5 + front * .37, 0, Math.PI * 2)
        context.fill()
      }
      context.strokeStyle = colour(.22)
      context.lineWidth = .65
      for (const [start, end] of [[.15, 2.25], [3.4, 5.25]]) {
        context.beginPath()
        context.ellipse(center, center, radius * 1.21, radius * .75, -.38, start, end)
        context.stroke()
      }
      const marker = t * .2
      context.fillStyle = colour(.9)
      context.beginPath()
      context.arc(center + Math.cos(marker) * radius * 1.21, center + Math.sin(marker) * radius * .75, 1.3, 0, Math.PI * 2)
      context.fill()
    }

    const animate = (now: number) => {
      if (disposed) return
      if (now - previous >= 40) {
        previous = now
        draw(now)
      }
      frame = requestAnimationFrame(animate)
    }
    const sync = () => {
      cancelAnimationFrame(frame)
      frame = 0
      if (disposed || !visible || document.hidden || !width) return
      draw(motion.matches ? 0 : performance.now())
      if (!motion.matches) frame = requestAnimationFrame(animate)
    }
    redraw.current = sync

    const resize = new ResizeObserver(([entry]) => {
      width = entry.contentRect.width
      scale = Math.min(window.devicePixelRatio || 1, 2)
      surface.width = surface.height = Math.round(width * scale)
      sync()
    })
    const intersection = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      sync()
    })
    resize.observe(element)
    intersection.observe(element)
    motion.addEventListener('change', sync)
    document.addEventListener('visibilitychange', sync)
    return () => {
      disposed = true
      cancelAnimationFrame(frame)
      resize.disconnect()
      intersection.disconnect()
      motion.removeEventListener('change', sync)
      document.removeEventListener('visibilitychange', sync)
      redraw.current = () => {}
    }
  }, [])

  return <div ref={host} className={`voice-orb phase-${phase}`} role="img" aria-label={`Axiom intelligence core: ${phase}`}>
    <span className="orb-atmosphere" aria-hidden="true" />
    <span className="orb-reference" aria-hidden="true" />
    <span className="orb-fallback" aria-hidden="true" />
    <canvas ref={canvas} aria-hidden="true" />
    <span className="orb-anchor" aria-hidden="true" />
  </div>
}
