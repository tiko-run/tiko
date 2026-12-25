import { SHAPE_MIN } from '@/canvas/shapes'

/** The smallest an element gets, by its handles and by snapping alike. */
export const MIN_SIZE = {
  sticky: { width: 80, height: 60 },
  text: { width: 40, height: 24 },
  frame: { width: 160, height: 120 },
  image: { width: 24, height: 24 },
  shape: SHAPE_MIN,
}
