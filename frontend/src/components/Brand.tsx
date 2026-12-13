import { useId } from 'react'

export function Logo({ className = '', spinning = false }: { className?: string; spinning?: boolean }) {
  const id = `metal-${useId().replace(/:/g, '')}`
  return <svg className={`brand-mark${spinning ? ' is-thinking' : ''} ${className}`} width="38" height="38" viewBox="0 0 48 48" fill="none" aria-hidden="true">
    <defs>
      <linearGradient id={id} x1="8" y1="6" x2="39" y2="44" gradientUnits="userSpaceOnUse">
        <stop stopColor="#5a8066" />
        <stop offset=".23" stopColor="#e4f2e7" />
        <stop offset=".48" stopColor="#87b394" />
        <stop offset=".7" stopColor="#c5e7cc" />
        <stop offset="1" stopColor="#40664d" />
      </linearGradient>
    </defs>
    <path d="M22 6a2.3 2.3 0 0 1 4 0l17 30a2.3 2.3 0 0 1-2 3.5H7a2.3 2.3 0 0 1-2-3.5L22 6Z" stroke={`url(#${id})`} strokeWidth="5" strokeLinejoin="round" />
    <path d="m6 36 8-2" stroke="#91e8ad" strokeWidth="4" strokeLinecap="round" />
  </svg>
}
