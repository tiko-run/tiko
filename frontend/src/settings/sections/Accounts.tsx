import { handle } from '@/lib/username'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Ellipsis } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { createResetLink, listAccounts, setDisabled, type Account } from '@/api/accounts'
import type { Me } from '@/api/auth'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { toastError } from '@/lib/toast'
import { useWays } from '@/lib/use-ways'
import { LinkBox, lastSeen, type Link } from '@/settings/sections/People'
import { Confirm } from '@/settings/sections/Confirm'
import { PanelList, SectionHeader } from '@/settings/sections/Section'

const ACCOUNTS = ['accounts']

function AccountRow({
  account,
  me,
  onLink,
}: {
  account: Account
  me: Me
  onLink: (link: Link) => void
}) {
  const queryClient = useQueryClient()
  const [asking, setAsking] = useState(false)
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ACCOUNTS })
    // A reset link shows among the open links of People too.
    void queryClient.invalidateQueries({ queryKey: ['people'] })
  }
  const toggle = useMutation({
    mutationFn: () => setDisabled(account.id, !account.disabled),
    onSuccess: (changed) =>
      toast.success(`${account.name} ${changed.disabled ? 'disabled' : 'enabled'}`),
    onError: toastError,
    onSettled: () => {
      setAsking(false)
      refresh()
    },
  })
  const passesOn = (!account.disabled && account.passes_on) || []
  // The account may own a workspace since the list was read, or another admin be the next.
  const disable = useMutation({
    mutationFn: () =>
      queryClient.fetchQuery({ queryKey: ACCOUNTS, queryFn: listAccounts, staleTime: 0 }),
    onSuccess: ({ accounts }) => {
      if (accounts.find(({ id }) => id === account.id)?.passes_on?.length) setAsking(true)
      else toggle.mutate()
    },
    onError: toastError,
  })
  const reset = useMutation({
    mutationFn: () => createResetLink(account.id),
    onSuccess: (link) => {
      onLink(link)
      refresh()
    },
    onError: toastError,
  })
  const self = account.id === me.id
  const passwords = useWays()?.password !== false
  return (
    <li className="flex items-center gap-3">
      <div className="flex min-w-0 flex-1 flex-col">
        <span className={account.disabled ? 'text-muted-foreground truncate' : 'truncate'}>
          <span className="font-medium">{account.name}</span>
          {self && <span className="text-muted-foreground"> (you)</span>}
        </span>
        <span className="text-muted-foreground truncate text-caption">
          {[handle(account.username, account.email), lastSeen(account)].filter(Boolean).join(' · ')}
        </span>
      </div>
      {!account.in_workspace && <Badge variant="outline">No workspace</Badge>}
      {account.disabled && <Badge variant="outline">Disabled</Badge>}
      {account.server_admin && <Badge variant="secondary">Server admin</Badge>}
      {(passwords || !self) && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              className="-mr-1.5"
              aria-label={`Actions for ${account.name}`}
            >
              <Ellipsis strokeWidth={1.75} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {passwords && (
              <DropdownMenuItem onSelect={() => reset.mutate()}>Reset password</DropdownMenuItem>
            )}
            {/* The server keeps its admin: they cannot disable themselves. */}
            {!self && (
              <>
                {passwords && <DropdownMenuSeparator />}
                <DropdownMenuItem
                  variant={account.disabled ? 'default' : 'destructive'}
                  onSelect={() => (account.disabled ? toggle.mutate() : disable.mutate())}
                >
                  {account.disabled ? 'Enable' : passesOn.length > 0 ? 'Disable…' : 'Disable'}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <Confirm
        open={asking}
        onOpenChange={setAsking}
        title={`Disable ${account.name}?`}
        action="Disable"
        pending={toggle.isPending}
        onConfirm={() => toggle.mutate()}
      >
        {passesOn.map(({ workspace, to }, i) => (
          // Two workspaces may have the same name.
          <span key={i} className="block">
            {to} becomes the owner of {workspace}.
          </span>
        ))}
        Enabling the account again does not give {passesOn.length > 1 ? 'them' : 'it'} back.
      </Confirm>
    </li>
  )
}

export function Accounts({ me }: { me: Me }) {
  const accounts = useQuery({ queryKey: ACCOUNTS, queryFn: listAccounts })
  const [link, setLink] = useState<Link | null>(null)
  return (
    <div className="flex flex-col gap-6">
      <SectionHeader
        title="Accounts"
        description="Everyone who can sign in to this server. A disabled account cannot sign in; a reset link sets a new password."
      />
      {link && <LinkBox link={link} onDone={() => setLink(null)} />}
      {accounts.isPending && <p className="late text-muted-foreground text-ui">Loading…</p>}
      {accounts.isError && (
        <Alert variant="destructive">
          <AlertDescription>{accounts.error.message}</AlertDescription>
        </Alert>
      )}
      {accounts.isSuccess && (
        <PanelList>
          {accounts.data.accounts.map((account) => (
            <AccountRow key={account.id} account={account} me={me} onLink={setLink} />
          ))}
        </PanelList>
      )}
    </div>
  )
}
