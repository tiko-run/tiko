// Stage fills sit at the sticky note lightness, so a plan reads as quietly as the board in both themes.
export function stageColors(hue: number) {
  return {
    background: `oklch(var(--stage-fill) ${hue})`,
    color: `oklch(var(--stage-ink) ${hue})`,
    boxShadow: `inset 0 0 0 1px oklch(var(--stage-edge) ${hue})`,
  }
}
