import { useEffect, useRef } from 'react'
import { coreDetail } from '../lib/core/detail'
import type { CorePhase } from '../lib/core/presence'
import { drawCore } from '../lib/core/render'
import { coreSignal, energyOf, look, settle } from '../lib/core/signal'

// There is one core, and it moves between places on screen. What it was doing carries over
// from one place to the next, so the globe never jumps back to a starting position.
const carried = { spin: 0.6, energy: 0.12, level: 0, lookX: 0, lookY: 0 }

const STILL_TIME = 2.4 // the moment drawn when motion is reduced
const FOLLOWS_POINTER_FROM = 132 // px; smaller cores are too small for a turn of the head to read

const ease = (from: number, to: number, dt: number, seconds: number) => from + (to - from) * (1 - Math.exp(-dt / seconds))

/**
 * The intelligence core: a wireframe globe that shows what Axiom is doing. It is as big as
 * `--orb-size` makes it, and draws more detail the more room it has (see lib/core/detail).
 * It is decoration. It never asks for the microphone itself; the recorder tells it the level.
 */
export function VoiceOrb({ phase }: { phase: CorePhase }) {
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
    let size = 0
    let scale = 1
    let interval = 40
    let drawn = 0 // when the last moving frame was drawn, in ms; 0 = none since it last started
    let disposed = false

    const paint = (time: number, pings: number[]) => {
      context.setTransform(scale, 0, 0, scale, 0, 0)
      drawCore(context, size, { time, spin: carried.spin, phase: phaseRef.current, energy: carried.energy, level: carried.level, lookX: carried.lookX, lookY: carried.lookY, pings })
      element.dataset.rendered = 'true'
    }

    /** Reduced motion: one frame that shows the phase and nothing in flight. */
    const drawStill = () => {
      carried.energy = energyOf(phaseRef.current, { level: 0, impulse: 0 })
      carried.level = carried.lookX = carried.lookY = 0
      paint(STILL_TIME, [])
    }

    const drawMoving = (milliseconds: number) => {
      const now = milliseconds / 1000
      const dt = drawn ? Math.min(0.1, Math.max(0, (milliseconds - drawn) / 1000)) : 0
      drawn = milliseconds
      settle(coreSignal, dt, now)
      carried.energy = ease(carried.energy, energyOf(phaseRef.current, coreSignal), dt, 0.3)
      carried.level = ease(carried.level, coreSignal.level, dt, 0.06)
      carried.lookX = ease(carried.lookX, coreSignal.lookX, dt, 0.25)
      carried.lookY = ease(carried.lookY, coreSignal.lookY, dt, 0.25)
      carried.spin += dt * (0.07 + 0.22 * carried.energy)
      paint(now, coreSignal.pings.map((ping) => now - ping))
    }

    const animate = (now: number) => {
      if (disposed) return
      if (now - drawn >= interval - 1) drawMoving(now)
      frame = requestAnimationFrame(animate)
    }

    /** Start, stop or redraw to match what is true now: size, visibility, phase, the motion setting. */
    const sync = () => {
      cancelAnimationFrame(frame)
      frame = 0
      drawn = 0
      if (disposed || !visible || document.hidden || !size) return
      if (motion.matches) {
        drawStill()
        return
      }
      drawMoving(performance.now())
      frame = requestAnimationFrame(animate)
    }
    redraw.current = sync

    const follow = (event: PointerEvent) => {
      if (size < FOLLOWS_POINTER_FROM) return
      const box = element.getBoundingClientRect()
      look(coreSignal, (event.clientX - box.left - box.width / 2) / (window.innerWidth / 2), (event.clientY - box.top - box.height / 2) / (window.innerHeight / 2))
    }

    const lookAhead = () => look(coreSignal, 0, 0)

    const resize = new ResizeObserver(([entry]) => {
      size = entry.contentRect.width
      scale = Math.min(window.devicePixelRatio || 1, 2)
      interval = coreDetail(size).interval
      surface.width = surface.height = Math.round(size * scale)
      if (size < FOLLOWS_POINTER_FROM) lookAhead()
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
    window.addEventListener('pointermove', follow, { passive: true })
    document.documentElement.addEventListener('pointerleave', lookAhead)
    return () => {
      disposed = true
      cancelAnimationFrame(frame)
      resize.disconnect()
      intersection.disconnect()
      motion.removeEventListener('change', sync)
      document.removeEventListener('visibilitychange', sync)
      window.removeEventListener('pointermove', follow)
      document.documentElement.removeEventListener('pointerleave', lookAhead)
      redraw.current = () => {}
    }
  }, [])

  return <div ref={host} className={`voice-orb phase-${phase}`} role="img" aria-label={`Axiom intelligence core: ${phase}`}>
    <span className="orb-atmosphere" aria-hidden="true" />
    <span className="orb-fallback" aria-hidden="true" />
    <canvas ref={canvas} aria-hidden="true" />
    <span className="orb-anchor" aria-hidden="true" />
  </div>
}
