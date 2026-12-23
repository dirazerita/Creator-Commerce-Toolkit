// Modul 3 — Seller Listing & Promo Batch Studio.
import { useMemo, useState } from 'react'
import { ArrowLeft, Check, CloudOff, Loader2, Store } from 'lucide-react'
import { Badge, Button, PageHeader, Tabs, useAction } from '@/components/ui'
import { LimitNotice } from '@/components/LimitNotice'
import { usePersistentState } from '@/lib/api'
import { ProjectList } from './ProjectList'
import { CatalogTab } from './CatalogTab'
import { PhotoTab } from './PhotoTab'
import { TextTab } from './TextTab'
import { PriceTab } from './PriceTab'
import { ExportTab } from './ExportTab'
import { checkTitle, findForbidden, marginFor, summarizeIssues, validateProducts } from './model'
import { useSellerProject, type SaveState } from './useSellerProject'

type TabId = 'katalog' | 'foto' | 'teks' | 'harga' | 'ekspor'

const DESCRIPTION = 'Rapikan katalog toko Anda sendiri: foto seragam, judul & deskripsi dari template, dan harga campaign yang aman dari margin negatif. Semua diproses lokal — tanpa login marketplace dan tanpa upload otomatis.'

function SaveIndicator({ state, error }: { state: SaveState; error?: string }) {
  if (state === 'gagal')
    return (
      <span title={error}>
        <Badge tone="red">
          <CloudOff className="h-3 w-3" /> Gagal menyimpan
        </Badge>
      </span>
    )
  if (state === 'menyimpan' || state === 'menunggu')
    return (
      <Badge tone="slate">
        <Loader2 className="h-3 w-3 animate-spin" /> Menyimpan…
      </Badge>
    )
  return (
    <Badge tone="green">
      <Check className="h-3 w-3" /> Tersimpan
    </Badge>
  )
}

export default function SellerStudio() {
  const sp = useSellerProject()
  const act = useAction()
  const [tab, setTab] = usePersistentState<TabId>('seller:tab', 'katalog')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const project = sp.project

  const products = project?.data.products
  const issues = useMemo(() => (products ? validateProducts(products) : {}), [products])
  const counts = useMemo(() => {
    if (!project) return { err: 0, title: 0, margin: 0 }
    const d = project.data
    const err = summarizeIssues(issues).rowsWithError
    const title = d.products.filter((p) => checkTitle(p.judul || p.nama, d.titleLimits, d.titlePlatform).over || findForbidden(`${p.judul}\n${p.deskripsi}`, d.forbiddenWords).length > 0).length
    const margin = d.products.filter((p) => {
      const s = marginFor(p, d.costs).status
      return s === 'negatif' || s === 'tipis'
    }).length
    return { err, title, margin }
  }, [project, issues])

  if (!project) {
    return (
      <>
        <PageHeader icon={<Store className="h-5 w-5" />} title="Seller Listing & Promo Batch Studio" description={DESCRIPTION} />
        <ProjectList
          onOpen={(id) => {
            setSelected(new Set())
            void act(() => sp.open(id))
          }}
          onImported={(p) => {
            setSelected(new Set())
            sp.replace(p)
            setTab('katalog')
          }}
        />
      </>
    )
  }

  const warn = (n: number, tone: 'red' | 'amber' = 'amber') => (n > 0 ? <Badge tone={tone}>{n}</Badge> : undefined)

  return (
    <>
      <PageHeader
        icon={<Store className="h-5 w-5" />}
        title={project.name}
        description={
          <span>
            {project.data.products.length} SKU · Seller Listing & Promo Batch Studio · harga tetap perlu Anda periksa sebelum diunggah ke marketplace.
          </span>
        }
        actions={
          <>
            <SaveIndicator state={sp.saveState} error={sp.saveError} />
            <Button
              icon={<ArrowLeft className="h-4 w-4" />}
              onClick={() =>
                act(async () => {
                  await sp.close()
                  setSelected(new Set())
                })
              }
            >
              Daftar proyek
            </Button>
          </>
        }
      />
      <div className="mb-4">
        <LimitNotice kind="skuPerProject" count={project.data.products.length} />
      </div>
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'katalog', label: 'Katalog', badge: warn(counts.err, 'red') },
          { value: 'foto', label: 'Foto' },
          { value: 'teks', label: 'Judul & Deskripsi', badge: warn(counts.title) },
          { value: 'harga', label: 'Harga & Margin', badge: warn(counts.margin) },
          { value: 'ekspor', label: 'Ekspor' }
        ]}
      />
      {tab === 'katalog' && <CatalogTab sp={sp} issues={issues} selected={selected} setSelected={setSelected} />}
      {tab === 'foto' && <PhotoTab sp={sp} selected={selected} />}
      {tab === 'teks' && <TextTab sp={sp} selected={selected} />}
      {tab === 'harga' && <PriceTab sp={sp} selected={selected} />}
      {tab === 'ekspor' && <ExportTab sp={sp} />}
    </>
  )
}
