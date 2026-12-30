import { ChevronDown } from 'lucide-react'
import { useId, type ComponentProps, type ReactNode } from 'react'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'

/** The section's name on the window's top row; an action there makes something new, and stands
 * beside the close button. */
export function SectionHeader({
  title,
  description,
  action,
}: {
  title: string
  description?: string
  action?: ReactNode
}) {
  return (
    <header className="flex flex-col gap-2">
      <div className="flex h-8 items-center justify-between gap-4 pr-10 max-[719px]:pr-0">
        <h2 className="text-heading font-semibold tracking-[-0.01em]">{title}</h2>
        {action}
      </div>
      {description && <p className="text-muted-foreground max-w-[62ch] text-ui">{description}</p>}
    </header>
  )
}

const PANEL =
  'bg-tray/60 flex flex-col rounded-surface [&>*]:mx-4 [&>*]:py-3 [&>*+*]:border-t dark:bg-foreground/4'

/** Rows on one surface, with hairlines between them that stop short of its edges. */
export function Panel({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn(PANEL, className)} {...props} />
}

export function PanelList({ className, ...props }: ComponentProps<'ul'>) {
  return <ul className={cn(PANEL, className)} {...props} />
}

/** A titled panel of rows; the hint says what is not plain from them. */
export function Group({
  title,
  hint,
  action,
  children,
}: {
  title: string
  hint?: ReactNode
  action?: ReactNode
  children: ReactNode
}) {
  const id = useId()
  return (
    <section role="group" aria-labelledby={id} className="flex flex-col gap-2">
      <div className="flex min-h-7 items-center justify-between gap-4">
        <h3 id={id} className="text-ui font-semibold">
          {title}
        </h3>
        {action}
      </div>
      <Panel>{children}</Panel>
      {hint && <p className="text-muted-foreground text-caption">{hint}</p>}
    </section>
  )
}

function Mark({ alone, children }: { alone?: boolean; children: ReactNode }) {
  return (
    <span
      className={cn(
        'flex size-8 shrink-0 items-center justify-center rounded-lg [&_svg]:size-4',
        !alone && 'bg-card border-(--edge) border',
      )}
    >
      {children}
    </span>
  )
}

/** One setting: what it is at the left, its control at the right. */
export function Item({
  mark,
  title,
  hint,
  htmlFor,
  id,
  children,
}: {
  mark?: ReactNode
  title: ReactNode
  hint?: ReactNode
  /** The control this names; without it `id` names one by `aria-labelledby`. */
  htmlFor?: string
  id?: string
  children?: ReactNode
}) {
  return (
    <div className="flex min-h-14 items-center gap-4 max-[719px]:flex-wrap">
      {mark && <Mark>{mark}</Mark>}
      <div className="flex min-w-40 flex-1 flex-col">
        {htmlFor ? (
          <Label htmlFor={htmlFor} className="text-ui leading-5 font-medium">
            {title}
          </Label>
        ) : (
          <span id={id} className="text-ui leading-5 font-medium">
            {title}
          </span>
        )}
        {hint && <span className="text-muted-foreground text-caption">{hint}</span>}
      </div>
      {children}
    </div>
  )
}

/** A row that opens for its details and closes again; the details are drawn only while open. */
export function Fold({
  mark,
  markAlone,
  title,
  hint,
  status,
  open,
  onOpen,
  label,
  children,
}: {
  mark?: ReactNode
  /** The mark stands without a frame, as its owner asks. */
  markAlone?: boolean
  title: string
  hint?: ReactNode
  /** Said with a green dot when there is something connected. */
  status?: string
  open: boolean
  onOpen: (open: boolean) => void
  label: string
  children: ReactNode
}) {
  return (
    <div className="flex flex-col">
      <button
        type="button"
        aria-expanded={open}
        aria-label={`${label} ${title}`}
        onClick={() => onOpen(!open)}
        className="group -mx-2 -my-1 flex min-h-12 items-center gap-3 rounded-lg px-2 text-left outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        {mark && <Mark alone={markAlone}>{mark}</Mark>}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-ui leading-5 font-medium">{title}</span>
          {hint && <span className="text-muted-foreground truncate text-caption">{hint}</span>}
        </span>
        {status && (
          <span className="flex items-center gap-1.5 text-caption font-medium">
            <span aria-hidden className="bg-status-done-dot size-2 rounded-full" />
            {status}
          </span>
        )}
        <span className="text-muted-foreground group-hover:text-foreground flex items-center gap-1 text-ui font-medium">
          {label}
          <ChevronDown
            strokeWidth={1.75}
            className={cn('size-4 transition-transform', open && 'rotate-180')}
          />
        </span>
      </button>
      {open && <div className={cn('pt-3 pb-1', mark && 'sm:pl-11')}>{children}</div>}
    </div>
  )
}
