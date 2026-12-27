import type { ComponentType } from 'react'
import { discussionTitle } from '../../contract/social.ts'
import { useBridges, useMyDiscussions, useProviders } from '../api'
import { bridgeCollectionSections, modelCollectionSections } from '../lib/collectionSections'
import type { RailFoldSignal } from '../lib/railSplit'
import { listBridges, listDiscussions, listProviders } from '../lib/sectionLists'
import { useSectionFilter } from '../lib/useSectionFilter'
import type {
  CollectionSectionRowsProps,
  InstanceChildProps,
  InstanceRowsProps,
} from './SectionTreeChildren.tsx'

export function InfraProviderChildren({
  renderRows: Rows,
  foldSignal,
  ...props
}: InstanceChildProps & {
  foldSignal?: RailFoldSignal | null
  renderRows: ComponentType<CollectionSectionRowsProps>
}) {
  const [filter] = useSectionFilter('models')
  const rows = listProviders(useProviders().data ?? [], filter)
  const groups = modelCollectionSections(rows).map((group) => ({
    ...group,
    items: group.items.map((provider) => ({
      id: provider.id,
      label: provider.label,
      seed: { providerId: provider.id },
    })),
  }))
  return (
    <Rows
      section="models"
      groups={groups}
      empty="No providers here yet."
      foldSignal={foldSignal}
      {...props}
    />
  )
}

export function InfraBridgeChildren({
  renderRows: Rows,
  foldSignal,
  ...props
}: InstanceChildProps & {
  foldSignal?: RailFoldSignal | null
  renderRows: ComponentType<CollectionSectionRowsProps>
}) {
  const [filter] = useSectionFilter('bridges')
  const rows = listBridges(useBridges().data ?? [], filter)
  const groups = bridgeCollectionSections(rows).map((group) => ({
    ...group,
    items: group.items.map((bridge) => ({
      id: bridge.id,
      label: bridge.label,
      seed: { bridgeId: bridge.id },
    })),
  }))
  return (
    <Rows
      section="bridges"
      groups={groups}
      empty="No bridges here yet."
      foldSignal={foldSignal}
      {...props}
    />
  )
}

export function InfraDiscussionChildren({
  renderRows: Rows,
  ...props
}: InstanceChildProps & {
  renderRows: ComponentType<InstanceRowsProps>
}) {
  const [filter] = useSectionFilter('discussions')
  const rows = listDiscussions(useMyDiscussions().data ?? [], filter)
  return (
    <Rows
      section="discussions"
      rows={rows.map((d) => ({ id: d.id, label: discussionTitle(d.posts[0]?.body, 60) }))}
      empty="No threads here yet."
      {...props}
    />
  )
}
