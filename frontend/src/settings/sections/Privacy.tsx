import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { getPrivacy, savePrivacy } from '@/api/privacy'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { toastError } from '@/lib/toast'
import { Item, Panel, SectionHeader } from '@/settings/sections/Section'
import { Scroller } from '@/components/Scroller'

const USAGE_STATS_GUIDE = 'https://docs.tiko.run/privacy/'

function ServerNote({ name }: { name: string }) {
  return (
    <>
      Set by the server with <code className="font-mono">{name}</code>.
    </>
  )
}

function GuideLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      className="text-primary underline-offset-2 hover:underline"
      href={href}
      target="_blank"
      rel="noreferrer"
    >
      {children}
    </a>
  )
}

export function Privacy() {
  const queryClient = useQueryClient()
  const privacy = useQuery({ queryKey: ['privacy'], queryFn: getPrivacy })
  const [shown, setShown] = useState(false)
  const save = useMutation({
    mutationFn: savePrivacy,
    onSuccess: (saved) => queryClient.setQueryData(['privacy'], saved),
    onError: toastError,
  })
  const locked = privacy.data?.locked.includes('usage_stats') ?? false
  const errorsLocked = privacy.data?.locked.includes('error_reports') ?? false
  return (
    <div className="flex flex-col gap-6">
      <SectionHeader
        title="Privacy"
        description="What this server sends about itself. Never names, board contents, tasks or addresses."
      />
      <Panel>
        <Item
          title="Send daily usage counts"
          htmlFor="usage-stats"
          hint={
            locked ? (
              <ServerNote name="TIKO_USAGE_STATS" />
            ) : (
              <>
                The version, how tiko runs, the kinds of trackers, and people and boards as ranges.{' '}
                <GuideLink href={USAGE_STATS_GUIDE}>Every field</GuideLink>
              </>
            )
          }
        >
          <Button variant="ghost" onClick={() => setShown((open) => !open)}>
            {shown ? 'Hide what is sent' : 'Show what is sent'}
          </Button>
          <Switch
            id="usage-stats"
            checked={privacy.data?.usage_stats ?? false}
            disabled={!privacy.data || locked || save.isPending}
            onCheckedChange={(on) => save.mutate({ usage_stats: on })}
          />
        </Item>
        {shown && privacy.data && (
          <Scroller>
            <pre aria-label="Next ping" className="font-mono text-caption">
              {JSON.stringify(privacy.data.next_ping, null, 2)}
            </pre>
          </Scroller>
        )}
        {privacy.data?.error_reports_available && (
          <Item
            title="Send error reports"
            htmlFor="error-reports"
            hint={
              errorsLocked ? (
                <ServerNote name="TIKO_ERROR_REPORTS" />
              ) : (
                <>
                  When something breaks: the error type, the lines of tiko's code and the version.
                  Open pages follow after a reload.{' '}
                  <GuideLink href={USAGE_STATS_GUIDE + '#error-reports'}>What is sent</GuideLink>
                </>
              )
            }
          >
            <Switch
              id="error-reports"
              checked={privacy.data.error_reports}
              disabled={errorsLocked || save.isPending}
              onCheckedChange={(on) => save.mutate({ error_reports: on })}
            />
          </Item>
        )}
      </Panel>
    </div>
  )
}
