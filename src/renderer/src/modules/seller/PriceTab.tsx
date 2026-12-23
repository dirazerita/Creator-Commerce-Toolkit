// Tab Harga & Margin: biaya global, override per SKU, tabel margin berwarna, rumus, terapkan campaign, riwayat harga.
import { memo, useMemo, useState } from 'react'
import { BadgePercent, Calculator, History, RotateCcw, Save, Trash2 } from 'lucide-react'
import type { MarginResult, MarginStatus } from '@shared/margin'
import { MARGIN_STATUS_LABEL } from '@shared/margin'
import { call, formatDateTime, useAsync } from '@/lib/api'
import { Alert, Badge, Button, Card, Field, Input, Modal, NumberInput, Segmented, Select, Stat, cx, useAction, useToast } from '@/components/ui'
import { ConfirmModal, EditableCell, Pager, rp, scopeText, toNumOrNull, usePaged } from './parts'
import { MARGIN_FORMULAS, effectiveCosts, isNum, marginFor, type CostOverride, type CostSettings, type PriceHistoryRow, type Product, type SellerProject } from './model'
import type { SellerProjectApi } from './useSellerProject'

const STATUS_TONE: Record<MarginStatus, 'green' | 'amber' | 'red' | 'slate'> = { aman: 'green', tipis: 'amber', negatif: 'red', tidak_valid: 'slate' }
const ROW_BG: Record<MarginStatus, string> = { aman: '', tipis: 'bg-amber-50/60', negatif: 'bg-rose-50/70', tidak_valid: 'bg-slate-50/70' }

const COST_FIELDS: { key: keyof CostSettings; label: string; suffix: string }[] = [
  { key: 'biayaPlatformPersen', label: 'Biaya platform/admin', suffix: '%' },
  { key: 'subsidiOngkir', label: 'Subsidi ongkir per pesanan', suffix: 'Rp' },
  { key: 'biayaKemasan', label: 'Biaya kemasan', suffix: 'Rp' },
  { key: 'biayaLain', label: 'Biaya lain', suffix: 'Rp' },
  { key: 'marginMinPersen', label: 'Margin minimum yang diinginkan', suffix: '%' }
]

type Filter = 'semua' | MarginStatus

export function PriceTab({ sp, selected }: { sp: SellerProjectApi; selected: Set<string> }) {
  const act = useAction()
  const toast = useToast()
  const project = sp.project!
  const d = project.data
  const products = d.products
  const history = useAsync(() => call<PriceHistoryRow[]>('seller:priceHistory', project.id), [project.id])
  const [filter, setFilter] = useState<Filter>('semua')
  const [detail, setDetail] = useState<Product | null>(null)
  const [diskon, setDiskon] = useState(20)
  const [rounding, setRounding] = useState(100)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [confirmReset, setConfirmReset] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  const scope = scopeText(selected.size, products.length)
  const ids = selected.size ? [...selected] : null

  const rows = useMemo(() => products.map((p) => ({ p, m: marginFor(p, d.costs) })), [products, d.costs])
  const counts = useMemo(() => {
    const c: Record<MarginStatus, number> = { aman: 0, tipis: 0, negatif: 0, tidak_valid: 0 }
    for (const r of rows) c[r.m.status]++
    return c
  }, [rows])
  const filtered = filter === 'semua' ? rows : rows.filter((r) => r.m.status === filter)
  const paged = usePaged(filtered, 100)

  // Simulasi campaign sebelum diterapkan.
  const simulation = useMemo(() => {
    const target = ids ? rows.filter((r) => selected.has(r.p.id)) : rows
    let neg = 0
    let thin = 0
    for (const r of target) {
      if (!isNum(r.p.hargaJual)) continue
      const m = marginFor({ ...r.p, diskon, hargaCampaign: null }, d.costs)
      if (m.status === 'negatif') neg++
      else if (m.status === 'tipis') thin++
    }
    return { neg, thin, total: target.length }
  }, [rows, diskon, d.costs, ids, selected])

  const campaign = async (mode: 'set' | 'reset') => {
    setBusy(mode)
    const r = await act(() => sp.run((p) => call<{ project: SellerProject; changed: number }>('seller:applyCampaign', p, { ids, mode, diskon, rounding, note: note.trim() || undefined })))
    setBusy(null)
    if (r) {
      toast.success(r.changed ? `Harga ${r.changed} SKU diperbarui dan dicatat di riwayat harga.` : 'Tidak ada harga yang berubah.')
      history.reload()
    }
  }

  const setCost = (k: keyof CostSettings, v: number) => sp.updateData({ costs: { ...d.costs, [k]: v } })

  return (
    <div className="space-y-5">
      <Alert tone="info">Hitungan ini membantu memeriksa margin. Aplikasi tidak mengubah harga di marketplace — selalu periksa ulang harga sebelum mengunggah.</Alert>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {(['aman', 'tipis', 'negatif', 'tidak_valid'] as MarginStatus[]).map((s) => (
          <button key={s} type="button" className="text-left" onClick={() => setFilter(filter === s ? 'semua' : s)}>
            <Stat label={MARGIN_STATUS_LABEL[s]} value={<span className={cx(s === 'negatif' && counts[s] > 0 && 'text-rose-600', s === 'tipis' && counts[s] > 0 && 'text-amber-600', s === 'aman' && 'text-emerald-600')}>{counts[s]}</span>} hint={filter === s ? 'difilter — klik untuk semua' : 'klik untuk memfilter'} />
          </button>
        ))}
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <Card title="Biaya global" subtitle="Berlaku untuk semua SKU kecuali yang diberi biaya khusus." actions={<Button size="sm" variant="ghost" icon={<Save className="h-3.5 w-3.5" />} onClick={() => act(() => call('seller:saveConfig', { costs: d.costs }), 'Biaya disimpan sebagai bawaan proyek baru.')}>Jadikan bawaan</Button>}>
          <div className="space-y-2.5">
            {COST_FIELDS.map((f) => (
              <Field key={f.key} label={f.label}>
                <NumberInput value={d.costs[f.key]} min={0} step={f.suffix === '%' ? 0.5 : 500} suffix={f.suffix} onChange={(v) => setCost(f.key, v)} />
              </Field>
            ))}
          </div>
        </Card>

        <Card title="Terapkan diskon campaign" subtitle={`Untuk ${scope}. Harga sebelum–sesudah dicatat di riwayat, katalog dibackup otomatis.`}>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <Field label="Diskon">
                <NumberInput value={diskon} min={1} max={95} suffix="%" onChange={setDiskon} />
              </Field>
              <Field label="Pembulatan harga">
                <Select value={rounding} onChange={(e) => setRounding(Number(e.target.value))}>
                  <option value={1}>Tanpa pembulatan</option>
                  <option value={100}>Ke Rp100 terdekat</option>
                  <option value={500}>Ke Rp500 terdekat</option>
                  <option value={1000}>Ke Rp1.000 terdekat</option>
                </Select>
              </Field>
            </div>
            <Field label="Nama campaign (untuk riwayat)">
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="mis. Campaign 12.12" />
            </Field>
            {(simulation.neg > 0 || simulation.thin > 0) && (
              <Alert tone={simulation.neg ? 'error' : 'warning'}>
                Dengan diskon {diskon}%: {simulation.neg > 0 && <b>{simulation.neg} SKU rugi</b>}
                {simulation.neg > 0 && simulation.thin > 0 && ', '}
                {simulation.thin > 0 && `${simulation.thin} SKU margin tipis`} dari {simulation.total} SKU.
              </Alert>
            )}
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" icon={<BadgePercent className="h-4 w-4" />} loading={busy === 'set'} onClick={() => campaign('set')}>
                Terapkan diskon {diskon}%
              </Button>
              <Button icon={<RotateCcw className="h-4 w-4" />} loading={busy === 'reset'} onClick={() => setConfirmReset(true)}>
                Kembalikan harga normal
              </Button>
            </div>
          </div>
        </Card>

        <Card title="Rumus yang dipakai" subtitle="Periksa sendiri: klik baris di tabel untuk melihat hitungan lengkap per SKU.">
          <ol className="list-decimal space-y-1.5 pl-5 text-xs leading-relaxed text-slate-600">
            {MARGIN_FORMULAS.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ol>
        </Card>
      </div>

      <Card
        title="Margin per SKU"
        subtitle="Klik angka untuk mengubah. Mengisi diskon % mengosongkan harga campaign manual, dan sebaliknya."
        actions={
          <Segmented
            size="sm"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'semua', label: `Semua (${rows.length})` },
              { value: 'negatif', label: `Rugi (${counts.negatif})` },
              { value: 'tipis', label: `Tipis (${counts.tipis})` },
              { value: 'tidak_valid', label: `Belum lengkap (${counts.tidak_valid})` }
            ]}
          />
        }
      >
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full min-w-[1200px] text-sm">
            <thead className="bg-slate-50 text-right text-xs text-slate-500">
              <tr>
                <th className="w-32 px-2 py-2 text-left">SKU</th>
                <th className="px-2 py-2 text-left">Nama</th>
                <th className="w-28 px-2 py-2">Modal</th>
                <th className="w-28 px-2 py-2">Harga jual</th>
                <th className="w-20 px-2 py-2">Diskon</th>
                <th className="w-28 px-2 py-2">Harga campaign</th>
                <th className="w-24 px-2 py-2">Biaya platform</th>
                <th className="w-24 px-2 py-2">Total biaya</th>
                <th className="w-24 px-2 py-2">Margin</th>
                <th className="w-20 px-2 py-2">Margin %</th>
                <th className="w-28 px-2 py-2">Harga min.</th>
                <th className="w-28 px-2 py-2 text-left">Status</th>
              </tr>
            </thead>
            <tbody>
              {paged.pageItems.map((r) => (
                <PriceRow key={r.p.id} p={r.p} m={r.m} onEdit={sp.updateProduct} onDetail={setDetail} />
              ))}
            </tbody>
          </table>
          <Pager page={paged.page} pages={paged.pages} setPage={paged.setPage} total={filtered.length} start={paged.start} count={paged.pageItems.length} />
        </div>
      </Card>

      <Card
        title={
          <span className="flex items-center gap-2">
            <History className="h-4 w-4" /> Riwayat harga sebelum & sesudah campaign
          </span>
        }
        actions={
          (history.data?.length ?? 0) > 0 && (
            <Button size="sm" variant="ghost" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => setConfirmClear(true)}>
              Hapus riwayat
            </Button>
          )
        }
      >
        {(history.data?.length ?? 0) === 0 ? (
          <p className="text-sm text-slate-400">Belum ada riwayat. Riwayat tercatat saat Anda menerapkan atau mengembalikan diskon campaign.</p>
        ) : (
          <div className="max-h-80 overflow-y-auto rounded-lg border border-slate-200">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500">
                <tr>
                  <th className="px-3 py-2">Waktu</th>
                  <th className="px-3 py-2">SKU</th>
                  <th className="px-3 py-2 text-right">Sebelum</th>
                  <th className="px-3 py-2 text-right">Sesudah</th>
                  <th className="px-3 py-2">Keterangan</th>
                </tr>
              </thead>
              <tbody>
                {history.data!.slice(0, 500).map((h) => (
                  <tr key={h.id} className="border-t border-slate-100">
                    <td className="px-3 py-1.5 text-xs text-slate-500">{formatDateTime(h.createdAt)}</td>
                    <td className="px-3 py-1.5 font-mono text-xs">{h.sku}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{rp(h.before)}</td>
                    <td className={cx('px-3 py-1.5 text-right font-semibold tabular-nums', (h.after ?? 0) < (h.before ?? 0) ? 'text-rose-600' : 'text-emerald-700')}>{rp(h.after)}</td>
                    <td className="px-3 py-1.5 text-xs text-slate-600">{h.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {detail && <MarginDetail product={products.find((p) => p.id === detail.id) ?? detail} costs={d.costs} onClose={() => setDetail(null)} onOverride={(o) => sp.updateProduct(detail.id, { biaya: o })} />}

      <ConfirmModal open={confirmReset} title="Kembalikan ke harga normal?" busy={busy === 'reset'} onClose={() => setConfirmReset(false)} onConfirm={async () => { await campaign('reset'); setConfirmReset(false) }}>
        Diskon dan harga campaign untuk {scope} akan dihapus. Perubahan harga dicatat di riwayat dan katalog dibackup otomatis.
      </ConfirmModal>
      <ConfirmModal
        open={confirmClear}
        danger
        title="Hapus riwayat harga?"
        onClose={() => setConfirmClear(false)}
        onConfirm={async () => {
          await act(() => call('seller:clearPriceHistory', project.id), 'Riwayat harga dihapus.')
          setConfirmClear(false)
          history.reload()
        }}
      >
        Semua riwayat harga proyek ini akan dihapus. Data katalog tidak berubah.
      </ConfirmModal>
    </div>
  )
}

const PriceRow = memo(function PriceRow({ p, m, onEdit, onDetail }: { p: Product; m: MarginResult; onEdit: (id: string, patch: Partial<Product>) => void; onDetail: (p: Product) => void }) {
  const hasCampaign = isNum(p.hargaCampaign) && p.hargaCampaign > 0
  return (
    <tr className={cx('border-t border-slate-100 text-right tabular-nums', ROW_BG[m.status])}>
      <td className="px-2 py-1 text-left font-mono text-xs">
        <button type="button" className="hover:text-brand-700 hover:underline" onClick={() => onDetail(p)} title="Lihat hitungan lengkap">
          {p.sku || '—'}
        </button>
        {p.biaya && <Badge tone="violet" className="ml-1">biaya khusus</Badge>}
      </td>
      <td className="max-w-[220px] truncate px-2 py-1 text-left" title={p.nama}>
        {p.nama}
      </td>
      <td className="px-1 py-1">
        <EditableCell numeric value={p.modal} display={rp(p.modal)} onSave={(v) => onEdit(p.id, { modal: toNumOrNull(v) })} />
      </td>
      <td className="px-1 py-1">
        <EditableCell numeric value={p.hargaJual} display={rp(p.hargaJual)} onSave={(v) => onEdit(p.id, { hargaJual: toNumOrNull(v) })} />
      </td>
      <td className="px-1 py-1">
        <EditableCell numeric value={hasCampaign ? Math.round(m.diskonPersen * 10) / 10 : p.diskon} display={`${hasCampaign ? m.diskonPersen : p.diskon}%`} placeholder="0%" onSave={(v) => onEdit(p.id, { diskon: toNumOrNull(v), hargaCampaign: null })} />
      </td>
      <td className="px-1 py-1">
        <EditableCell numeric value={hasCampaign ? p.hargaCampaign : m.hargaCampaign !== m.hargaCoret ? m.hargaCampaign : null} display={rp(hasCampaign ? p.hargaCampaign : m.hargaCampaign)} placeholder="= harga jual" onSave={(v) => onEdit(p.id, { hargaCampaign: toNumOrNull(v), diskon: null })} />
      </td>
      <td className="px-2 py-1 text-slate-600">{rp(m.biayaPlatform)}</td>
      <td className="px-2 py-1 text-slate-600">{rp(m.totalBiaya)}</td>
      <td className={cx('px-2 py-1 font-semibold', m.marginRp < 0 ? 'text-rose-600' : 'text-slate-800')}>{rp(m.marginRp)}</td>
      <td className={cx('px-2 py-1', m.status === 'negatif' ? 'text-rose-600' : m.status === 'tipis' ? 'text-amber-700' : 'text-slate-700')}>{m.marginPersen}%</td>
      <td className="px-2 py-1 text-slate-600" title="Harga jual minimum (sebelum diskon tidak dihitung) agar margin minimum tercapai">
        {Number.isFinite(m.hargaMinimum) ? rp(m.hargaMinimum) : '—'}
      </td>
      <td className="px-2 py-1 text-left">
        <span title={m.catatan.join('\n')}>
          <Badge tone={STATUS_TONE[m.status]}>{MARGIN_STATUS_LABEL[m.status]}</Badge>
        </span>
      </td>
    </tr>
  )
})

function MarginDetail({ product: p, costs, onClose, onOverride }: { product: Product; costs: CostSettings; onClose: () => void; onOverride: (o: CostOverride | undefined) => void }) {
  const m = marginFor(p, costs)
  const c = effectiveCosts(p, costs)
  const o = p.biaya ?? {}
  const setO = (k: keyof CostSettings, v: string) => {
    const n = toNumOrNull(v)
    const next: CostOverride = { ...o }
    if (n === null) delete next[k]
    else next[k] = n
    onOverride(Object.keys(next).length ? next : undefined)
  }
  const lines: [string, string][] = [
    ['Harga coret (harga jual normal)', rp(m.hargaCoret)],
    [`Harga campaign${isNum(p.hargaCampaign) && p.hargaCampaign > 0 ? ' (diisi manual)' : ` = ${rp(p.hargaJual)} × (1 − ${m.diskonPersen}%)`}`, rp(m.hargaCampaign)],
    [`Biaya platform = ${rp(m.hargaCampaign)} × ${c.biayaPlatformPersen}%`, rp(m.biayaPlatform)],
    [`Total biaya = ${rp(p.modal ?? 0)} + ${rp(m.biayaPlatform)} + ${rp(c.subsidiOngkir)} + ${rp(c.biayaKemasan)} + ${rp(c.biayaLain)}`, rp(m.totalBiaya)],
    [`Margin = ${rp(m.hargaCampaign)} − ${rp(m.totalBiaya)}`, rp(m.marginRp)],
    [`Margin % = ${rp(m.marginRp)} ÷ ${rp(m.hargaCampaign)} × 100`, `${m.marginPersen}%`],
    [`Harga minimum = (${rp(p.modal ?? 0)} + ${rp(c.subsidiOngkir)} + ${rp(c.biayaKemasan)} + ${rp(c.biayaLain)}) ÷ (1 − ${c.biayaPlatformPersen}% − ${c.marginMinPersen}%)`, Number.isFinite(m.hargaMinimum) ? rp(m.hargaMinimum) : 'tidak bisa dihitung']
  ]
  return (
    <Modal open onClose={onClose} wide title={`Hitungan margin — ${p.sku} ${p.nama}`} footer={<Button onClick={onClose}>Tutup</Button>}>
      <div className="grid gap-5 md:grid-cols-[1.4fr_1fr]">
        <div>
          <div className="mb-2 flex items-center gap-2">
            <Calculator className="h-4 w-4 text-brand-600" />
            <Badge tone={STATUS_TONE[m.status]}>{MARGIN_STATUS_LABEL[m.status]}</Badge>
          </div>
          <table className="w-full text-sm">
            <tbody>
              {lines.map(([k, v]) => (
                <tr key={k} className="border-t border-slate-100">
                  <td className="py-1.5 pr-3 text-xs text-slate-600">{k}</td>
                  <td className="py-1.5 text-right font-semibold tabular-nums">{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {m.catatan.length > 0 && (
            <Alert tone={m.status === 'negatif' ? 'error' : 'warning'} className="mt-3">
              {m.catatan.join(' ')}
            </Alert>
          )}
        </div>
        <div>
          <p className="mb-2 text-xs font-semibold text-slate-600">Biaya khusus SKU ini (kosongkan untuk memakai biaya global)</p>
          <div className="space-y-2">
            {COST_FIELDS.map((f) => (
              <Field key={f.key} label={`${f.label} (global: ${f.suffix === '%' ? `${costs[f.key]}%` : rp(costs[f.key])})`}>
                <Input defaultValue={isNum(o[f.key]) ? String(o[f.key]) : ''} placeholder="pakai global" onBlur={(e) => setO(f.key, e.target.value)} />
              </Field>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  )
}
