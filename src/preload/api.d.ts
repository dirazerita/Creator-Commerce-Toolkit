export interface CctBridge {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>
  on(event: 'jobs:update' | 'clipper:progress' | 'app:event', cb: (payload: unknown) => void): () => void
  pathForFile(file: File): string
  platform: string
}

declare global {
  interface Window {
    cct: CctBridge
  }
}
