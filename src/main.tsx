import { QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { Toaster } from 'sonner'
import { notify } from '@/lib/notify'
import App from './App.tsx'
import './index.css'

const client = new QueryClient({
  queryCache: new QueryCache({
    onError: (err, query) => {
      if (query.meta?.silent) return
      const key = String(query.queryKey[0] ?? '')
      if (key === 'health' || key === 'stats' || key === 'run' || key === 'progress' || key === 'questions') return
      notify.error(err, 'Request failed', `query-${key}`)
    },
  }),
  defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } },
})

const theme = localStorage.getItem('forgeai.theme')
if (theme !== 'light') {
  document.documentElement.classList.add('dark')
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <BrowserRouter>
        <App />
        <Toaster position="top-right" richColors closeButton visibleToasts={1} />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
)
