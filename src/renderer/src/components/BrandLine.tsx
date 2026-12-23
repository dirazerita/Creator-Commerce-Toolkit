import { call } from '@/lib/api'
import { cx } from './ui'

export const BRAND_URL = 'https://vibetool.id'

/** Tulisan brand: "Dibuat Oleh : Harindra Darmawan. Powered By Vibetool.Id" (Vibetool.Id membuka vibetool.id di browser). */
export function BrandLine({ className, dark }: { className?: string; dark?: boolean }) {
  return (
    <p className={cx('text-[11px] leading-snug', dark ? 'text-slate-400' : 'text-slate-500', className)}>
      Dibuat Oleh : Harindra Darmawan. Powered By{' '}
      <button
        type="button"
        onClick={() => void call('app:openExternal', BRAND_URL).catch(() => undefined)}
        className={cx('font-semibold underline-offset-2 hover:underline', dark ? 'text-brand-400' : 'text-brand-700')}
        title={BRAND_URL}
      >
        Vibetool.Id
      </button>
    </p>
  )
}
