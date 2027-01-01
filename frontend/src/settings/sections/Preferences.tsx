import { Monitor, Moon, Sun } from 'lucide-react'
import { useState } from 'react'
import { canPaint, PAINTED, writePainted } from '@/canvas/paint/enabled'
import { readPasteAs, writePasteAs, type PasteAs } from '@/canvas/paste'
import { useWheel, writeWheel, type Wheel } from '@/canvas/wheel'
import { Segmented } from '@/components/ui/segmented'
import { Switch } from '@/components/ui/switch'
import { setFocusVisible, useFocusVisible } from '@/focus/store'
import { readOpenIn, writeOpenIn, type OpenIn } from '@/lib/task-links'
import { useTheme, type Theme } from '@/lib/theme'
import { Group, Item, Panel, SectionHeader } from '@/settings/sections/Section'

// Kept in this browser, not on the server, like the other view preferences.
export function Preferences() {
  const { theme, setTheme } = useTheme()
  const [pasteAs, setPasteAs] = useState<PasteAs>(readPasteAs)
  const [openIn, setOpenIn] = useState<OpenIn>(readOpenIn)
  const wheel = useWheel()
  const focus = useFocusVisible()
  return (
    <div className="flex flex-col gap-6">
      <SectionHeader title="Appearance" description="Kept in this browser." />
      <Panel>
        <Item title="Theme" id="set-theme">
          <Segmented
            aria-labelledby="set-theme"
            value={theme}
            onValueChange={(value) => setTheme(value as Theme)}
            options={[
              { value: 'light', label: 'Light', icon: <Sun strokeWidth={1.75} /> },
              { value: 'dark', label: 'Dark', icon: <Moon strokeWidth={1.75} /> },
              { value: 'system', label: 'System', icon: <Monitor strokeWidth={1.75} /> },
            ]}
          />
        </Item>
      </Panel>
      <Group title="On the board">
        <Item
          title="Mouse wheel"
          id="set-wheel"
          hint="Auto zooms with a mouse and scrolls with a trackpad. A pinch always zooms."
        >
          <Segmented
            aria-labelledby="set-wheel"
            value={wheel}
            onValueChange={(next) => writeWheel(next as Wheel)}
            options={[
              { value: 'auto', label: 'Auto' },
              { value: 'zoom', label: 'Zoom' },
              { value: 'scroll', label: 'Scroll' },
            ]}
          />
        </Item>
        <Item title="Paste text as" id="set-paste" hint="Task keys and links always become cards.">
          <Segmented
            aria-labelledby="set-paste"
            value={pasteAs}
            onValueChange={(next) => {
              setPasteAs(next as PasteAs)
              writePasteAs(next as PasteAs)
            }}
            options={[
              { value: 'text', label: 'Text' },
              { value: 'sticky', label: 'Sticky note' },
            ]}
          />
        </Item>
        <Item
          title="Open task links in"
          id="set-links"
          hint="Cmd or Ctrl and a click always opens a new tab."
        >
          <Segmented
            aria-labelledby="set-links"
            value={openIn}
            onValueChange={(next) => {
              setOpenIn(next as OpenIn)
              writeOpenIn(next as OpenIn)
            }}
            options={[
              { value: 'new', label: 'New tab' },
              { value: 'same', label: 'This tab' },
            ]}
          />
        </Item>
        {canPaint() && (
          <Item
            title="Faster drawing"
            htmlFor="set-drawing"
            hint="Smoother on big boards. The page reloads."
          >
            <Switch id="set-drawing" checked={PAINTED} onCheckedChange={writePainted} />
          </Item>
        )}
        <Item title="Focus timer" htmlFor="set-focus" hint="A pomodoro with music at the top.">
          <Switch id="set-focus" checked={focus} onCheckedChange={setFocusVisible} />
        </Item>
      </Group>
    </div>
  )
}
