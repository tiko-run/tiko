import appleDark from '@/auth/marks/apple-dark.svg'
import apple from '@/auth/marks/apple.svg'
import google from '@/auth/marks/google.png'
import githubDark from '@/sources/marks/github-dark.svg'
import github from '@/sources/marks/github.svg'

type Known = { title: string; mark: string; markDark?: string }
const SERVICES: Record<string, Known> = {
  // In its own colors and on white, as Google asks.
  google: { title: 'Google', mark: google },
  apple: { title: 'Apple', mark: apple, markDark: appleDark },
  github: { title: 'GitHub', mark: github, markDark: githubDark },
}

export const isService = (name: string) => name in SERVICES
export const serviceTitle = (name: string | null) => SERVICES[name ?? '']?.title ?? 'The service'

export function ServiceMark({ name }: { name: string }) {
  const { mark, markDark } = SERVICES[name]
  if (!markDark)
    return <img src={mark} alt="" className="size-4 rounded-full dark:bg-white dark:p-px" />
  return (
    <>
      <img src={mark} alt="" className="size-4 dark:hidden" />
      <img src={markDark} alt="" className="hidden size-4 dark:block" />
    </>
  )
}

/** Why a service did not let the person in, by the code in the address. */
export function serviceRefusal(why: string, name: string | null) {
  const title = serviceTitle(name)
  const said: Record<string, string> = {
    cancelled: `${title} was cancelled. Try again or pick another way.`,
    expired: 'This sign-in took too long or was started in another browser. Try again.',
    no_account: `There is no account here with the e-mail of this ${title} account. Ask your admin for an invite, or add ${title} in Settings → Profile once you are in.`,
    no_email: `${title} did not give an e-mail address it has checked. Pick another way.`,
    taken: `This ${title} account is already used here, or you have another one added.`,
    disabled: 'This account is disabled. Ask your admin.',
    too_many: 'Too many codes were asked for. Try again later.',
  }
  // `why` is from the address, so it may be any word.
  if (Object.hasOwn(said, why)) return said[why]
  return `${title} did not answer as it should. Try again in a minute.`
}
