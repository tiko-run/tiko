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
import { parsePeople } from '@/lib/peopleTable'
import { toastError } from '@/lib/toast'

const SHOWN = 8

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

/** Import… for an admin: a CSV file or a pasted table, a preview, then the same change. */
export function ImportPeople() {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [archive, setArchive] = useState(false)
  const [preview, setPreview] = useState<Imported | null>(null)
  const table = text.trim() ? parsePeople(text) : null
  const input = (dry_run: boolean) => ({
    people: table?.rows ?? [],
    archive_missing: archive,
    dry_run,
  })
  const check = useMutation({
    mutationFn: () => importPeople(input(true)),
    onSuccess: setPreview,
    onError: toastError,
  })
  const apply = useMutation({
    mutationFn: () => importPeople(input(false)),
    onSuccess: (done) => {
      void queryClient.invalidateQueries({ queryKey: ['planning'] })
      const { added, changed, archived } = done.counts
      toast(`Imported: ${added} added, ${changed} changed, ${archived} archived`)
      setOpen(false)
      setText('')
      setPreview(null)
    },
    onError: toastError,
  })
  const edit = (next: string) => {
    setText(next)
    setPreview(null)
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
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Import people</DialogTitle>
            <DialogDescription>
              A table with the columns name and teams, teams separated by ";". People with the same
              name get the table's teams; new names are added.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            aria-label="People table"
            placeholder={'name,teams\nAnn Lee,Payments;Core'}
            value={text}
            onChange={(event) => edit(event.target.value)}
            rows={7}
            className="font-mono text-[12px]"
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
          <div className="flex items-center gap-2">
            <Checkbox
              id="import-archive"
              checked={archive}
              onCheckedChange={(on) => {
                setArchive(on === true)
                setPreview(null)
              }}
            />
            <Label htmlFor="import-archive" className="font-normal">
              Archive people added by hand who are not in the table
            </Label>
          </div>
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
                onClick={() => apply.mutate()}
              >
                Import
              </Button>
            ) : (
              <Button
                type="button"
                disabled={!table?.rows.length || check.isPending}
                onClick={() => check.mutate()}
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
