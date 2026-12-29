import { ReactFlowProvider } from '@xyflow/react'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { ZoomBar } from '@/canvas/ZoomBar'

function bar(props: Partial<Parameters<typeof ZoomBar>[0]> = {}) {
  const onMinimap = vi.fn()
  render(
    <ReactFlowProvider>
      <ZoomBar onFit={() => {}} minimapShown boardFits={false} onMinimap={onMinimap} {...props} />
    </ReactFlowProvider>,
  )
  return onMinimap
}

test('shows the zoom and switches the minimap', () => {
  const onMinimap = bar()
  expect(screen.getByRole('button', { name: 'Zoom 100%, set to 100%' })).toHaveTextContent('100%')
  fireEvent.click(screen.getByRole('button', { name: 'Hide minimap' }))
  expect(onMinimap).toHaveBeenCalledOnce()
  expect(screen.queryByRole('button', { name: 'Back to where you were' })).toBeNull()
})

test('has no use for a map while the whole board is on screen, and keeps its place', () => {
  bar({ boardFits: true })
  const map = screen.getByRole('button', { name: 'Hide minimap' })
  expect(map).toBeDisabled()
  expect(map).toHaveAttribute('title', 'The whole board is on screen')
})
