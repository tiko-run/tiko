import { act, fireEvent, renderHook } from '@testing-library/react'
import { ReactFlowProvider, type NodeChange } from '@xyflow/react'
import { expect, test, vi } from 'vitest'
import type { AppNode } from '@/canvas/types'
import { useGuides } from '@/canvas/useGuides'

test('elements moved freely after a snap stay where they are let go', () => {
  const nodes = ['a', 'b'].map((id) => ({
    id,
    type: 'sticky',
    position: { x: 0, y: 0 },
    measured: { width: 100, height: 100 },
    data: { text: '', color: 'yellow' },
  })) as AppNode[]
  const onNodesChange = vi.fn()
  const { result } = renderHook(() => useGuides(onNodesChange), {
    wrapper: ({ children }) => (
      <ReactFlowProvider initialNodes={nodes}>{children}</ReactFlowProvider>
    ),
  })
  const move = (to: number, dragging: boolean) =>
    act(() =>
      result.current.onNodesChange(
        nodes.map(({ id }): NodeChange<AppNode> => ({
          id,
          type: 'position',
          position: { x: to, y: to },
          dragging,
        })),
      ),
    )
  move(10, true)
  fireEvent.keyDown(document, { key: 'Control', code: 'ControlLeft', ctrlKey: true })
  move(50, true)
  fireEvent.keyUp(document, { key: 'Control', code: 'ControlLeft' })
  move(50, false)
  const last = onNodesChange.mock.calls.at(-1)![0] as { position: { x: number } }[]
  expect(last.map((c) => c.position.x)).toEqual([50, 50])
})
