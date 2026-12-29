import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { getSettings, saveSettings, type SettingsChange } from '@/api/settings'
import { Switch } from '@/components/ui/switch'
import { toastError } from '@/lib/toast'
import { Group, Item } from '@/settings/sections/Section'

/** What people of the workspace may do beyond their boards, a part of People and access. */
export function Permissions() {
  const queryClient = useQueryClient()
  const settings = useQuery({ queryKey: ['settings'], queryFn: getSettings })
  const save = useMutation({
    mutationFn: (change: SettingsChange) => saveSettings(change),
    onSuccess: (saved) => queryClient.setQueryData(['settings'], saved),
    onError: toastError,
  })
  const live = settings.data?.api_keys_live
  const waiting = !settings.data || save.isPending
  return (
    <Group title="What people may do" hint="Switching one off stops it at once for everyone.">
      <Item
        title="Make public links to their boards"
        htmlFor="public-links"
        hint="Anyone with a link views the board without signing in. Tracker tasks show only their key."
      >
        <Switch
          id="public-links"
          checked={settings.data?.public_links ?? false}
          disabled={waiting}
          onCheckedChange={(allowed) => save.mutate({ public_links: allowed })}
        />
      </Item>
      <Item
        title="Make API keys"
        htmlFor="api-keys"
        hint={`For scripts and AI agents. A key reads what its owner sees.${
          live != null ? ` ${live} ${live === 1 ? 'key' : 'keys'} in use.` : ''
        }`}
      >
        <Switch
          id="api-keys"
          checked={settings.data?.api_keys ?? false}
          disabled={waiting}
          onCheckedChange={(allowed) => save.mutate({ api_keys: allowed })}
        />
      </Item>
      <Item
        title="Give a key full access"
        htmlFor="full-keys"
        hint="It may change and remove everyone's work on its owner's boards. tiko saves a copy of a board first."
      >
        <Switch
          id="full-keys"
          checked={settings.data?.full_keys ?? false}
          disabled={waiting || !settings.data?.api_keys}
          onCheckedChange={(allowed) => save.mutate({ full_keys: allowed })}
        />
      </Item>
    </Group>
  )
}
