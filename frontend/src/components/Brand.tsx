import { useId } from 'react'

export function Logo({ className = '', spinning = false }: { className?: string; spinning?: boolean }) {
  const id = `metal-${useId().replace(/:/g, '')}`
  return <svg className={`brand-mark${spinning ? ' is-thinking' : ''} ${className}`} width="38" height="38" viewBox="0 0 48 48" fill="none" aria-hidden="true">
    <defs>
      <linearGradient id={id} x1="8" y1="6" x2="39" y2="44" gradientUnits="userSpaceOnUse">
        {/* Brushed metal in the theme's accent: dark, a pale highlight, mid, light, dark. */}
        <stop style={{ stopColor: 'color-mix(in srgb, var(--ion) 45%, var(--void))' }} />
        <stop offset=".23" style={{ stopColor: 'color-mix(in srgb, var(--flare) 55%, var(--fg))' }} />
        <stop offset=".48" style={{ stopColor: 'color-mix(in srgb, var(--ion) 72%, var(--dim))' }} />
        <stop offset=".7" style={{ stopColor: 'var(--flare)' }} />
        <stop offset="1" style={{ stopColor: 'color-mix(in srgb, var(--ion) 36%, var(--void))' }} />
      </linearGradient>
    </defs>
    <path d="M22 6a2.3 2.3 0 0 1 4 0l17 30a2.3 2.3 0 0 1-2 3.5H7a2.3 2.3 0 0 1-2-3.5L22 6Z" stroke={`url(#${id})`} strokeWidth="5" strokeLinejoin="round" />
    <path d="m6 36 8-2" style={{ stroke: 'var(--ion)' }} strokeWidth="4" strokeLinecap="round" />
  </svg>
}
