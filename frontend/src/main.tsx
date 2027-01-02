import '@/lib/came-back'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import App from './App.tsx'
import { trackInputModality } from '@/lib/input-modality'
import { tellOpener } from '@/lib/service-window'
import { initTheme } from '@/lib/theme'
import { Tooltips } from '@/components/Tooltips'
import { Toaster } from '@/components/ui/sonner'
import './index.css'

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
})

initTheme()
trackInputModality()

const root = document.getElementById('root')!
const app = (
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
      <Toaster />
      <Tooltips />
    </QueryClientProvider>
  </StrictMode>
)

function start() {
  // Production HTML is prerendered (scripts/prerender.js); the dev server serves an empty root.
  if (root.firstElementChild) hydrateRoot(root, app)
  else createRoot(root).render(app)
}
// The small window of a service only tells the page it was opened from, and closes.
tellOpener(start)
