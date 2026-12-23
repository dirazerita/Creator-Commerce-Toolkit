// Ubah pesan error teknis menjadi pesan Bahasa Indonesia yang jelas.

export class UserError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'UserError'
  }
}

const RULES: { test: RegExp; message: string }[] = [
  { test: /ENOSPC|No space left/i, message: 'Ruang penyimpanan penuh. Kosongkan ruang disk atau pilih folder hasil di drive lain.' },
  { test: /EACCES|EPERM|Permission denied|operation not permitted/i, message: 'Tidak punya izin menulis/membaca file. Pilih folder lain atau tutup aplikasi yang sedang membuka file tersebut.' },
  { test: /EBUSY|resource busy|being used by another process/i, message: 'File sedang dipakai aplikasi lain. Tutup aplikasi tersebut lalu coba lagi.' },
  { test: /ENOENT|No such file or directory|does not exist/i, message: 'File atau folder tidak ditemukan. Mungkin sudah dipindah, diganti nama, atau dihapus.' },
  { test: /moov atom not found|Invalid data found when processing input|could not find codec parameters|End of file/i, message: 'Video rusak atau belum selesai diunduh/disalin, sehingga tidak bisa dibaca.' },
  { test: /does not contain any stream|Output file #0 does not contain any stream/i, message: 'File tidak berisi video/audio yang bisa diproses.' },
  { test: /Unknown encoder|Encoder not found/i, message: 'Encoder video tidak tersedia di FFmpeg bawaan. Instal ulang aplikasi.' },
  { test: /Unsupported codec|Decoder .* not found|unsupported/i, message: 'Format atau codec video ini belum didukung. Coba konversi ke MP4 (H.264) terlebih dahulu.' },
  { test: /Cannot allocate memory|out of memory|std::bad_alloc|ENOMEM/i, message: 'Memori (RAM) tidak cukup. Tutup aplikasi lain atau gunakan model/kualitas yang lebih kecil.' },
  { test: /ETIMEDOUT|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|network|fetch failed|getaddrinfo/i, message: 'Tidak bisa terhubung ke internet atau server. Periksa koneksi lalu coba lagi.' },
  { test: /Input file is missing|unsupported image format|Input buffer contains unsupported image format|VipsJpeg|vips/i, message: 'Foto rusak atau formatnya tidak didukung. Gunakan JPG, PNG, atau WEBP.' },
  { test: /ffmpeg.*(not found|ENOENT)|spawn .*ffmpeg/i, message: 'FFmpeg tidak ditemukan. Instal ulang aplikasi atau periksa antivirus yang mungkin memblokirnya.' },
  { test: /dibatalkan|aborted|AbortError/i, message: 'Dibatalkan oleh pengguna.' }
]

export function friendlyError(err: unknown): string {
  if (err instanceof UserError) return err.message
  const raw = err instanceof Error ? err.message : String(err ?? 'Kesalahan tidak diketahui')
  for (const r of RULES) if (r.test.test(raw)) return r.message
  if (/^[A-Z][a-z]+ .*[.!]$/.test(raw) && !/error|failed|cannot|exception/i.test(raw)) return raw
  return `Terjadi kesalahan: ${raw.split('\n').filter(Boolean).slice(-1)[0]?.slice(0, 240) ?? raw}`
}
