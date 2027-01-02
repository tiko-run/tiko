import { useQuery } from '@tanstack/react-query'
import { getAuthStatus } from '@/api/auth'

/** How people sign in on this server; undefined until it is known. */
export function useWays() {
  return useQuery({ queryKey: ['auth'], queryFn: getAuthStatus }).data?.ways
}
