/** Two lines with the key and who has the task, one, a smaller one, or a bare stripe. */
export type Density = 'roomy' | 'compact' | 'small' | 'slim'

export const LANE = { roomy: 42, compact: 20, small: 16, slim: 5 }
export const GAP = { roomy: 4, compact: 2, small: 2, slim: 2 }
export const TOP = { roomy: 26, compact: 26, small: 20, slim: 18 }
// The line under the bars for "+3"; stripes have no room for it.
export const MORE = { roomy: 18, compact: 18, small: 16, slim: 0 }

/** A week lower than this would draw its bars over the next one. */
export const minWeek = (density: Density) =>
  TOP[density] + LANE[density] + GAP[density] + MORE[density]
