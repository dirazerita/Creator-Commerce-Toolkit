// Modul 2 — AI Clipper & Subtitle Studio: video panjang milik pengguna menjadi klip pendek bersubtitle.
import { Clapperboard } from 'lucide-react'
import { usePersistentState } from '@/lib/api'
import { PageHeader } from '@/components/ui'
import { ProjectList } from './ProjectList'
import { Workspace } from './Workspace'

export default function ClipperStudio() {
  const [openId, setOpenId] = usePersistentState<string | null>('clipper:openProject', null)
  return (
    <div>
      {!openId && (
        <PageHeader
          title="AI Clipper & Subtitle Studio"
          icon={<Clapperboard className="h-5 w-5" />}
          description="Ubah video panjang Anda (podcast, webinar, rekaman live) menjadi klip pendek 9:16 bersubtitle. Transkripsi berjalan lokal dengan whisper.cpp, tanpa mengunggah video."
        />
      )}
      {openId ? <Workspace key={openId} projectId={openId} onClose={() => setOpenId(null)} /> : <ProjectList onOpen={setOpenId} />}
    </div>
  )
}
