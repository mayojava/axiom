import type { SVGProps } from 'react'

const paths = {
  chat: <path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7H4l-3 3V11.5A8.5 8.5 0 0 1 9.5 3h3a8.5 8.5 0 0 1 8.5 8.5Z" />,
  folder: <path d="M3 5h6l2 3h10v12H3z" />,
  plus: <path d="M12 4v16M4 12h16" />,
  close: <path d="m6 6 12 12M6 18 18 6" />,
  panel: <>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M15 4v16" />
  </>,
  activity: <path d="M2 12h4l3-9 5 18 3-9h5" />,
  refresh: <>
    <path d="M20 7v5h-5M4 17v-5h5" />
    <path d="M6 7a7 7 0 0 1 12-1l2 3M4 15l2 3a7 7 0 0 0 12-1" />
  </>,
  arrow: <path d="m5 5 16 7-16 7 3-7-3-7ZM8 12h13" />,
  globe: <>
    <circle cx="12" cy="12" r="9" />
    <ellipse cx="12" cy="12" rx="4" ry="9" />
    <path d="M3 12h18M5 7h14M5 17h14" />
  </>,
  scores: <path d="M4 20V10m5 10V4m6 16V8m5 12V2" />,
  image: <>
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <circle cx="8" cy="8" r="1.5" />
    <path d="m21 16-6-6-9 11M3 16l4-4 3 3" />
  </>,
  file: <>
    <path d="M14 2H5v20h14V7zM14 2v5h5" />
    <path d="M8 12h8M8 16h6" />
  </>,
  cpu: <>
    <rect x="6" y="6" width="12" height="12" rx="2" />
    <path d="M9 2v4m6-4v4M9 18v4m6-4v4M2 9h4m-4 6h4m12-6h4m-4 6h4" />
  </>,
  mic: <>
    <rect x="9" y="2" width="6" height="13" rx="3" />
    <path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8" />
  </>,
  external: <>
    <path d="M14 3h7v7m0-7L10 14" />
    <path d="M10 3H4v17h17v-6" />
  </>,
  edit: <path d="m15 4 5 5M3 21l5-1L21 7a2 2 0 0 0-5-5L3 15z" />,
  shield: <>
    <path d="M12 2 3 6v6c0 5 9 10 9 10s9-5 9-10V6z" />
    <path d="m8 12 3 3 5-6" />
  </>,
  alert: <>
    <path d="m12 3 10 18H2zM12 9v5" />
    <path d="M12 17h.01" />
  </>,
  user: <>
    <circle cx="12" cy="8" r="4" />
    <path d="M4 22v-2a8 8 0 0 1 16 0v2" />
  </>,
  search: <>
    <circle cx="10" cy="10" r="7" />
    <path d="m15 15 6 6" />
  </>,
  chevron: <path d="m9 5 7 7-7 7" />,
  clip: <path d="M20.5 11.5 12 20a5 5 0 0 1-7-7l9-9a3.6 3.6 0 0 1 5 5l-9 9a2.2 2.2 0 0 1-3-3l8-8" />,
  speaker: <>
    <path d="M3.5 9.5h3.2l4.8-4v13l-4.8-4H3.5z" />
    <path d="M15.2 9.2a4 4 0 0 1 0 5.6M17.9 6.6a7.6 7.6 0 0 1 0 10.8" />
  </>,
  speakerOff: <>
    <path d="M3.5 9.5h3.2l4.8-4v13l-4.8-4H3.5z" />
    <path d="m15.5 9.5 5 5m0-5-5 5" />
  </>,
} as const

export type IconName = keyof typeof paths

export function Icon({ name, ...props }: SVGProps<SVGSVGElement> & { name: IconName }) {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>{paths[name]}</svg>
}
