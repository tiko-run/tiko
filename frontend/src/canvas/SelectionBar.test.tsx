import { fireEvent, render, screen, within } from '@testing-library/react'
import { ReactFlow, ReactFlowProvider } from '@xyflow/react'
import type { ReactNode } from 'react'
import { beforeAll, expect, test, vi } from 'vitest'
import { ArrowBar, placeBar, SelectionBar } from '@/canvas/SelectionBar'
import { selectionActions, type Offers } from '@/canvas/actions'
import type { AppEdge, AppNode } from '@/canvas/types'

beforeAll(() => {
  // xyflow measures nodes; jsdom has no layout.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
})

const at = { position: { x: 0, y: 0 }, width: 100, height: 100, selected: true }
const sticky = (id: string, color: string): AppNode =>
  ({ id, type: 'sticky', ...at, data: { text: '', color } }) as AppNode
const shape: AppNode = {
  id: 'h',
  type: 'shape',
  ...at,
  data: { shape: 'ellipse', text: '', color: 'none' },
}
const frame: AppNode = { id: 'f', type: 'frame', ...at, data: { title: '' } }
const text = (id: string, data: object = {}): AppNode =>
  ({ id, type: 'text', ...at, data: { text: '', ...data } }) as AppNode
const card = (id: string, collapsed: boolean): AppNode => ({
  id,
  type: 'task_card',
  ...at,
  data: { key: 'DEMO-1', collapsed },
})

function renderBar(
  nodes: AppNode[],
  {
    controls,
    movable = nodes.length,
    lock,
    ...offers
  }: {
    controls?: (side: 'top' | 'bottom') => ReactNode
    movable?: number
  } & Partial<Offers> = {},
) {
  const on = {
    onAlign: vi.fn(),
    onStyle: vi.fn(),
    onPreview: vi.fn(),
    onNarrow: vi.fn(),
    onCollapse: vi.fn(),
    onDuplicate: vi.fn(),
  }
  const { onCollapse, onDuplicate, ...bar } = on
  const ui = (nodes: AppNode[]) => (
    <ReactFlowProvider>
      <div style={{ width: 800, height: 600 }}>
        <ReactFlow nodes={nodes} />
        <SelectionBar
          nodes={nodes}
          movable={movable}
          {...bar}
          controls={controls}
          locked={lock?.locked ? { by: 'Ann' } : undefined}
          actions={selectionActions({
            cards: { expanded: 0, collapsed: 0 },
            onCollapse,
            onDuplicate,
            lock,
            ...offers,
          })}
        />
      </div>
    </ReactFlowProvider>
  )
  const view = render(ui(nodes))
  return { ...on, show: (next: AppNode[]) => view.rerender(ui(next)) }
}

const button = (name: string) => screen.getByRole('button', { name })
/** Opens the menu with everything the selection can do. */
const openMenu = () => {
  fireEvent.keyDown(button('More actions'), { key: 'Enter' })
  return screen.getAllByRole('menuitem').map((item) => item.textContent)
}
const names = () => screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'))

test('one sticky note: its name, the look and what people do most; the rest is in the menu', () => {
  const onDelete = vi.fn()
  const on = renderBar([sticky('a', 'yellow')], {
    onAddTimer: vi.fn(),
    onOrder: vi.fn(),
    stack: { on: false, toggle: vi.fn() },
    onDelete,
  })
  expect(screen.getByRole('img', { name: 'Sticky note' })).toBeTruthy()
  expect(names()).toEqual(['Color', 'Text', 'Duplicate', 'More actions'])
  fireEvent.click(button('Color'))
  expect(button('yellow fill').getAttribute('aria-pressed')).toBe('true')
  expect(screen.queryByRole('button', { name: 'no fill' })).toBeNull()
  fireEvent.click(button('blue fill'))
  expect(on.onStyle).toHaveBeenCalledWith({ color: 'blue' })
  fireEvent.click(button('Duplicate'))
  expect(on.onDuplicate).toHaveBeenCalled()
  const items = openMenu()
  expect(items.map((text) => text?.replace(/[^A-Za-z ].*$/, ''))).toEqual([
    'Make a stack',
    'Add reminder',
    'Bring to front',
    'Send to back',
    expect.stringContaining('Delete'),
  ])
})

test('notes in two colors: no swatch is picked, and a swatch previews on hover', () => {
  const on = renderBar([sticky('a', 'yellow'), sticky('b', 'pink')])
  expect(screen.getByRole('img', { name: '2 sticky notes' }).textContent).toBe('2')
  fireEvent.click(button('Color'))
  expect(button('yellow fill').getAttribute('aria-pressed')).toBe('false')
  expect(button('pink fill').getAttribute('aria-pressed')).toBe('false')
  fireEvent.pointerEnter(button('green fill'))
  expect(on.onPreview).toHaveBeenLastCalledWith({ color: 'green' })
  expect(on.onStyle).not.toHaveBeenCalled()
  fireEvent.pointerLeave(button('green fill').parentElement!)
  expect(on.onPreview).toHaveBeenLastCalledWith(null)
})

test('a shape and a frame share no fill and the six colors, a shape alone adds the plain fill', () => {
  renderBar([shape, frame])
  fireEvent.click(button('Color'))
  expect(button('no fill')).toBeTruthy()
  for (const color of ['yellow', 'orange', 'pink', 'violet', 'blue', 'green'])
    expect(button(`${color} fill`)).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'plain fill' })).toBeNull()
})

test('a shape alone offers the plain fill', () => {
  renderBar([shape])
  fireEvent.click(button('Color'))
  expect(button('plain fill')).toBeTruthy()
})

test('a mixed selection narrows to one type', () => {
  const on = renderBar([sticky('a', 'yellow'), sticky('b', 'yellow'), shape])
  fireEvent.click(button('Filter 3 objects'))
  expect(screen.getByRole('button', { name: /^Sticky notes\s*2$/ })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /^Shapes/ }))
  expect(on.onNarrow).toHaveBeenCalledWith('shape')
})

test('cards alone get Collapse', () => {
  const on = renderBar([card('a', false), card('b', true)], {
    cards: { expanded: 1, collapsed: 1 },
  })
  expect(screen.queryByRole('button', { name: 'Color' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Expand card' })).toBeNull()
  fireEvent.click(button('Collapse card'))
  expect(on.onCollapse).toHaveBeenCalledWith(true)
})

test('several types: what they share, a vote, and the menu', () => {
  renderBar([card('a', false), sticky('s', 'yellow')], {
    cards: { expanded: 1, collapsed: 0 },
    onVote: vi.fn(),
  })
  expect(names()).toEqual(['Filter 2 objects', 'Align', 'Start a vote', 'More actions'])
  expect(openMenu()).toContain('Collapse card')
})

test('collapsed cards offer Expand', () => {
  const on = renderBar([card('a', true)], { cards: { expanded: 0, collapsed: 1 } })
  fireEvent.click(button('Expand card'))
  expect(on.onCollapse).toHaveBeenCalledWith(false)
})

test('elements at different opacity read Mixed, and the slider starts at the highest', () => {
  renderBar([sticky('a', 'yellow'), { ...shape, data: { ...shape.data, opacity: 40 } } as AppNode])
  fireEvent.click(button('Color'))
  expect(screen.getByText('Mixed')).toBeTruthy()
  expect(screen.getByRole('slider', { name: 'Opacity' }).getAttribute('aria-valuenow')).toBe('100')
})

test('a task card in the selection takes no look', () => {
  renderBar([card('a', false), sticky('s', 'yellow')])
  expect(screen.queryByRole('button', { name: 'Color' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Opacity' })).toBeNull()
})

test('a shape offers the outline: widths and dashed, previewed before the pick', () => {
  const on = renderBar([shape])
  fireEvent.click(button('Color'))
  expect(button('1.5px outline').getAttribute('aria-pressed')).toBe('true')
  fireEvent.pointerEnter(button('3px outline'))
  expect(on.onPreview).toHaveBeenLastCalledWith({ stroke: 3 })
  fireEvent.click(button('Dashed'))
  expect(on.onStyle).toHaveBeenCalledWith({ dash: true })
})

test('a text has no fill: its opacity, then size and bold in one place', () => {
  const on = renderBar([text('a', { size: 'large', bold: true }), text('b', { size: 'large' })])
  expect(button('Opacity').textContent).toBe('100%')
  fireEvent.click(button('Text'))
  expect(button('Bold').getAttribute('aria-pressed')).toBe('false')
  fireEvent.click(button('Bold'))
  expect(on.onStyle).toHaveBeenLastCalledWith({ bold: true })
  expect(button('Large').getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(button('Small'))
  expect(on.onStyle).toHaveBeenLastCalledWith({ size: 'small' })
})

test('a note takes a size as a number or a word, and a side', () => {
  const on = renderBar([sticky('a', 'yellow')])
  expect(button('Text').textContent).toBe('14')
  fireEvent.click(button('Text'))
  const field = screen.getByRole('spinbutton', { name: 'Text size in pixels' })
  fireEvent.change(field, { target: { value: '3' } })
  fireEvent.change(field, { target: { value: '300' } })
  expect(on.onStyle).not.toHaveBeenCalled()
  fireEvent.change(field, { target: { value: '30' } })
  expect(on.onStyle).toHaveBeenLastCalledWith({ font: 30 })
  expect(button('Text left').getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(button('Text centered'))
  expect(on.onStyle).toHaveBeenLastCalledWith({ align: 'center' })
  expect(button('Text at the top').getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(button('Text in the middle'))
  expect(on.onStyle).toHaveBeenLastCalledWith({ valign: 'middle' })
})

test('a module brings its own controls into the bar', () => {
  const gantt = { id: 'g', type: 'module', ...at, data: { kind: 'gantt', content: {} } } as AppNode
  renderBar([gantt], {
    controls: (side) => <button type="button">{`Weeks ${side}`}</button>,
  })
  const bar = screen.getByRole('toolbar', { name: 'Selection' })
  // No room above a module at the top of the canvas: the bar and its popovers go below.
  expect(within(bar).getByRole('button', { name: 'Weeks bottom' })).toBeTruthy()
  expect(within(bar).getByRole('button', { name: 'More actions' })).toBeTruthy()
})

test('two elements get the six alignments and no distribution', () => {
  const on = renderBar([sticky('a', 'yellow'), sticky('b', 'blue')])
  fireEvent.click(button('Align'))
  expect(screen.queryByRole('button', { name: 'Distribute horizontally' })).toBeNull()
  fireEvent.click(button('Align top'))
  expect(on.onAlign).toHaveBeenCalledWith('top')
})

test('three elements can be distributed', () => {
  const on = renderBar([sticky('a', 'yellow'), sticky('b', 'blue'), sticky('c', 'pink')])
  fireEvent.click(button('Align'))
  fireEvent.click(button('Distribute vertically'))
  expect(on.onAlign).toHaveBeenCalledWith('vertical')
})

test('one element on its own offers no align', () => {
  renderBar([sticky('a', 'yellow'), sticky('b', 'blue')], { movable: 1 })
  expect(screen.queryByRole('button', { name: 'Align' })).toBeNull()
})

// A 1200x800 canvas, the focus timer at the top center and the menu in the top left corner.
const timer = { left: 468, right: 732, bottom: 110 }
const menu = { left: 16, right: 300, bottom: 58 }
const bar = { width: 400, height: 40 }
const selection = (left: number, top: number, right: number, bottom: number) => ({
  left,
  top,
  right,
  bottom,
  width: 1200,
  height: 800,
})

test('a selection near the top puts the bar below the focus timer, not under it', () => {
  const place = placeBar(selection(200, 100, 1000, 700), bar, [timer, menu])
  expect(place.above).toBe(false)
  expect(place.top).toBeGreaterThanOrEqual(timer.bottom + 8)
})

test('the bar goes above the selection once it fits under the focus timer', () => {
  const place = placeBar(selection(200, 200, 1000, 700), bar, [timer, menu])
  expect(place).toEqual({ left: 600, top: 148, above: true })
})

test('without the focus timer the bar keeps close to the top', () => {
  const place = placeBar(selection(200, 100, 1000, 700), bar, [menu])
  expect(place).toEqual({ left: 600, top: 48, above: true })
})

test('only panels over the bar push it down', () => {
  // A bar on the right side spans neither the timer nor the menu.
  const place = placeBar(selection(900, 70, 1100, 300), bar, [timer, menu])
  expect(place).toEqual({ left: 992, top: 18, above: true })
})

function renderArrowBar(edges: AppEdge[], addLabel = false) {
  const on = {
    onStyle: vi.fn(),
    onPreview: vi.fn(),
    onDelete: vi.fn(),
    onAddLabel: addLabel ? vi.fn() : undefined,
  }
  const ends = [sticky('a', 'yellow'), { ...sticky('b', 'blue'), position: { x: 300, y: 0 } }]
  render(
    <ReactFlowProvider>
      <div style={{ width: 800, height: 600 }}>
        <ReactFlow nodes={ends.map((n) => ({ ...n, selected: false }))} />
        <ArrowBar edges={edges} {...on} />
      </div>
    </ReactFlowProvider>,
  )
  return on
}

const arrow = (id: string, label?: AppEdge['data']): AppEdge => ({
  id,
  source: 'a',
  target: 'b',
  selected: true,
  data: label,
})

test('an arrow without a label offers to add one and nothing to style', () => {
  const on = renderArrowBar([arrow('e')], true)
  expect(screen.getByRole('toolbar').textContent).toContain('Arrow')
  expect(screen.queryByRole('button', { name: 'Color' })).toBeNull()
  fireEvent.click(button('Add label'))
  fireEvent.click(button('Delete'))
  expect(on.onAddLabel).toHaveBeenCalled()
  expect(on.onDelete).toHaveBeenCalled()
})

test('labelled arrows take a fill and a text size, previewed on hover', () => {
  const on = renderArrowBar([
    arrow('e', { label: { text: 'a', color: 'pink' } }),
    arrow('f', { label: { text: 'b', size: 'large' } }),
  ])
  expect(screen.getByRole('toolbar').textContent).toContain('2 arrows')
  expect(screen.queryByRole('button', { name: 'Add label' })).toBeNull()
  fireEvent.click(button('Color'))
  expect(button('pink fill').getAttribute('aria-pressed')).toBe('false')
  fireEvent.pointerEnter(button('green fill'))
  expect(on.onPreview).toHaveBeenLastCalledWith({ color: 'green' })
  fireEvent.click(button('no fill'))
  expect(on.onStyle).toHaveBeenCalledWith({ color: 'none' })
  fireEvent.click(button('Text'))
  fireEvent.click(button('Small'))
  expect(on.onStyle).toHaveBeenLastCalledWith({ size: 'small' })
})

const held = (node: AppNode) => ({ ...node, data: { ...node.data, lock: 'ann' } }) as AppNode

test('a locked element says who locked it and keeps Unlock in sight', () => {
  const toggle = vi.fn()
  renderBar([held(sticky('a', 'yellow'))], { movable: 0, lock: { locked: true, toggle } })
  expect(screen.getByRole('toolbar', { name: 'Selection' }).textContent).toContain('Locked by Ann')
  expect(names()).toEqual(['Duplicate', 'Unlock', 'More actions'])
  fireEvent.click(button('Unlock'))
  expect(toggle).toHaveBeenCalled()
})

test('a frame hides what it holds from the bar; Lock waits in the menu', () => {
  const toggle = vi.fn()
  renderBar([frame], {
    hide: { hidden: false, toggle },
    lock: { locked: false, toggle: vi.fn() },
  })
  expect(names()).toEqual(['Color', 'Hide contents', 'Duplicate', 'More actions'])
  fireEvent.click(button('Hide contents'))
  expect(toggle).toHaveBeenCalled()
  expect(openMenu().some((item) => item?.startsWith('Lock'))).toBe(true)
})

test('beside a locked element the controls follow the ones that can change', () => {
  const on = renderBar([held(text('a')), text('b', { bold: true })])
  fireEvent.click(button('Text'))
  expect(button('Bold').getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(button('Bold'))
  expect(on.onStyle).toHaveBeenCalledWith({ bold: false })
})

test('an undo under the open slider brings Mixed back', () => {
  const at = (opacity: number) => ({ ...shape, data: { ...shape.data, opacity } }) as AppNode
  const { show } = renderBar([sticky('a', 'yellow'), at(40)])
  fireEvent.click(button('Color'))
  fireEvent.keyDown(screen.getByRole('slider', { name: 'Opacity' }), { key: 'ArrowLeft' })
  expect(screen.getByText('95%')).toBeTruthy()
  const faint = sticky('a', 'yellow')
  show([{ ...faint, data: { ...faint.data, opacity: 95 } } as AppNode, at(95)])
  expect(screen.getByText('95%')).toBeTruthy()
  show([sticky('a', 'yellow'), at(40)])
  expect(screen.getByText('Mixed')).toBeTruthy()
})
