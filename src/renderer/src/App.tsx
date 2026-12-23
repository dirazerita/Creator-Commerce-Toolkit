import { useEffect, useState, type ReactNode } from 'react'
import { Clapperboard, FileText, Home as HomeIcon, KeyRound, ListChecks, Settings as SettingsIcon, Store, Video } from 'lucide-react'
import { PLAN_LABEL } from '@shared/constants'
import { NavContext, type PageId } from './lib/nav'
import { useActiveJobs, useAppStatus } from './lib/api'
import { ToastProvider, cx, useToast } from './components/ui'
import { ErrorBoundary } from './components/ErrorBoundary'
import { BrandLine } from './components/BrandLine'
import Home from './pages/Home'
import Queue from './pages/Queue'
import Templates from './pages/Templates'
import License from './pages/License'
import SettingsPage from './pages/Settings'
import VideoStudio from './modules/video/VideoStudio'
import ClipperStudio from './modules/clipper/ClipperStudio'
import SellerStudio from './modules/seller/SellerStudio'

const NAV: { id: PageId; label: string; icon: ReactNode; group?: string }[] = [
  { id: 'home', label: 'Beranda', icon: <HomeIcon className="h-4 w-4" /> },
  { id: 'video', label: 'Batch Video Affiliate', icon: <Video className="h-4 w-4" />, group: 'Modul' },
  { id: 'clipper', label: 'AI Clipper & Subtitle', icon: <Clapperboard className="h-4 w-4" />, group: 'Modul' },
  { id: 'seller', label: 'Seller Listing & Promo', icon: <Store className="h-4 w-4" />, group: 'Modul' },
  { id: 'queue', label: 'Antrean & Riwayat', icon: <ListChecks className="h-4 w-4" />, group: 'Alat' },
  { id: 'templates', label: 'Template', icon: <FileText className="h-4 w-4" />, group: 'Alat' },
  { id: 'license', label: 'Lisensi', icon: <KeyRound className="h-4 w-4" />, group: 'Akun' },
  { id: 'settings', label: 'Pengaturan', icon: <SettingsIcon className="h-4 w-4" />, group: 'Akun' }
]

function UpdateNotifier() {
  const toast = useToast()
  useEffect(
    () =>
      window.cct.on('app:event', (p) => {
        const e = p as { type?: string; info?: { latest?: string } }
        if (e.type === 'update') toast.info(`Versi ${e.info?.latest ?? 'baru'} tersedia. Buka menu Lisensi untuk detail.`)
      }),
    [toast]
  )
  return null
}

export default function App() {
  const [page, setPage] = useState<PageId>('home')
  const [visited, setVisited] = useState<Set<PageId>>(new Set(['home']))
  const activeJobs = useActiveJobs()
  const { status } = useAppStatus()
  const running = activeJobs.filter((j) => j.status === 'proses' || j.status === 'menunggu').length

  const navigate = (p: PageId) => {
    setPage(p)
    setVisited((v) => (v.has(p) ? v : new Set(v).add(p)))
  }

  // Halaman modul tetap dipasang setelah dibuka agar pekerjaan yang sedang diatur tidak hilang saat pindah menu.
  const keepMounted: PageId[] = ['video', 'clipper', 'seller']
  const render = (id: PageId): ReactNode => {
    switch (id) {
      case 'home':
        return <Home />
      case 'video':
        return <VideoStudio />
      case 'clipper':
        return <ClipperStudio />
      case 'seller':
        return <SellerStudio />
      case 'queue':
        return <Queue />
      case 'templates':
        return <Templates />
      case 'license':
        return <License />
      case 'settings':
        return <SettingsPage />
    }
  }

  let lastGroup: string | undefined
  return (
    <ToastProvider>
      <NavContext.Provider value={navigate}>
        <UpdateNotifier />
        <div className="flex h-full">
          <aside className="flex w-60 shrink-0 flex-col bg-slate-900 text-slate-300">
            <div className="flex items-center gap-2.5 px-5 pb-4 pt-5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-rose-500 text-sm font-black text-white shadow-lg">CC</div>
              <div className="leading-tight">
                <div className="text-sm font-bold text-white">Creator Commerce</div>
                <div className="text-[11px] text-slate-400">Toolkit</div>
              </div>
            </div>
            <nav className="flex-1 space-y-0.5 overflow-y-auto px-3">
              {NAV.map((n) => {
                const header = n.group && n.group !== lastGroup ? n.group : null
                lastGroup = n.group
                return (
                  <div key={n.id}>
                    {header && <div className="px-2 pb-1 pt-4 text-[10px] font-semibold uppercase tracking-wider text-slate-500">{header}</div>}
                    <button
                      type="button"
                      onClick={() => navigate(n.id)}
                      className={cx('flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-medium transition-colors', page === n.id ? 'bg-white/10 text-white' : 'hover:bg-white/5 hover:text-white')}
                    >
                      <span className={page === n.id ? 'text-brand-400' : ''}>{n.icon}</span>
                      <span className="flex-1">{n.label}</span>
                      {n.id === 'queue' && running > 0 && <span className="rounded-full bg-brand-500 px-1.5 text-[10px] font-bold text-white">{running}</span>}
                    </button>
                  </div>
                )
              })}
            </nav>
            <div className="m-3 rounded-xl bg-white/5 p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Paket</span>
                <span className={cx('rounded-full px-2 py-0.5 text-[11px] font-bold', status?.license.plan === 'gratis' ? 'bg-slate-700 text-slate-200' : 'bg-brand-500 text-white')}>{status ? PLAN_LABEL[status.license.plan] : '…'}</span>
              </div>
              <div className="mt-1 text-[11px] text-slate-500">Versi {status?.version ?? '-'} · diproses lokal</div>
            </div>
            <BrandLine dark className="px-5 pb-4" />
          </aside>
          <main className="min-w-0 flex-1 overflow-y-auto">
            {NAV.map((n) => {
              const show = page === n.id
              const mounted = show || (keepMounted.includes(n.id) && visited.has(n.id))
              if (!mounted) return null
              return (
                <div key={n.id} className={cx('mx-auto max-w-[1400px] px-7 py-6', !show && 'hidden')}>
                  <ErrorBoundary>{render(n.id)}</ErrorBoundary>
                </div>
              )
            })}
          </main>
        </div>
      </NavContext.Provider>
    </ToastProvider>
  )
}
