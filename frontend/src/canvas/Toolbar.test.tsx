import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { trackInputModality } from '@/lib/input-modality'
import { MoreTools } from '@/canvas/MoreTools'
import { isJql, Toolbar } from '@/canvas/Toolbar'

const task = {
  source: 'demo',
  key: 'DEMO-1',
  state: 'ok',
  summary: 'Rotate the staging certificates',
  status_name: 'To Do',
  status_category: 'new',
  type_name: 'Task',
  assignee_name: null,
  priority_name: null,
  updated: null,
  url: 'https://jira.example.com/browse/DEMO-1',
  fetched_at: '2026-10-05T07:00:00Z',
}

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

function renderToolbar(
  onAddCards = vi.fn(),
  onTool = vi.fn(),
  onAddModule = vi.fn(),
  onShape = vi.fn(),
) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Toolbar
        tool="select"
        onTool={onTool}
        onShape={onShape}
        onAddCards={onAddCards}
        onImages={vi.fn()}
        onAddModule={onAddModule}
        onSticker={vi.fn()}
      />
    </QueryClientProvider>,
  )
  return onAddCards
}

test('has no card input until the task card tool is picked', () => {
  renderToolbar()
  expect(screen.queryByLabelText('Issue keys, links or JQL')).toBeNull()
})

test('adds a card from the popover and closes it', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ task }), { status: 200 })),
  )
  const onAddCards = renderToolbar()
  fireEvent.click(screen.getByRole('button', { name: 'Task card' }))
  const field = await screen.findByLabelText('Issue keys, links or JQL')
  fireEvent.change(field, { target: { value: 'DEMO-1' } })
  fireEvent.submit(field)

  await waitFor(() => expect(onAddCards).toHaveBeenCalledWith([task]))
  await waitFor(() => expect(screen.queryByLabelText('Issue keys, links or JQL')).toBeNull())
})

test('closes the popover on Escape', async () => {
  renderToolbar()
  fireEvent.click(screen.getByRole('button', { name: 'Task card' }))
  const field = await screen.findByLabelText('Issue keys, links or JQL')
  fireEvent.keyDown(field, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByLabelText('Issue keys, links or JQL')).toBeNull())
})

test('adds several cards at once and keeps the ones that failed in the field', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      const { ref } = JSON.parse(init.body as string)
      if (ref === 'NOPE') {
        return new Response(
          JSON.stringify({ error: { code: 'invalid_ref', message: 'Not a Jira key or link' } }),
          { status: 422 },
        )
      }
      return new Response(JSON.stringify({ task: { ...task, key: ref } }), { status: 200 })
    }),
  )
  const onAddCards = renderToolbar()
  fireEvent.click(screen.getByRole('button', { name: 'Task card' }))
  const field = await screen.findByLabelText('Issue keys, links or JQL')
  fireEvent.change(field, { target: { value: 'DEMO-1, DEMO-2,NOPE DEMO-1' } })
  fireEvent.submit(field)

  await waitFor(() => expect(onAddCards).toHaveBeenCalledWith([task, { ...task, key: 'DEMO-2' }]))
  expect(await screen.findByRole('alert')).toHaveTextContent('NOPE:')
  expect(screen.getByLabelText('Issue keys, links or JQL')).toHaveValue('NOPE')
})

test('tells a JQL query from keys and links', () => {
  expect(isJql('DEMO-1, DEMO-2')).toBe(false)
  expect(isJql('https://jira.example.com/browse/DEMO-1')).toBe(false)
  expect(isJql('NOPE')).toBe(false)
  expect(isJql('project = DEV AND status != Done')).toBe(true)
  expect(isJql('key in (DEMO-1, DEMO-2)')).toBe(true)
})

test('adds the tasks a JQL query finds and keeps the form open when some are left', async () => {
  const fetch = vi.fn(
    async () =>
      new Response(JSON.stringify({ tasks: [task], total: 3 }), {
        status: 200,
      }),
  )
  vi.stubGlobal('fetch', fetch)
  const onAddCards = renderToolbar()
  fireEvent.click(screen.getByRole('button', { name: 'Task card' }))
  const field = await screen.findByLabelText('Issue keys, links or JQL')
  fireEvent.change(field, { target: { value: 'project = DEMO' } })
  fireEvent.submit(field)

  await waitFor(() => expect(onAddCards).toHaveBeenCalledWith([task]))
  expect(fetch).toHaveBeenCalledWith('/api/tasks/search', expect.anything())
  expect(await screen.findByRole('alert')).toHaveTextContent('Added 1 of 3.')
})

test('says about for a count the tracker only estimates', async () => {
  const fetch = vi.fn(
    async () =>
      new Response(JSON.stringify({ tasks: [task], total: 140, estimated: true }), {
        status: 200,
      }),
  )
  vi.stubGlobal('fetch', fetch)
  renderToolbar()
  fireEvent.click(screen.getByRole('button', { name: 'Task card' }))
  const field = await screen.findByLabelText('Issue keys, links or JQL')
  fireEvent.change(field, { target: { value: 'project = DEMO' } })
  expect(await screen.findByText('About 140 tasks match, the first 50 are added.')).toBeTruthy()
  fireEvent.submit(field)
  expect(await screen.findByRole('alert')).toHaveTextContent('Added 1 of about 140.')
})

test('links to what each tracker takes instead of listing it', async () => {
  renderToolbar()
  fireEvent.click(screen.getByRole('button', { name: 'Task card' }))
  const link = await screen.findByRole('link', { name: 'What you can add' })
  expect(link).toHaveAttribute('href', 'https://docs.tiko.run/what-you-can-add/')
})

test('picks tools from the keyboard', () => {
  const onTool = vi.fn()
  renderToolbar(vi.fn(), onTool)
  fireEvent.keyDown(document, { key: 'f', code: 'KeyF' })
  expect(onTool).toHaveBeenCalledWith('frame')
  expect(screen.getByRole('button', { name: 'Frame' })).toHaveAttribute('title', 'Frame (F)')
})

const openMore = () =>
  fireEvent.keyDown(screen.getByRole('button', { name: 'More tools' }), { key: 'Enter' })

test('the toolbar keeps eight buttons; the rest is under + by name', async () => {
  const onAddModule = vi.fn()
  const onTool = vi.fn()
  renderToolbar(vi.fn(), onTool, onAddModule)
  expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
    'Select',
    'Hand',
    'Task card',
    'Sticky note',
    'Text',
    'Frame',
    'Shapes',
    'More tools',
  ])
  openMore()
  const names = screen.getAllByRole('menuitem').map((item) => item.getAttribute('aria-label'))
  expect(names).toEqual(['Gantt', 'Calendar', 'Reminder', 'Image', 'Sticker', 'Code'])
  fireEvent.click(screen.getByRole('menuitem', { name: 'Gantt' }))
  expect(onAddModule).toHaveBeenCalledWith('gantt')
  await waitFor(() => expect(screen.queryByRole('menuitem')).toBeNull())
  openMore()
  fireEvent.click(screen.getByRole('menuitem', { name: 'Code' }))
  expect(onTool).toHaveBeenCalledWith('code')
})

test('picks a shape from the gallery and closes it', async () => {
  const onShape = vi.fn()
  renderToolbar(vi.fn(), vi.fn(), vi.fn(), onShape)
  fireEvent.keyDown(document, { key: 's', code: 'KeyS' })
  const rhombus = await screen.findByRole('button', { name: 'Rhombus' })
  expect(screen.getByRole('button', { name: 'Rectangle' })).not.toHaveFocus()
  fireEvent.click(rhombus)
  expect(onShape).toHaveBeenCalledWith('rhombus')
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Rhombus' })).toBeNull())
})

test('an empty field offers the recent inputs, and a pick adds its cards', async () => {
  localStorage.setItem('tiko.card.recent', JSON.stringify(['DEMO-3', 'DEMO-2']))
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      const ref = init?.body ? JSON.parse(init.body as string).ref : undefined
      if (ref === 'NOPE') {
        return new Response(
          JSON.stringify({ error: { code: 'invalid_ref', message: 'Not a Jira key or link' } }),
          { status: 422 },
        )
      }
      return new Response(JSON.stringify({ task: { ...task, key: ref } }), { status: 200 })
    }),
  )
  const onAddCards = renderToolbar()
  fireEvent.click(screen.getByRole('button', { name: 'Task card' }))
  const field = await screen.findByLabelText('Issue keys, links or JQL')
  const list = screen.getByRole('listbox', { name: 'Recent inputs' })
  expect(
    within(list)
      .getAllByRole('option')
      .map((o) => o.textContent),
  ).toEqual(['DEMO-3', 'DEMO-2'])

  fireEvent.change(field, { target: { value: 'N' } })
  expect(screen.queryByRole('listbox', { name: 'Recent inputs' })).toBeNull()
  fireEvent.change(field, { target: { value: 'NOPE' } })
  fireEvent.submit(field)
  expect(await screen.findByRole('alert')).toHaveTextContent('NOPE:')
  expect(JSON.parse(localStorage.getItem('tiko.card.recent')!)).toEqual(['DEMO-3', 'DEMO-2'])

  fireEvent.change(field, { target: { value: '' } })
  fireEvent.keyDown(field, { key: 'ArrowDown' })
  fireEvent.keyDown(field, { key: 'Enter' })
  await waitFor(() => expect(onAddCards).toHaveBeenCalledWith([{ ...task, key: 'DEMO-2' }]))
  expect(JSON.parse(localStorage.getItem('tiko.card.recent')!)).toEqual(['DEMO-2', 'DEMO-3'])
})

test('an add that leaves the form open shows itself in the list at once', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      const ref = init?.body ? JSON.parse(init.body as string).ref : undefined
      if (ref === 'NOPE') {
        return new Response(
          JSON.stringify({ error: { code: 'invalid_ref', message: 'Not a Jira key or link' } }),
          { status: 422 },
        )
      }
      return new Response(JSON.stringify({ task: { ...task, key: ref } }), { status: 200 })
    }),
  )
  renderToolbar()
  fireEvent.click(screen.getByRole('button', { name: 'Task card' }))
  const field = await screen.findByLabelText('Issue keys, links or JQL')
  fireEvent.change(field, { target: { value: 'DEMO-1, NOPE' } })
  fireEvent.submit(field)
  await waitFor(() => expect(field).toHaveValue('NOPE'))
  fireEvent.change(field, { target: { value: '' } })
  const list = screen.getByRole('listbox', { name: 'Recent inputs' })
  expect(within(list).getByRole('option')).toHaveTextContent('DEMO-1, NOPE')
})

test('Image under + and I open the picker, and picked files are added', () => {
  const onImages = vi.fn()
  const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Toolbar
        tool="select"
        onTool={vi.fn()}
        onShape={vi.fn()}
        onAddCards={vi.fn()}
        onImages={onImages}
        onAddModule={vi.fn()}
        onSticker={vi.fn()}
      />
    </QueryClientProvider>,
  )
  openMore()
  fireEvent.click(screen.getByRole('menuitem', { name: 'Image' }))
  fireEvent.keyDown(document.body, { key: 'i', code: 'KeyI' })
  expect(click).toHaveBeenCalledTimes(2)
  const shot = new File(['png'], 'shot.png', { type: 'image/png' })
  fireEvent.change(screen.getByTestId('image-picker'), { target: { files: [shot] } })
  expect(onImages).toHaveBeenCalledWith([shot])
  click.mockRestore()
})

test('the button of the menu tells what it was closed with, and forgets it', () => {
  renderToolbar()
  const more = screen.getByRole('button', { name: 'More tools' })
  const open = () => fireEvent.keyDown(more, { key: 'Enter' })
  open()
  fireEvent.click(screen.getByRole('menuitem', { name: 'Gantt' }))
  expect(more.dataset.picked).toBe('gantt')
  open()
  expect(more.dataset.picked).toBeUndefined()
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
  expect(more.getAttribute('aria-expanded')).toBe('false')
  expect(more.dataset.picked).toBe('nothing')
})

test('Escape hands the focus back to the menu button for the keyboard, from stickers too', async () => {
  trackInputModality()
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ stickers: [] }), { status: 200 })),
  )
  renderToolbar()
  const more = screen.getByRole('button', { name: 'More tools' })
  fireEvent.keyDown(document.body, { key: 'Tab' })
  more.focus()
  fireEvent.keyDown(more, { key: 'Enter' })
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
  await waitFor(() => expect(document.activeElement).toBe(more))
  fireEvent.keyDown(more, { key: 'Enter' })
  fireEvent.click(screen.getByRole('menuitem', { name: 'Sticker' }))
  const search = await screen.findByRole('textbox', { name: 'Search stickers' })
  await waitFor(() => expect(document.activeElement).toBe(search))
  fireEvent.keyDown(search, { key: 'Escape' })
  await waitFor(() => expect(document.activeElement).toBe(more))
  fireEvent.pointerDown(document.body)
})

test('a pick from the menu outdoes the tool in use, and a new tool outdoes the pick', () => {
  function Menu({ active }: { active: 'timer' | 'code' }) {
    const [open, setOpen] = useState(false)
    const none = vi.fn()
    return (
      <MoreTools
        {...{ open, active, onTool: none, onImage: none, onStickers: none, onModule: none }}
        onOpenChange={setOpen}
      />
    )
  }
  const { rerender } = render(<Menu active="timer" />)
  const more = screen.getByRole('button', { name: 'More tools' })
  expect(more.dataset.picked).toBe('timer')
  fireEvent.keyDown(more, { key: 'Enter' })
  fireEvent.click(screen.getByRole('menuitem', { name: 'Gantt' }))
  expect(more.dataset.picked).toBe('gantt')
  fireEvent.keyDown(more, { key: 'Enter' })
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
  expect(more.dataset.picked).toBe('nothing')
  rerender(<Menu active="code" />)
  expect(more.dataset.picked).toBe('code')
})
