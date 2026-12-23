import { useState } from 'react'
import { ClipboardCopy, KeyRound, RefreshCw, ShieldCheck } from 'lucide-react'
import type { LicenseState, UpdateInfo } from '@shared/types'
import { FREE_LIMITS, PLAN_LABEL } from '@shared/constants'
import { call, useAsync } from '@/lib/api'
import { Alert, Badge, Button, Card, Checkbox, Field, Input, PageHeader, Spinner, Textarea, useAction, useToast } from '@/components/ui'

export default function License() {
  const state = useAsync(() => call<LicenseState>('license:state'), [])
  const [code, setCode] = useState('')
  const [transfer, setTransfer] = useState(false)
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [update, setUpdate] = useState<UpdateInfo | null>(null)
  const act = useAction()
  const toast = useToast()
  const lic = state.data

  if (!lic) return <Spinner className="m-10 h-6 w-6" />

  return (
    <div>
      <PageHeader title="Lisensi & Update" description="Aktivasi sekali secara online, setelah itu aplikasi tetap berjalan offline. Masa update habis tidak mengunci aplikasi." icon={<KeyRound className="h-5 w-5" />} />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title="Status lisensi">
            <div className="flex flex-wrap items-center gap-3">
              <Badge tone={lic.plan === 'gratis' ? 'slate' : 'brand'} className="px-3 py-1 text-sm">
                Paket {PLAN_LABEL[lic.plan]}
              </Badge>
              {lic.active && lic.code && <span className="font-mono text-sm text-slate-600">{lic.code}</span>}
              {lic.active && <span className="text-sm text-slate-500">· maks. {lic.maxDevices} PC</span>}
            </div>
            {lic.active && lic.updatesUntil && (
              <p className="mt-2 text-sm text-slate-600">
                Update & support sampai <b>{new Date(lic.updatesUntil).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}</b>
                {lic.updatesDaysLeft !== undefined && lic.updatesDaysLeft >= 0 && ` (${lic.updatesDaysLeft} hari lagi)`}
              </p>
            )}
            {lic.message && (
              <Alert tone={lic.updatesExpired ? 'warning' : 'info'} className="mt-3">
                {lic.message}
              </Alert>
            )}
            {!lic.active && (
              <p className="mt-3 text-sm text-slate-600">
                Mode gratis: {FREE_LIMITS.videoPerBatch} video/batch, {FREE_LIMITS.clipsPerVideo} klip/video, {FREE_LIMITS.skuPerProject} SKU/proyek, template dasar. Batas ditampilkan sebelum proses.
              </p>
            )}
            {lic.active && (
              <div className="mt-4 flex flex-wrap gap-2">
                <Button
                  onClick={() => {
                    if (!confirm('Lepaskan lisensi dari PC ini? Setelah itu kode bisa diaktifkan di PC lain.')) return
                    void act(async () => state.setData(await call<LicenseState>('license:deactivate')), 'Lisensi dilepas dari PC ini.')
                  }}
                >
                  Pindah PC (lepas dari PC ini)
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    if (!confirm('Hapus lisensi dari PC ini tanpa menghubungi server? Gunakan hanya jika server tidak bisa dihubungi.')) return
                    void act(async () => state.setData(await call<LicenseState>('license:removeLocal')), 'Lisensi lokal dihapus.')
                  }}
                >
                  Hapus lisensi lokal
                </Button>
              </div>
            )}
          </Card>

          {!lic.active && (
            <Card title="Aktivasi online" subtitle="Hanya kode lisensi, ID perangkat, nama komputer, dan versi aplikasi yang dikirim ke server.">
              <div className="flex flex-wrap items-end gap-3">
                <Field label="Kode lisensi" className="min-w-72 flex-1">
                  <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="CCTP-XXXX-XXXX-XXXX-XXXX" className="font-mono" />
                </Field>
                <Button
                  variant="primary"
                  loading={busy}
                  disabled={!code.trim()}
                  onClick={async () => {
                    setBusy(true)
                    await act(async () => state.setData(await call<LicenseState>('license:activate', code, transfer)), 'Lisensi aktif. Terima kasih!')
                    setBusy(false)
                  }}
                >
                  Aktifkan
                </Button>
              </div>
              <Checkbox className="mt-3" checked={transfer} onChange={setTransfer} label="Saya pindah dari PC lama yang sudah tidak dipakai (lepaskan perangkat terlama otomatis)" />
            </Card>
          )}

          {!lic.active && (
            <Card title="Aktivasi manual (tanpa internet)" subtitle="Kirim ID perangkat ke admin, lalu tempel token yang Anda terima.">
              <Textarea rows={3} value={token} onChange={(e) => setToken(e.target.value)} placeholder="Tempel token lisensi di sini" className="font-mono text-xs" />
              <div className="mt-3">
                <Button disabled={!token.trim()} onClick={() => act(async () => state.setData(await call<LicenseState>('license:installToken', token)), 'Lisensi aktif.')}>
                  Pasang token
                </Button>
              </div>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          <Card title="ID perangkat ini">
            <div className="flex items-center gap-2">
              <code className="selectable flex-1 rounded-lg bg-slate-100 px-3 py-2 font-mono text-sm text-slate-800">{lic.deviceId}</code>
              <Button size="sm" icon={<ClipboardCopy className="h-3.5 w-3.5" />} onClick={async () => { await call('app:copyText', lic.deviceId); toast.success('ID perangkat disalin.') }}>
                Salin
              </Button>
            </div>
            <p className="mt-2 text-xs text-slate-500">ID ini berupa sandi acak dari identitas mesin, tidak berisi data pribadi.</p>
          </Card>
          <Card title="Cek update">
            <Button
              icon={<RefreshCw className="h-4 w-4" />}
              onClick={() => act(async () => setUpdate(await call<UpdateInfo>('app:checkUpdate')))}
            >
              Periksa sekarang
            </Button>
            {update && (
              <div className="mt-3 space-y-2 text-sm">
                <p className={update.hasUpdate ? 'font-semibold text-brand-700' : 'text-slate-600'}>{update.message}</p>
                <p className="text-xs text-slate-500">Versi terpasang: {update.current}</p>
                {update.notes && <pre className="selectable max-h-48 overflow-y-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-2 text-xs text-slate-600">{update.notes}</pre>}
                {update.hasUpdate && update.url && (
                  <Button size="sm" variant="primary" onClick={() => act(() => call('app:openExternal', update.url))}>
                    Buka halaman unduhan
                  </Button>
                )}
              </div>
            )}
          </Card>
          <Card>
            <div className="flex gap-2.5 text-xs text-slate-600">
              <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
              <p>Token lisensi disimpan lokal dan diverifikasi offline. Aplikasi tidak menyimpan password akun platform apa pun.</p>
            </div>
          </Card>
        </div>
      </div>
    </div>
  )
}
