import { BrowserWindow } from 'electron'

/** Kirim event ke semua jendela renderer. Kanal harus terdaftar di preload. */
export function broadcast(event: 'jobs:update' | 'clipper:progress' | 'app:event', payload: unknown): void {
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send(event, payload)
  }
}
