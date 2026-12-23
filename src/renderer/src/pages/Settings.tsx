import { useEffect, useState } from 'react'
import { FolderOpen, Save, Settings as SettingsIcon, Upload, Download } from 'lucide-react'
import type { Settings } from '@shared/types'
import { QUALITY_PRESETS, WHISPER_MODELS } from '@shared/constants'
import { call, useAsync } from '@/lib/api'
import { BrandLine } from '@/components/BrandLine'
import { Alert, Button, Card, Field, Input, NumberInput, PageHeader, Segmented, Select, Spinner, Toggle, useAction } from '@/components/ui'

export default function SettingsPage() {
  const loaded = useAsync(() => call<Settings>('settings:get'), [])
  const [s, setS] = useState<Settings | null>(null)
  const act = useAction()
  useEffect(() => {
    if (loaded.data) setS(loaded.data)
  }, [loaded.data])
  if (!s) return <Spinner className="m-10 h-6 w-6" />
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS({ ...s, [k]: v })
  const dirty = JSON.stringify(s) !== JSON.stringify(loaded.data)

  return (
    <div>
      <PageHeader
        title="Pengaturan"
        icon={<SettingsIcon className="h-5 w-5" />}
        actions={
          <Button variant="primary" disabled={!dirty} icon={<Save className="h-4 w-4" />} onClick={() => act(async () => loaded.setData(await call<Settings>('settings:update', s)), 'Pengaturan disimpan.')}>
            Simpan
          </Button>
        }
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Hasil & kualitas">
          <div className="space-y-4">
            <Field label="Folder hasil bawaan">
              <div className="flex gap-2">
                <Input value={s.outputDir} onChange={(e) => set('outputDir', e.target.value)} />
                <Button
                  icon={<FolderOpen className="h-4 w-4" />}
                  onClick={async () => {
                    const r = await call<string[]>('dialog:openFiles', { directory: true, title: 'Pilih folder hasil', defaultPath: s.outputDir })
                    if (r[0]) set('outputDir', r[0])
                  }}
                >
                  Pilih
                </Button>
              </div>
            </Field>
            <Field label="Kualitas kompres bawaan">
              <Segmented value={s.defaultQuality} onChange={(v) => set('defaultQuality', v)} options={Object.entries(QUALITY_PRESETS).map(([k, v]) => ({ value: k as Settings['defaultQuality'], label: v.label }))} />
            </Field>
            <Field label="Jumlah video diproses bersamaan" hint="1 paling aman. Naikkan ke 2 bila PC kuat (RAM 16 GB+).">
              <NumberInput value={s.videoConcurrency} min={1} max={4} onChange={(v) => set('videoConcurrency', v)} />
            </Field>
            <Field label="Bahasa antarmuka">
              <Select value="id" disabled>
                <option value="id">Bahasa Indonesia</option>
              </Select>
            </Field>
          </div>
        </Card>

        <Card title="Subtitle (whisper.cpp)">
          <div className="space-y-4">
            <Field label="Model subtitle">
              <Select value={s.whisperModel} onChange={(e) => set('whisperModel', e.target.value as Settings['whisperModel'])}>
                {WHISPER_MODELS.map((m) => (
                  <option key={m.size} value={m.size}>
                    {m.label} — ±{m.approxMb} MB. {m.note}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Lokasi whisper-cli.exe (opsional)" hint="Kosongkan untuk memakai binary bawaan aplikasi.">
              <div className="flex gap-2">
                <Input value={s.whisperBinaryPath} onChange={(e) => set('whisperBinaryPath', e.target.value)} placeholder="Bawaan" />
                <Button
                  onClick={async () => {
                    const r = await call<string[]>('dialog:openFiles', { title: 'Pilih whisper-cli', filters: [{ name: 'Program', extensions: ['exe', '*'] }] })
                    if (r[0]) set('whisperBinaryPath', r[0])
                  }}
                >
                  Pilih
                </Button>
              </div>
            </Field>
            <Alert tone="info">Model diunduh saat pertama dipakai (internet dibutuhkan sekali), lalu disimpan di komputer ini.</Alert>
          </div>
        </Card>

        <Card title="Update & server">
          <div className="space-y-4">
            <Toggle checked={s.autoCheckUpdate} onChange={(v) => set('autoCheckUpdate', v)} label="Cek update otomatis" hint="Hanya membaca nomor versi terbaru. Tidak mengunduh apa pun tanpa izin." />
            <Field label="Alamat server lisensi" hint="Contoh: https://domain-anda.com/lisensi (berisi activate.php dan deactivate.php)">
              <Input value={s.licenseServerUrl} onChange={(e) => set('licenseServerUrl', e.target.value)} placeholder="https://" />
            </Field>
            <Field label="Alamat info update (opsional)" hint="Kosongkan untuk memakai rilis GitHub proyek.">
              <Input value={s.updateManifestUrl} onChange={(e) => set('updateManifestUrl', e.target.value)} placeholder="https://" />
            </Field>
          </div>
        </Card>

        <Card title="Privasi & backup">
          <div className="space-y-4">
            <Toggle checked={s.anonymousErrorReport} onChange={(v) => set('anonymousErrorReport', v)} label="Izinkan laporan error anonim" hint="Mati secara bawaan. Laporan hanya dikirim bila Anda mengizinkan dan alamat laporan diisi; tidak berisi file, nama file, atau data akun." />
            {s.anonymousErrorReport && (
              <Field label="Alamat penerima laporan error">
                <Input value={s.errorReportUrl} onChange={(e) => set('errorReportUrl', e.target.value)} placeholder="https://" />
              </Field>
            )}
            <div className="flex flex-wrap gap-2">
              <Button icon={<Download className="h-4 w-4" />} onClick={() => act(() => call('settings:backup'), 'Backup disimpan.')}>
                Backup pengaturan & template
              </Button>
              <Button
                icon={<Upload className="h-4 w-4" />}
                onClick={() =>
                  act(async () => {
                    const r = await call<{ settings: Settings; templatesImported: number } | null>('settings:restore')
                    if (r) {
                      loaded.setData(r.settings)
                      setS(r.settings)
                    }
                    return r
                  }, 'Backup dipulihkan.')
                }
              >
                Pulihkan backup
              </Button>
            </div>
            <p className="text-xs text-slate-500">Video, foto, dan katalog Anda tidak pernah diunggah. Internet hanya dipakai untuk aktivasi lisensi, unduh model subtitle, dan cek update.</p>
          </div>
        </Card>

        <Card title="Tentang aplikasi">
          <div className="space-y-1.5 text-sm text-slate-600">
            <p className="font-semibold text-slate-800">Creator Commerce Toolkit</p>
            <p>Mengolah video dan katalog Anda sendiri secara lokal, tanpa login akun platform dan tanpa bot.</p>
            <BrandLine className="pt-1 text-sm" />
          </div>
        </Card>
      </div>
    </div>
  )
}
