import { Hammer } from 'lucide-react'
import { PageHeader } from '../../design-system/PageHeader'
import { InfoBox } from '../../design-system/InfoBox'

/** Telas de outros recortes (fora de IAM): a rota e o menu já existem, o conteúdo vem depois. */
export function PlaceholderPage({ title }: { title: string }) {
  return (
    <>
      <PageHeader title={title} />
      <InfoBox title="Em construção">
        <span className="inline-flex items-center gap-2">
          <Hammer size={16} aria-hidden="true" />
          Esta tela entra num próximo recorte.
        </span>
      </InfoBox>
    </>
  )
}
