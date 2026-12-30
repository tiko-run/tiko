import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createEvent, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { CanvasContextMenu } from '@/canvas/CanvasContextMenu'

const menu = (disabled: boolean) => (
  <QueryClientProvider client={new QueryClient()}>
    <CanvasContextMenu
      disabled={disabled}
      target={{ kind: 'pane', point: { x: 10, y: 10 } }}
      onPlace={vi.fn()}
      onAddShape={vi.fn()}
      onAddSticker={vi.fn()}
      onAddCards={vi.fn()}
      onAddModule={vi.fn()}
      onAddImages={vi.fn()}
      actions={[]}
    >
      <div>
        <div className="react-flow__pane" data-testid="pane" />
      </div>
    </CanvasContextMenu>
  </QueryClientProvider>
)

test('a board that becomes editable is not built anew', () => {
  const { rerender } = render(menu(true))
  const pane = screen.getByTestId('pane')
  rerender(menu(false))
  expect(screen.getByTestId('pane')).toBe(pane)
  fireEvent.contextMenu(pane)
  expect(screen.getByRole('menu')).toBeInTheDocument()
  // The connection is lost while the menu is open.
  rerender(menu(true))
  expect(screen.queryByRole('menu')).toBeNull()
  // Back again, nothing opens by itself.
  rerender(menu(false))
  expect(screen.queryByRole('menu')).toBeNull()
  expect(screen.getByTestId('pane')).toBe(pane)
})

test('the box for a task card does not come back with the connection', async () => {
  const { rerender } = render(menu(false))
  fireEvent.contextMenu(screen.getByTestId('pane'))
  fireEvent.click(screen.getByRole('menuitem', { name: /Task card/ }))
  expect(await screen.findByRole('dialog')).toBeInTheDocument()
  rerender(menu(true))
  rerender(menu(false))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

test("a board one can only view has the browser's own menu", () => {
  render(menu(true))
  const pane = screen.getByTestId('pane')
  const event = createEvent.contextMenu(pane)
  fireEvent(pane, event)
  expect(event.defaultPrevented).toBe(false)
  expect(screen.queryByRole('menu')).toBeNull()
})
