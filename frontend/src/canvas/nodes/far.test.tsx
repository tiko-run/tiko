import { render, screen } from '@testing-library/react'
import { ReactFlow, ReactFlowProvider } from '@xyflow/react'
import { beforeAll, expect, test } from 'vitest'
import { FarCode, FarSticky, farView } from '@/canvas/nodes/far'
import { StickyNode } from '@/canvas/nodes/StickyNode'
import { FarContext } from '@/canvas/readonly'
import type { AppNode } from '@/canvas/types'

const nodeTypes = { sticky: farView(StickyNode, FarSticky) }

beforeAll(() => {
  // xyflow measures nodes; jsdom has no layout.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
})

const notes: AppNode[] = [
  {
    id: 's',
    type: 'sticky',
    position: { x: 0, y: 0 },
    width: 200,
    height: 160,
    data: { text: 'Book the flight and the hotel for the first week', color: 'yellow' },
  },
]

function Board({ far }: { far: boolean }) {
  return (
    <FarContext.Provider value={far}>
      <div style={{ width: 800, height: 600 }}>
        <ReactFlow nodes={notes} nodeTypes={nodeTypes} />
      </div>
    </FarContext.Provider>
  )
}

test('far out a note is a block of bars with no text and no arrow dots', () => {
  render(
    <ReactFlowProvider>
      <Board far />
    </ReactFlowProvider>,
  )
  expect(screen.queryByText(/Book the flight/)).toBeNull()
  expect(document.querySelectorAll('.react-flow__node span.bg-current')).toHaveLength(2)
  expect(document.querySelector('.react-flow__handle')).toBeNull()
})

test('off screen, but not far out, a light note still has its words', () => {
  render(
    <ReactFlowProvider>
      <FarContext.Provider value={false}>
        <div style={{ width: 800, height: 600 }}>
          <ReactFlow nodes={notes} nodeTypes={{ sticky: FarSticky }} />
        </div>
      </FarContext.Provider>
    </ReactFlowProvider>,
  )
  expect(screen.getByText(/Book the flight/)).toBeTruthy()
  expect(document.querySelector('.react-flow__node span.bg-current')).toBeNull()
  expect(document.querySelector('.react-flow__handle')).toBeNull()
})

test('zoomed back in the note shows its text and dots again', () => {
  const { rerender } = render(
    <ReactFlowProvider>
      <Board far />
    </ReactFlowProvider>,
  )
  rerender(
    <ReactFlowProvider>
      <Board far={false} />
    </ReactFlowProvider>,
  )
  expect(screen.getByText(/Book the flight/)).toBeTruthy()
  expect(document.querySelectorAll('.react-flow__handle')).toHaveLength(4)
})

test('a note shown close at first is full at once', () => {
  render(
    <ReactFlowProvider>
      <Board far={false} />
    </ReactFlowProvider>,
  )
  expect(screen.getByText(/Book the flight/)).toBeTruthy()
})

test('far out a folded code block is its header height, with no body padding', () => {
  const folded: AppNode[] = [
    {
      id: 'k',
      type: 'code',
      position: { x: 0, y: 0 },
      width: 320,
      data: { text: 'a\nb\nc', language: 'plain', collapsed: true },
    },
  ]
  render(
    <ReactFlowProvider>
      <FarContext.Provider value>
        <div style={{ width: 800, height: 600 }}>
          <ReactFlow nodes={folded} nodeTypes={{ code: FarCode }} />
        </div>
      </FarContext.Provider>
    </ReactFlowProvider>,
  )
  const block = document.querySelector('.react-flow__node > div') as HTMLElement
  expect(block.style.height).toBe('34px')
  expect(block.className).not.toContain('pt-11')
})
