// Tampilkan batas paket gratis sebelum proses dimulai.
import { useEffect, useState } from 'react'
import type { FreeLimits, LicenseState } from '@shared/types'
import { FREE_LIMITS } from '@shared/constants'
import { call } from '@/lib/api'
import { useNav } from '@/lib/nav'
import { Alert } from './ui'

export function useLicense(): LicenseState | undefined {
  const [state, setState] = useState<LicenseState>()
  useEffect(() => {
    call<LicenseState>('license:state').then(setState).catch(() => undefined)
  }, [])
  return state
}

const LABEL: Record<keyof FreeLimits, string> = {
  videoPerBatch: 'video per batch',
  clipsPerVideo: 'klip per video',
  skuPerProject: 'SKU per proyek'
}

/** Komponen peringatan: muncul bila paket Gratis, merah bila jumlah melebihi batas. */
export function LimitNotice({ kind, count }: { kind: keyof FreeLimits; count: number }) {
  const lic = useLicense()
  const nav = useNav()
  if (!lic || lic.plan !== 'gratis') return null
  const max = FREE_LIMITS[kind]
  const over = count > max
  return (
    <Alert tone={over ? 'error' : 'info'} title={over ? `Melebihi batas paket Gratis (${max} ${LABEL[kind]})` : `Paket Gratis: maksimal ${max} ${LABEL[kind]}`}>
      {over ? `Anda memilih ${count}. Kurangi menjadi ${max} atau ` : 'Untuk tanpa batas wajar, '}
      <button type="button" className="font-semibold underline" onClick={() => nav('license')}>
        aktifkan lisensi Pro/Studio
      </button>
      .
    </Alert>
  )
}

export function isOverLimit(lic: LicenseState | undefined, kind: keyof FreeLimits, count: number): boolean {
  return !!lic && lic.plan === 'gratis' && count > FREE_LIMITS[kind]
}
