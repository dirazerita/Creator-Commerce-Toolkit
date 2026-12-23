import { CheckCircle2, Clapperboard, FolderOpen, Scissors, Store, Video, XCircle, AlertTriangle, ShoppingBag } from 'lucide-react'
import type { ReactNode } from 'react'
import { FREE_LIMITS, PLAN_LABEL } from '@shared/constants'
import type { ModuleId } from '@shared/types'
import { call, formatDateTime, useAppStatus } from '@/lib/api'
import { useNav, type PageId } from '@/lib/nav'
import { Alert, Badge, Button, Card, Spinner, Stat, useAction } from '@/components/ui'

const MODULE_LABEL: Record<ModuleId, string> = { video: 'Batch Video', clipper: 'AI Clipper', seller: 'Seller Listing' }

function greeting(): string {
  const h = new Date().getHours()
  if (h < 11) return 'Selamat pagi'
  if (h < 15) return 'Selamat siang'
  if (h < 18) return 'Selamat sore'
  return 'Selamat malam'
}

function ModuleCard({ id, icon, title, desc, points }: { id: PageId; icon: ReactNode; title: string; desc: string; points: string[] }) {
  const nav = useNav()
  return (
    <button type="button" onClick={() => nav(id)} className="group flex flex-col rounded-xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-md">
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-600 group-hover:bg-brand-100">{icon}</div>
      <h3 className="text-base font-bold text-slate-900">{title}</h3>
      <p className="mt-1 text-sm text-slate-500">{desc}</p>
      <ul className="mt-3 space-y-1 text-xs text-slate-600">
        {points.map((p) => (
          <li key={p} className="flex gap-1.5">
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
            {p}
          </li>
        ))}
      </ul>
      <span className="mt-4 text-sm font-semibold text-brand-700">Buka modul →</span>
    </button>
  )
}

function Ready({ ok, label, detail, warn }: { ok: boolean; label: string; detail?: string; warn?: boolean }) {
  return (
    <div className="flex items-start gap-2.5">
      {ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 text-emerald-500" /> : warn ? <AlertTriangle className="mt-0.5 h-4 w-4 text-amber-500" /> : <XCircle className="mt-0.5 h-4 w-4 text-rose-500" />}
      <div>
        <div className="text-sm font-semibold text-slate-800">{label}</div>
        {detail && <div className="text-xs text-slate-500">{detail}</div>}
      </div>
    </div>
  )
}

export default function Home() {
  const { status } = useAppStatus()
  const nav = useNav()
  const act = useAction()
  if (!status) return <Spinner className="m-10 h-6 w-6" />
  const lic = status.license
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">{greeting()}{lic.name ? `, ${lic.name}` : ''} 👋</h1>
          <p className="mt-1 text-sm text-slate-500">Olah video dan katalog Anda sendiri di komputer ini. Tanpa login akun platform, tanpa bot, file tidak diunggah ke server.</p>
        </div>
        <Badge tone={lic.plan === 'gratis' ? 'slate' : 'brand'}>Paket {PLAN_LABEL[lic.plan]}</Badge>
      </div>

      {lic.message && <Alert tone={lic.updatesExpired ? 'warning' : 'info'}>{lic.message}</Alert>}

      <div className="grid gap-4 md:grid-cols-3">
        <ModuleCard id="video" icon={<Video className="h-5 w-5" />} title="Batch Video Affiliate Studio" desc="Satu folder video affiliate jadi konten siap posting untuk banyak platform." points={['Preset TikTok, Shopee, Reels, Shorts', 'Hook, logo, subtitle, kompres', 'Caption & checklist posting']} />
        <ModuleCard id="clipper" icon={<Clapperboard className="h-5 w-5" />} title="AI Clipper & Subtitle Studio" desc="Video panjang jadi klip pendek bersubtitle, transkripsi lokal." points={['Transkripsi Bahasa Indonesia (whisper.cpp)', 'Editor transkrip & saran potong', 'Subtitle kata-per-kata 9:16']} />
        <ModuleCard id="seller" icon={<Store className="h-5 w-5" />} title="Seller Listing & Promo Studio" desc="Katalog rapi, foto seragam, harga campaign aman dari rugi." points={['Batch foto 1:1, badge diskon, watermark', 'Generator judul & deskripsi', 'Kalkulator margin & harga minimum']} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="grid grid-cols-3 gap-4 lg:col-span-2">
          <Stat label="Video diproses" value={status.stats.videos.toLocaleString('id-ID')} icon={<Video className="h-4 w-4" />} />
          <Stat label="Klip dibuat" value={status.stats.clips.toLocaleString('id-ID')} icon={<Scissors className="h-4 w-4" />} />
          <Stat label="SKU diolah" value={status.stats.skus.toLocaleString('id-ID')} icon={<ShoppingBag className="h-4 w-4" />} />
          <Card title="Pekerjaan terakhir" className="col-span-3" actions={<Button size="sm" variant="ghost" onClick={() => nav('queue')}>Lihat semua</Button>}>
            {status.recentJobs.length === 0 ? (
              <p className="text-sm text-slate-500">Belum ada pekerjaan. Mulai dari salah satu modul di atas.</p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-slate-500">
                    <th className="pb-2 font-semibold">Nama</th>
                    <th className="pb-2 font-semibold">Modul</th>
                    <th className="pb-2 font-semibold">Jumlah</th>
                    <th className="pb-2 font-semibold">Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {status.recentJobs.map((j) => (
                    <tr key={j.id} className="border-t border-slate-100">
                      <td className="py-2 pr-2">
                        <div className="max-w-xs truncate font-medium text-slate-800">{j.name}</div>
                        <div className="text-xs text-slate-400">{formatDateTime(j.createdAt)}</div>
                      </td>
                      <td className="py-2 text-slate-600">{MODULE_LABEL[j.module]}</td>
                      <td className="py-2 text-slate-600">{j.total}</td>
                      <td className="py-2">
                        {j.status === 'proses' || j.status === 'menunggu' ? <Badge tone="brand">Berjalan</Badge> : j.failed > 0 ? <Badge tone="amber">{j.ok} berhasil, {j.failed} gagal</Badge> : j.status === 'dibatalkan' ? <Badge>Dibatalkan</Badge> : <Badge tone="green">{j.ok} berhasil</Badge>}
                      </td>
                      <td className="py-2 text-right">
                        <Button size="sm" variant="ghost" icon={<FolderOpen className="h-3.5 w-3.5" />} onClick={() => act(() => call('app:openPath', j.outputDir))}>
                          Folder hasil
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </div>
        <div className="space-y-4">
          <Card title="Kesiapan">
            <div className="space-y-3">
              <Ready ok={status.ffmpeg.ok} label="FFmpeg (video)" detail={status.ffmpeg.ok ? 'Siap' : 'Tidak ditemukan. Instal ulang aplikasi.'} />
              <Ready ok={status.whisper.ok} label="whisper.cpp (transkripsi)" detail={status.whisper.ok ? 'Siap' : 'Belum ada. Atur di Pengaturan.'} warn />
              <Ready ok={status.whisperModel.ok} warn label={`Model subtitle (${status.whisperModel.size})`} detail={status.whisperModel.ok ? `${status.whisperModel.sizeMb} MB terpasang` : 'Diunduh otomatis saat pertama transkripsi.'} />
            </div>
          </Card>
          <Card title={`Paket ${PLAN_LABEL[lic.plan]}`} actions={<Button size="sm" variant={lic.plan === 'gratis' ? 'primary' : 'secondary'} onClick={() => nav('license')}>{lic.plan === 'gratis' ? 'Aktifkan Pro' : 'Kelola'}</Button>}>
            {lic.plan === 'gratis' ? (
              <ul className="space-y-1.5 text-sm text-slate-600">
                <li>Batch Video: maks. <b>{FREE_LIMITS.videoPerBatch} video</b> per batch</li>
                <li>AI Clipper: maks. <b>{FREE_LIMITS.clipsPerVideo} klip</b> per video</li>
                <li>Seller Listing: maks. <b>{FREE_LIMITS.skuPerProject} SKU</b> per proyek</li>
              </ul>
            ) : (
              <div className="space-y-1 text-sm text-slate-600">
                <p>Tanpa batas wajar di semua modul.</p>
                {lic.updatesUntil && <p>Update sampai {new Date(lic.updatesUntil).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}</p>}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  )
}
