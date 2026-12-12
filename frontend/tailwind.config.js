/** @type {import('tailwindcss').Config} */
// The colour and font names from the cockpit mockup. Values live as CSS variables in src/index.css.
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        void: 'var(--void)',
        glass: 'var(--glass)',
        'glass-hi': 'var(--glass-hi)',
        edge: 'var(--edge)',
        fg: 'var(--fg)',
        dim: 'var(--dim)',
        ion: 'var(--ion)',
        'ion-deep': 'var(--ion-deep)',
        flare: 'var(--flare)',
        ok: 'var(--ok)',
        warn: 'var(--warn)',
        bad: 'var(--bad)',
      },
      fontFamily: {
        hud: ['Orbitron', '"Space Grotesk"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
    },
  },
  plugins: [],
}
