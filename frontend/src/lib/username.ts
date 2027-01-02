/** What to show beside a name. Someone who came by e-mail or a service never chose a username: the
 * server made one up, and it tells nobody anything. */
export function handle(username: string, email?: string | null) {
  return /^u-[0-9a-f]{12}$/.test(username) ? (email ?? '') : username
}
