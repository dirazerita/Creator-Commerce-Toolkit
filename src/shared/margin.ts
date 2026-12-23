// Kalkulator harga & margin seller. Rumus ditampilkan apa adanya di UI agar bisa diperiksa.

export interface MarginInput {
  modal: number
  hargaJual: number
  /** Diskon campaign dalam persen (0-100). Diabaikan jika hargaCampaign diisi. */
  diskonPersen: number
  /** Harga campaign manual (opsional). */
  hargaCampaign?: number
  biayaPlatformPersen: number
  subsidiOngkir: number
  biayaKemasan: number
  biayaLain: number
  marginMinPersen: number
}

export type MarginStatus = 'aman' | 'tipis' | 'negatif' | 'tidak_valid'

export interface MarginResult {
  hargaCoret: number
  hargaCampaign: number
  diskonPersen: number
  biayaPlatform: number
  totalBiaya: number
  marginRp: number
  marginPersen: number
  hargaMinimum: number
  status: MarginStatus
  catatan: string[]
}

export const MARGIN_FORMULAS = [
  'Harga campaign = Harga jual × (1 − Diskon%) — atau harga campaign yang Anda isi sendiri',
  'Harga coret = Harga jual normal',
  'Biaya platform = Harga campaign × Biaya platform%',
  'Total biaya = Modal + Biaya platform + Subsidi ongkir + Kemasan + Biaya lain',
  'Margin Rp = Harga campaign − Total biaya',
  'Margin % = Margin Rp ÷ Harga campaign × 100',
  'Harga minimum = (Modal + Subsidi ongkir + Kemasan + Biaya lain) ÷ (1 − Biaya platform% − Margin minimum%)'
]

const round = (n: number) => Math.round(n)

export function calculateMargin(input: MarginInput): MarginResult {
  const catatan: string[] = []
  const modal = num(input.modal)
  const hargaJual = num(input.hargaJual)
  const fee = num(input.biayaPlatformPersen) / 100
  const minMargin = num(input.marginMinPersen) / 100
  const fixed = modal + num(input.subsidiOngkir) + num(input.biayaKemasan) + num(input.biayaLain)

  let hargaCampaign: number
  let diskonPersen: number
  if (input.hargaCampaign && input.hargaCampaign > 0) {
    hargaCampaign = input.hargaCampaign
    diskonPersen = hargaJual > 0 ? ((hargaJual - hargaCampaign) / hargaJual) * 100 : 0
  } else {
    diskonPersen = Math.min(100, Math.max(0, num(input.diskonPersen)))
    hargaCampaign = hargaJual * (1 - diskonPersen / 100)
  }

  const biayaPlatform = hargaCampaign * fee
  const totalBiaya = fixed + biayaPlatform
  const marginRp = hargaCampaign - totalBiaya
  const marginPersen = hargaCampaign > 0 ? (marginRp / hargaCampaign) * 100 : 0
  const denom = 1 - fee - minMargin
  const hargaMinimum = denom > 0 ? fixed / denom : Number.POSITIVE_INFINITY

  let status: MarginStatus
  if (!(hargaJual > 0) || !(modal >= 0)) {
    status = 'tidak_valid'
    if (!(hargaJual > 0)) catatan.push('Harga jual kosong atau nol.')
  } else if (marginRp < 0) {
    status = 'negatif'
    catatan.push('Margin negatif: harga campaign di bawah total biaya.')
  } else if (marginPersen < num(input.marginMinPersen)) {
    status = 'tipis'
    catatan.push(`Margin di bawah target ${num(input.marginMinPersen)}%.`)
  } else {
    status = 'aman'
  }
  if (denom <= 0) catatan.push('Biaya platform% + margin minimum% sudah 100% atau lebih, harga minimum tidak bisa dihitung.')
  if (diskonPersen < 0) catatan.push('Harga campaign lebih tinggi dari harga jual normal.')

  return {
    hargaCoret: round(hargaJual),
    hargaCampaign: round(hargaCampaign),
    diskonPersen: Math.round(diskonPersen * 10) / 10,
    biayaPlatform: round(biayaPlatform),
    totalBiaya: round(totalBiaya),
    marginRp: round(marginRp),
    marginPersen: Math.round(marginPersen * 10) / 10,
    hargaMinimum: Number.isFinite(hargaMinimum) ? Math.ceil(hargaMinimum / 100) * 100 : hargaMinimum,
    status,
    catatan
  }
}

function num(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : 0
}

export const MARGIN_STATUS_LABEL: Record<MarginStatus, string> = {
  aman: 'Aman',
  tipis: 'Margin tipis',
  negatif: 'Rugi',
  tidak_valid: 'Data belum lengkap'
}
