/** @type {import('tailwindcss').Config} */
// Shared semantic colors keep streamed answers and tool states consistent with the app shell.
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
        hud: ['"Space Grotesk"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        sans: ['"DM Sans"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
    },
  },
  plugins: [],
}
