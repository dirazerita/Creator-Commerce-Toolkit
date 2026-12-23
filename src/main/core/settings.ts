import os from 'node:os'
import path from 'node:path'
import type { Settings } from '@shared/types'
import { kvGet, kvSet } from './db'

export function defaultSettings(): Settings {
  return {
    outputDir: path.join(os.homedir(), 'Videos', 'Creator Commerce Toolkit'),
    defaultQuality: 'seimbang',
    whisperModel: 'sedang',
    whisperBinaryPath: '',
    uiLanguage: 'id',
    autoCheckUpdate: true,
    anonymousErrorReport: false,
    errorReportUrl: '',
    licenseServerUrl: '',
    updateManifestUrl: '',
    videoConcurrency: 1,
    lastSeenVersion: ''
  }
}

export function getSettings(): Settings {
  return { ...defaultSettings(), ...kvGet<Partial<Settings>>('settings', {}) }
}

export function updateSettings(patch: Partial<Settings>): Settings {
  const next = { ...getSettings(), ...patch, uiLanguage: 'id' as const }
  next.videoConcurrency = Math.min(4, Math.max(1, Math.round(Number(next.videoConcurrency) || 1)))
  kvSet('settings', next)
  return next
}
