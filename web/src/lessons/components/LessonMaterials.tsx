import { useState } from 'react'
import { Download, FileText, Trash2 } from 'lucide-react'
import { ApiError, newIdempotencyKey } from '../../api/client'
import { attachLessonMaterial, getLessonDetails, removeLessonMaterial, type LessonDetails, type LessonMaterial } from '../../api/lessons'
import { uploadFileForPurpose, consumeUploadedFile } from '../../api/upload'
import { useIdempotencyKey } from '../../api/useIdempotencyKey'
import { Button } from '../../design-system/Button'
import { ConfirmDialog } from '../../design-system/ConfirmDialog'
import { FileUpload } from '../../design-system/FileUpload'
import { IconButton } from '../../design-system/IconButton'
import { InfoBox } from '../../design-system/InfoBox'
import { useToast } from '../../design-system/toast-context'
import { formatBytes } from '../lesson-format'

/** A URL de download vale 15 minutos; com menos de 10 segundos de folga, pede outra. */
function isExpiring(expiresAt: string): boolean {
  return new Date(expiresAt).getTime() - Date.now() < 10_000
}

/**
 * Lista de materiais da aula com "Baixar" (spec 05 §5.5.2). A URL vale 15 minutos: vencida, pede o
 * detalhe de novo antes de abrir. Com `canManage`, anexa (um arquivo por vez, §8) e remove.
 */
export function LessonMaterials({
  details,
  canManage,
  onChanged,
}: {
  details: LessonDetails
  canManage: boolean
  onChanged(): void
}) {
  const toast = useToast()
  const [file, setFile] = useState<File | null>(null)
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const uploadKey = useIdempotencyKey()
  const attachKey = useIdempotencyKey()
  const [removeTarget, setRemoveTarget] = useState<{ material: LessonMaterial; key: string } | null>(null)
  const editable = canManage && details.status !== 'CANCELED'

  const download = async (material: LessonMaterial) => {
    if (!isExpiring(material.expiresAt)) {
      window.open(material.downloadUrl, '_blank', 'noopener,noreferrer')
      return
    }
    // Abre a aba já no clique (senão o navegador bloqueia) e só depois pede a URL nova.
    const tab = window.open('', '_blank')
    if (tab) tab.opener = null
    try {
      const fresh = await getLessonDetails(details.lessonId)
      const url = fresh.materials.find((m) => m.fileId === material.fileId)?.downloadUrl
      if (!url) throw new Error('Material não encontrado.')
      if (tab) tab.location.href = url
      else window.open(url, '_blank', 'noopener,noreferrer')
    } catch (caught) {
      tab?.close()
      toast.show(caught instanceof ApiError ? caught.message : 'Não foi possível abrir o arquivo.', 'danger')
    }
  }

  const upload = async () => {
    if (!file) return
    setUploading(true)
    setUploadError(null)
    try {
      const fingerprint = { lessonId: details.lessonId, name: file.name, size: file.size, modified: file.lastModified }
      const fileId = await uploadFileForPurpose(file, 'LESSON_MATERIAL', uploadKey.keyFor(fingerprint))
      await consumeUploadedFile(file, fileId, (id) =>
        attachLessonMaterial(details.lessonId, id, attachKey.keyFor({ lessonId: details.lessonId, fileId: id })),
      )
      uploadKey.reset()
      attachKey.reset()
      setFile(null)
      toast.show('Material anexado à aula.')
      onChanged()
    } catch (caught) {
      setUploadError(caught instanceof Error ? caught.message : 'Não foi possível anexar o material.')
    } finally {
      setUploading(false)
    }
  }

  return (
    <section className="flex flex-col gap-3" aria-label="Materiais da aula">
      <p className="text-body font-semibold">Materiais</p>
      {details.materials.length === 0 ? (
        <p className="text-body text-text-muted">Nenhum material anexado.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-card border border-border">
          {details.materials.map((m) => (
            <li key={m.fileId} className="flex items-center gap-3 px-4 py-3">
              <FileText size={18} aria-hidden="true" className="shrink-0 text-icon" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{m.fileName}</p>
                <p className="text-caption text-text-muted">
                  {m.contentType} • {formatBytes(m.sizeBytes)}
                </p>
              </div>
              <Button variant="secondary" icon={<Download size={16} aria-hidden="true" />} onClick={() => void download(m)}>
                Baixar
              </Button>
              {editable && (
                <IconButton label={`Remover ${m.fileName}`} tone="danger" onClick={() => setRemoveTarget({ material: m, key: newIdempotencyKey() })}>
                  <Trash2 size={18} aria-hidden="true" />
                </IconButton>
              )}
            </li>
          ))}
        </ul>
      )}
      {editable && (
        <div className="flex flex-col gap-3">
          <FileUpload
            label="Anexar material"
            hint="Um arquivo por vez."
            file={file}
            disabled={uploading}
            onFileChange={(f) => {
              setFile(f)
              setUploadError(null)
            }}
          />
          {uploadError && <InfoBox tone="danger" role="alert">{uploadError}</InfoBox>}
          <div className="flex justify-end">
            <Button onClick={() => void upload()} disabled={!file} loading={uploading}>
              Anexar
            </Button>
          </div>
        </div>
      )}
      <ConfirmDialog
        open={removeTarget !== null}
        title="Remover material"
        description={`"${removeTarget?.material.fileName ?? ''}" deixa de aparecer para os alunos.`}
        confirmLabel="Remover"
        tone="danger"
        onClose={() => setRemoveTarget(null)}
        onConfirm={async () => {
          if (!removeTarget) return
          await removeLessonMaterial(details.lessonId, removeTarget.material.fileId, removeTarget.key)
          toast.show('Material removido.')
          setRemoveTarget(null)
          onChanged()
        }}
      />
    </section>
  )
}
