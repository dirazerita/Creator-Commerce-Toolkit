import type { TemplateType } from './types'

export interface BuiltinTemplate {
  id: string
  type: TemplateType
  name: string
  content: string
  premium?: boolean
}

// Perpustakaan template bawaan Bahasa Indonesia. Variabel ditulis {nama_variabel} atau {nama_variabel|cadangan}.
export const BUILTIN_TEMPLATES: BuiltinTemplate[] = [
  {
    id: 'hook-umum',
    type: 'hook',
    name: 'Hook umum (rotasi)',
    content: [
      'Jangan beli {nama_produk|ini} sebelum nonton sampai habis!',
      'Ternyata ini rahasianya…',
      'Barang kecil tapi kepakai banget',
      'Harganya cuma {harga|segini}, serius?',
      'Yang ini lagi banyak dicari',
      'Wajib punya buat di rumah'
    ].join('\n')
  },
  {
    id: 'hook-review',
    type: 'hook',
    name: 'Hook review jujur',
    content: ['Review jujur {nama_produk|produk ini}', 'Plus minusnya aku bahas di sini', 'Worth it atau nggak?', 'Pakai seminggu, ini hasilnya'].join('\n')
  },
  {
    id: 'hook-promo',
    type: 'hook',
    name: 'Hook promo/campaign',
    content: ['Lagi diskon {diskon|besar}!', 'Promo cuma sampai akhir bulan', 'Harga coret {harga_coret}, sekarang {harga}', 'Cek keranjang kuning sekarang'].join('\n')
  },
  {
    id: 'caption-affiliate',
    type: 'caption',
    name: 'Caption affiliate standar',
    content: [
      '{nama_produk} cuma {harga|harga terjangkau}! 🔥',
      '',
      'Aku pakai ini buat sehari-hari dan beneran membantu. Cek detailnya di keranjang/link ya.',
      '',
      '🛒 {link|Link ada di keranjang kuning}',
      '',
      'Konten ini mengandung link affiliate. Aku bisa dapat komisi kalau kamu beli lewat link ini.'
    ].join('\n')
  },
  {
    id: 'caption-singkat',
    type: 'caption',
    name: 'Caption singkat (Shorts/Shopee)',
    content: '{nama_produk} {harga} — link affiliate di profil/keranjang. #affiliate'
  },
  {
    id: 'caption-toko',
    type: 'caption',
    name: 'Caption toko sendiri',
    content: ['Ready di {toko}! {nama_produk} sekarang {harga}.', 'Order sebelum stok habis ya kak 🙌', '', 'Tanggal promo: {tanggal}'].join('\n')
  },
  {
    id: 'hashtag-umum',
    type: 'hashtag',
    name: 'Hashtag umum affiliate',
    content: '#affiliate #rekomendasi #racun #reviewjujur #fyp'
  },
  {
    id: 'hashtag-kecantikan',
    type: 'hashtag',
    name: 'Hashtag kecantikan',
    content: '#skincare #skincareroutine #racunskincare #beauty #affiliate'
  },
  {
    id: 'hashtag-rumah',
    type: 'hashtag',
    name: 'Hashtag rumah tangga',
    content: '#perabotrumah #racunrumah #alatdapur #rumahminimalis #affiliate'
  },
  {
    id: 'hashtag-fashion',
    type: 'hashtag',
    name: 'Hashtag fashion',
    content: '#ootd #fashionwanita #hijabstyle #outfitideas #affiliate'
  },
  {
    id: 'judul-klip-umum',
    type: 'judul_klip',
    name: 'Judul klip umum',
    content: ['{judul_klip}', 'Bagian ini penting banget', 'Jarang yang tahu soal ini', 'Ini yang sering salah dipahami'].join('\n')
  },
  {
    id: 'judul-produk-shopee',
    type: 'judul_produk',
    name: 'Judul produk marketplace',
    content: '{nama_produk} {varian} {kategori|} Original Murah'
  },
  {
    id: 'judul-produk-singkat',
    type: 'judul_produk',
    name: 'Judul produk singkat',
    content: '{nama_produk} {varian}'
  },
  {
    id: 'deskripsi-lengkap',
    type: 'deskripsi',
    name: 'Deskripsi lengkap',
    content: [
      '{nama_produk} {varian}',
      '',
      '✨ MANFAAT',
      '{manfaat|- Tulis manfaat utama produk di sini}',
      '',
      '📦 ISI PAKET',
      '{isi_paket|- 1x {nama_produk}}',
      '',
      '📝 CARA PAKAI',
      '{cara_pakai|- Tulis cara pakai di sini}',
      '',
      'ℹ️ CATATAN',
      '{catatan|- Warna dapat sedikit berbeda karena pencahayaan foto.}',
      '',
      'Berat: {berat|-} | SKU: {sku}'
    ].join('\n')
  },
  {
    id: 'hook-premium-urgensi',
    type: 'hook',
    name: 'Hook urgensi (premium)',
    premium: true,
    content: ['Stok tinggal sedikit, cek sekarang', 'Harga balik normal besok', 'Flash sale jam segini aja', 'Udah 3x restock, ini alasannya'].join('\n')
  },
  {
    id: 'caption-premium-storytelling',
    type: 'caption',
    name: 'Caption storytelling (premium)',
    premium: true,
    content: [
      'Dulu aku ragu beli {nama_produk}, takut nggak sesuai foto.',
      'Ternyata setelah dipakai, {manfaat|hasilnya bikin puas}.',
      '',
      'Sekarang harganya {harga}. Link affiliate di {link|keranjang kuning}.',
      '#affiliate'
    ].join('\n')
  }
]

export const POSTING_CHECKLIST: Record<string, string[]> = {
  tiktok: [
    'Tandai produk/keranjang kuning sesuai video',
    'Aktifkan label konten komersial/branded content bila diwajibkan',
    'Cek hook terbaca di 3 detik pertama',
    'Pastikan caption memuat pengungkapan affiliate',
    'Pilih cover (thumbnail) yang jelas'
  ],
  shopee: [
    'Tautkan produk Shopee yang sesuai',
    'Caption singkat, maksimal ±150 karakter',
    'Cek harga di video sama dengan harga di etalase',
    'Pastikan caption memuat pengungkapan affiliate'
  ],
  reels: [
    'Tambahkan label Paid partnership bila ada kerja sama',
    'Cek teks tidak tertutup tombol di sisi kanan',
    'Sertakan pengungkapan affiliate di caption',
    'Pilih cover dari thumbnail'
  ],
  shorts: [
    'Judul maksimal ±100 karakter',
    'Centang deklarasi promosi berbayar bila ada sponsor',
    'Taruh link di deskripsi/komentar yang diizinkan',
    'Sertakan pengungkapan affiliate'
  ],
  square: ['Cek teks tidak terpotong di grid feed', 'Sertakan pengungkapan affiliate'],
  landscape: ['Cek judul dan thumbnail', 'Sertakan pengungkapan affiliate di deskripsi']
}
