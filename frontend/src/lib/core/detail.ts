// How much of the core to draw at a given size, and how heavily.
// At 300px the full wireframe reads well; drawn the same way at 38px it turns into a green dot,
// so the smaller sizes get fewer, heavier lines.

export type CoreDetail = {
  tier: 'small' | 'medium' | 'large'
  rows: number // rings of latitude
  segments: number // grid points around each ring
  meridianEvery: number // a line of longitude at every n-th point
  dotEvery: number // a dot at every n-th point
  radius: number // of the sphere, px
  line: number // stroke width of the grid, px
  dot: number // radius of a dot at the front of the sphere, px; 0 = no dots
  ticks: number // marks on the outer ring; 0 = no ring
  orbit: boolean // the orbit arcs and their marker
  interval: number // ms between frames
}

/** `size` is the width of the square the core is drawn in, in CSS pixels. */
export function coreDetail(size: number): CoreDetail {
  const box = Number.isFinite(size) && size > 0 ? size : 0
  if (box < 56) {
    return { tier: 'small', rows: 5, segments: 24, meridianEvery: 4, dotEvery: 24, radius: box * 0.4, line: 1, dot: 0, ticks: 0, orbit: false, interval: 50 }
  }
  if (box < 132) {
    return { tier: 'medium', rows: 9, segments: 32, meridianEvery: 4, dotEvery: 4, radius: box * 0.36, line: Math.max(0.75, box / 110), dot: box / 90, ticks: 24, orbit: true, interval: 40 }
  }
  return { tier: 'large', rows: 21, segments: 48, meridianEvery: 3, dotEvery: 1, radius: box * 0.345, line: Math.max(0.6, box / 400), dot: box / 260, ticks: 48, orbit: true, interval: 33 }
}
