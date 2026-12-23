// Pembungkus ipcMain.handle: semua handler mengembalikan {ok, data} atau {ok:false, error} dengan pesan Bahasa Indonesia.
import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import { friendlyError } from '@shared/errors'
import type { IpcResult } from '@shared/types'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function handle<R>(channel: string, fn: (...args: any[]) => R | Promise<R>): void {
  ipcMain.handle(channel, async (_e: IpcMainInvokeEvent, ...args: unknown[]): Promise<IpcResult<Awaited<R>>> => {
    try {
      const data = await fn(...args)
      return { ok: true, data: data as Awaited<R> }
    } catch (err) {
      console.error(`[ipc] ${channel}`, err)
      return { ok: false, error: friendlyError(err) }
    }
  })
}
