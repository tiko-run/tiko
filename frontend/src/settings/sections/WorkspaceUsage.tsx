import { useQuery } from '@tanstack/react-query'
import { readUsage, type Use } from '@/api/auth'
import { Button } from '@/components/ui/button'
import { shownSize } from '@/lib/sizes'
import { cn } from '@/lib/utils'
import { Group, Item } from '@/settings/sections/Section'

const NEARLY = 0.8
const NAMES: Record<string, string> = { boards: 'Boards', bytes: 'Media' }

/** How full the workspace is; nothing where nothing has a limit. */
export function WorkspaceUsage() {
  const usage = useQuery({ queryKey: ['usage'], queryFn: readUsage, staleTime: 0 })
  if (usage.isError) {
    return (
      <p className="text-muted-foreground text-ui">
        Could not load how full this workspace is. {usage.error.message}
      </p>
    )
  }
  const rows = usage.data?.usage.filter((use) => use.kind in NAMES) ?? []
  if (!rows.length) return null
  const { message, action } = usage.data!
  return (
    <Group title="Room in this workspace" hint={action ? undefined : message}>
      {rows.map((use) => (
        <UseRow key={use.kind} use={use} />
      ))}
      {action && (
        <Item title="Need more room?" hint={message}>
          <Button asChild variant="outline">
            <a href={action.url} target="_blank" rel="noopener noreferrer">
              {action.label}
            </a>
          </Button>
        </Item>
      )}
    </Group>
  )
}

function UseRow({ use: { kind, used, limit } }: { use: Use }) {
  const show = kind === 'bytes' ? shownSize : String
  const share = limit ? used / limit : 1
  const full = share >= 1
  return (
    <Item
      title={NAMES[kind]}
      hint={
        full ? 'Full. What is here keeps working.' : share >= NEARLY ? 'Nearly full.' : undefined
      }
    >
      <span className="text-ui tabular-nums">
        {show(used)} of {show(limit)}
      </span>
      <span
        role="meter"
        aria-label={NAMES[kind]}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={Math.min(used, limit)}
        aria-valuetext={`${show(used)} of ${show(limit)}`}
        className="bg-foreground/10 h-1.5 w-28 overflow-hidden max-[719px]:w-full rounded-full"
      >
        <span
          className={cn(
            'block h-full rounded-full',
            full ? 'bg-destructive' : share >= NEARLY ? 'bg-foreground' : 'bg-primary',
          )}
          style={{ width: `${Math.min(1, share) * 100}%` }}
        />
      </span>
    </Item>
  )
}
