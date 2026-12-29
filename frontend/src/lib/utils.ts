import { createCn } from 'cn/config'

/** The text roles of `index.css`: without them `text-ui` would read as a color and drop out
 * beside `text-muted-foreground`. */
export const TEXT_ROLES = [
  'mark',
  'micro',
  'label',
  'caption',
  'ui',
  'body',
  'title',
  'heading',
  'display',
  'numeral',
  'initial',
]

export const cn = createCn({
  extend: {
    classGroups: {
      'font-size': [{ text: TEXT_ROLES }],
      rounded: [{ rounded: ['tag', 'control', 'surface', 'dialog'] }],
      shadow: [{ shadow: ['raised', 'chrome', 'float', 'overlay', 'lifted'] }],
    },
  },
})
