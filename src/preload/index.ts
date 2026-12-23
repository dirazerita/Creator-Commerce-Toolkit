// Preload: jembatan aman antara renderer dan main process (contextIsolation aktif, nodeIntegration mati).
import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'

const INVOKE_PREFIXES = ['app:', 'dialog:', 'jobs:', 'templates:', 'license:', 'settings:', 'video:', 'clipper:', 'seller:']
const EVENTS = ['jobs:update', 'clipper:progress', 'app:event']

const api = {
  invoke(channel: string, ...args: unknown[]): Promise<unknown> {
    if (!INVOKE_PREFIXES.some((p) => channel.startsWith(p))) return Promise.reject(new Error(`Kanal tidak diizinkan: ${channel}`))
    return ipcRenderer.invoke(channel, ...args)
  },
  on(event: string, cb: (payload: unknown) => void): () => void {
    if (!EVENTS.includes(event)) throw new Error(`Event tidak diizinkan: ${event}`)
    const listener = (_e: IpcRendererEvent, payload: unknown) => cb(payload)
    ipcRenderer.on(event, listener)
    return () => ipcRenderer.removeListener(event, listener)
  },
  pathForFile(file: File): string {
    try {
      return webUtils.getPathForFile(file)
    } catch {
      return ''
    }
  },
  platform: process.platform
}

contextBridge.exposeInMainWorld('cct', api)

export type CctApi = typeof api
