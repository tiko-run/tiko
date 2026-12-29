import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { MenuPages } from '@/components/MenuPages'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

const item = (name: string) => screen.getByRole('menuitem', { name })

test('a second page opens in the same menu, by click and by keys, and goes back', () => {
  const pick = vi.fn()
  render(
    <DropdownMenu>
      <DropdownMenuTrigger>Menu</DropdownMenuTrigger>
      <DropdownMenuContent>
        <MenuPages
          kit={{ Item: DropdownMenuItem, Separator: DropdownMenuSeparator }}
          pages={{ Move: <DropdownMenuItem onSelect={pick}>Team</DropdownMenuItem> }}
        >
          {(more) => (
            <>
              <DropdownMenuItem>Rename</DropdownMenuItem>
              {more('Move')}
            </>
          )}
        </MenuPages>
      </DropdownMenuContent>
    </DropdownMenu>,
  )
  const open = () => fireEvent.keyDown(screen.getByText('Menu'), { key: 'Enter' })
  open()
  fireEvent.click(item('Move'))
  expect(screen.getAllByRole('menu')).toHaveLength(1)
  expect(screen.queryByRole('menuitem', { name: 'Rename' })).toBeNull()
  expect(item('Team')).toHaveFocus()
  fireEvent.keyDown(item('Team'), { key: 'ArrowLeft' })
  expect(item('Move')).toHaveFocus()
  fireEvent.keyDown(item('Move'), { key: 'ArrowRight' })
  fireEvent.click(item('Team'))
  expect(pick).toHaveBeenCalled()
  // Opened again, it starts from the first page.
  open()
  expect(item('Rename')).toBeInTheDocument()
})
