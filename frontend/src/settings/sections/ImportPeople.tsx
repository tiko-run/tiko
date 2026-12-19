import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Upload } from 'lucide-react'
import { useState, type ChangeEvent } from 'react'
import { toast } from 'sonner'
import { importPeople, type Imported } from '@/api/planning'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { parsePeople, type TableRow } from '@/lib/peopleTable'
import { toastError } from '@/lib/toast'

const SHOWN = 8

type Draft = { people: TableRow[]; archive_missing: boolean }

function Names({ title, names }: { title: string; names: string[] }) {
  if (!names.length) return null
  const more = names.length - SHOWN
  return (
    <p className="text-[13px]">
      <span className="font-medium">
        {title} {names.length}:
      </span>{' '}
      {names.slice(0, SHOWN).join(', ')}
      {more > 0 ? ` and ${more} more` : ''}
    </p>
  )
}

/** Import…: a CSV file or a pasted table, a preview, then the same change. Archiving people who
 * are not in the table is an admin's: the list is the whole workspace's. */
export function ImportPeople({ admin }: { admin: boolean }) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [archive, setArchive] = useState(false)
  // A preview stays bound to the table and the option it was checked with.
  const [checked, setChecked] = useState<{ sent: Draft; result: Imported } | null>(null)
  const table = text.trim() ? parsePeople(text) : null
  const draft: Draft = { people: table?.rows ?? [], archive_missing: archive }
  const preview =
    checked && JSON.stringify(checked.sent) === JSON.stringify(draft) ? checked.result : null
  const check = useMutation({
    mutationFn: (sent: Draft) => importPeople({ ...sent, dry_run: true }),
    onSuccess: (result, sent) => setChecked({ sent, result }),
  })
  const apply = useMutation({
    mutationFn: (sent: Draft) => importPeople({ ...sent, dry_run: false }),
    onSuccess: (done) => {
      void queryClient.invalidateQueries({ queryKey: ['planning'] })
      const { added, changed, archived } = done.counts
      toast(`Imported: ${added} added, ${changed} changed, ${archived} archived`)
      setOpen(false)
      setText('')
      setChecked(null)
    },
    onError: toastError,
  })
  const edit = (next: string) => {
    setText(next)
    check.reset()
  }
  const file = async (event: ChangeEvent<HTMLInputElement>) => {
    const picked = event.target.files?.[0]
    if (picked) edit(await picked.text())
    event.target.value = ''
  }
  const nothing =
    preview && !preview.added.length && !preview.changed.length && !preview.archived.length
  return (
    <>
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>
        <Upload className="size-4" />
        Import…
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Import people</DialogTitle>
            <DialogDescription>
              One row per person: the name, then teams separated by ";". A first row with the
              headings name and teams is optional. People with the same name get the table's teams;
              new names are added.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            aria-label="People table"
            placeholder={'Ann Lee,Payments\nBob Kim,Core;Web'}
            value={text}
            onChange={(event) => edit(event.target.value)}
            rows={7}
            className="max-h-48 font-mono text-[12px]"
          />
          <div className="flex items-center justify-between gap-2">
            <label className="text-[13px] underline-offset-2 hover:underline">
              <input
                type="file"
                accept=".csv,.tsv,.txt,text/csv"
                className="sr-only"
                aria-label="CSV file"
                onChange={(event) => void file(event)}
              />
              Choose a CSV file
            </label>
            <span className="text-muted-foreground text-[13px]">
              {table?.error ?? (table ? `${table.rows.length} people` : '')}
            </span>
          </div>
          {admin && (
            <div className="flex items-center gap-2">
              <Checkbox
                id="import-archive"
                checked={archive}
                onCheckedChange={(on) => {
                  setArchive(on === true)
                  check.reset()
                }}
              />
              <Label htmlFor="import-archive" className="font-normal">
                Archive people added by hand who are not in the table
              </Label>
            </div>
          )}
          {check.isError && <p className="text-destructive text-[13px]">{check.error.message}</p>}
          {preview && (
            <div className="bg-accent/60 flex flex-col gap-1 rounded-md border p-3">
              {nothing && <p className="text-[13px]">Nothing would change.</p>}
              <Names title="Added" names={preview.added} />
              <Names title="Changed" names={preview.changed} />
              <Names title="Archived" names={preview.archived} />
              {preview.counts.owned_elsewhere > 0 && (
                <p className="text-muted-foreground text-[13px]">
                  {preview.counts.owned_elsewhere} come from a webhook and stay as they are.
                </p>
              )}
            </div>
          )}
          <DialogFooter>
            {preview ? (
              <Button
                type="button"
                disabled={apply.isPending || Boolean(nothing)}
                onClick={() => apply.mutate(checked!.sent)}
              >
                Import
              </Button>
            ) : (
              <Button
                type="button"
                disabled={!table?.rows.length || check.isPending}
                onClick={() => check.mutate(draft)}
              >
                Check
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
