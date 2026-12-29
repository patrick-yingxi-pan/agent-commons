import { useState } from 'react'
import { Plus } from 'lucide-react'
import { collectionEmptyCopy } from '../../lib/collectionEmpty'
import { DOOR_CLASS } from '../../lib/textDoor'
import * as cardDoor from '../../lib/cardDoor'
import { PageActionButton } from '../PageActionButton'
import { AtomicResourcePage, CompositePageControls, CompositeResourcePage, MainCollectionTemplate, ResourcePageHeader as PageHeader, ResourcePageSection as FoldSection, ResourceUnavailablePage as UnavailableResourcePage } from '../ResourcePage'
import { SectionFilterMenu } from '../SectionFilterMenu'
import type { NavLocation } from '../../lib/nav'
import { useSectionFilter } from '../../lib/useSectionFilter'
import { listArtifacts } from '../../lib/sectionLists'
import { collectionProjectionItems, structuralCollectionProjection } from '../../lib/collectionProjection'
import { artifactCollectionSections, ARTIFACT_TRASH_SECTION } from '../../lib/collectionSections'
import { relativeTime } from '../../lib/relativeTime'
import type { ArtifactItem } from '../../../contract/cowork.ts'
import { useArtifacts, useRelationGraph, useSchedules, useSessions } from '../../api/hooks.ts'
import { resolveResourceUnavailable, retryResourceQueries } from '../../api/resourceRead.ts'
import { keys } from '../../api/keys.ts'
import { ArtifactDetailPage, KIND_ICON, KIND_LABEL } from '../artifactPreview'
import { artifactHistoryRevision } from '../../lib/artifactHistoryLocation.ts'
import { parseArtifactSearchTarget } from '../../../contract/artifactSearch.ts'
import { heldArtifactCreation } from '../../controller/artifactCreationMutations'
import { InlineOperationStatus } from '../InlineOperationStatus'
import { useTrashedArtifacts } from '../../api/artifactLifecycle'
import { heldArtifactLifecycle, heldArtifactLifecycles, useArtifactLifecycleStatus } from '../../controller/artifactLifecycleMutations'
import { heldArtifactPermanentDeletionRow, useArtifactPermanentDeletionRows } from '../../controller/artifactPermanentDeletionProjection.ts'
import { artifactTrashProjection } from '../../lib/artifactTrashProjection'
import { DeferredNewArtifactDialog as NewArtifactDialog } from '../DeferredNewArtifactDialog.tsx'
import { artifactMetaIsSpecific } from '../../lib/artifactMeta'
import { artifactSourceSessionId } from '../../lib/artifactSource'
import { useRelations } from '../../controller/useRelations'
import { SearchBox, useRecordView } from './sectionShared.tsx'

/* ─────────────────────────── Artifacts ─────────────────────────── */


/** The Artifacts index. Its kind facet is chosen through the mirrored Filter &
 *  sort control (UI-19/UI-37 — the facet ids ARE the ArtifactKind values), never a second in-page
 *  grammar; the rail preserves the same project section before each artifact.
 *
 *  The open artifact is a PLACE (`/artifacts/:id`): its surface used to be local
 *  state with no address, so it could be reached but never linked, restored, or
 *  highlighted in the rail. It is now the pane's standard detail page, like a
 *  saved context — opened and left through the pane nav bridge, never a popup. */
function ArtifactsSection({
  collectionSectionId,
  artifactId,
  artifactRevision,
  artifactMatch,
  onBack,
  onOpenArtifactTrash,
  backTo,
  onOpenSession,
}: {
  collectionSectionId: string | null
  artifactId: string | null
  artifactRevision: string | null
  artifactMatch: string | null
  onBack: () => void
  onOpenArtifactTrash?: () => void
  backTo: NavLocation | null
  onOpenSession: (id: string) => void
}) {
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(() => heldArtifactCreation() !== null)
  const [filter] = useSectionFilter('artifacts')
  const rel = useRelations()
  const artifactsQ = useArtifacts()
  const trashQ = useTrashedArtifacts()
  useArtifactLifecycleStatus()
  const heldDeletionRows = useArtifactPermanentDeletionRows()
  const artifactRelationsQ = useRelationGraph()
  const sourceSchedules = useSchedules().data ?? []
  const library = artifactTrashProjection(rel.allArtifacts(), trashQ.data ?? [], [
    ...heldArtifactLifecycles().map(held => held.artifact),
    ...heldDeletionRows,
  ])
  const artifacts = library.active
  const projects = rel.allProjects()
  const sessions = useSessions().data ?? []

  const needle = query.trim().toLowerCase()
  // The SAME list the rail's artifact children show, through the same function
  // (type facet + order), narrowed by this page's own search.
  const matches = listArtifacts(artifacts, filter).filter(
    (a) =>
      needle === '' ||
      a.name.toLowerCase().includes(needle) ||
      (a.excerpt ?? '').toLowerCase().includes(needle) ||
      a.source.toLowerCase().includes(needle),
  )

  // The grouping is shared with the rail: project section → artifact. The
  // unfiltered registry resolves a selected section even if a transient search
  // currently leaves it empty; the visible list supplies that section's rows.
  const trashMatches = listArtifacts(library.trashed, filter).filter(a => !needle || `${a.name} ${a.excerpt ?? ''} ${a.source}`.toLowerCase().includes(needle))
  const allGroups = artifactCollectionSections(artifacts, projects, rel.artifactProjectId, library.trashed)
  const groups = artifactCollectionSections(matches, projects, rel.artifactProjectId, trashMatches)
  const selectedMeta = collectionSectionId
    ? allGroups.find((group) => group.id === collectionSectionId) ?? null
    : null
  const selectedGroup = selectedMeta
    ? groups.find((group) => group.id === selectedMeta.id) ?? { ...selectedMeta, items: [] }
    : null
  const shownGroups = selectedGroup ? [selectedGroup] : groups

  // An id the registry doesn't know (a stale link, a deleted artifact) degrades
  // to the plain index — the same graceful read every detail page gives.
  const openArtifact = artifactId ? (heldArtifactLifecycle(artifactId)?.artifact ?? heldArtifactPermanentDeletionRow(artifactId) ?? artifacts.find((a) => a.id === artifactId) ?? library.trashed.find(a => a.id === artifactId) ?? null) : null
  const inTrash = openArtifact ? (openArtifact.lifecycleRevision ?? 0) % 2 === 1 : false
  // The open artifact IS this section's detail page now, so it records a view
  // like every other one (only when it actually resolved).
  useRecordView('artifact', !inTrash && !heldArtifactLifecycle(artifactId ?? '') ? openArtifact?.id : undefined)

  // Assign an artifact to a project (or unfile it, projectId null) — re-files via
  // the relation graph, re-grouping the index live for every client. Only
  // acknowledged, server-minted artifacts ever enter this list.
  const assignProject = (artifact: ArtifactItem, projectId: string | null) => {
    const project = projectId ? projects.find((p) => p.id === projectId) : undefined
    rel.applyOp({
      kind: 'refile-artifact',
      artifactId: artifact.id,
      artifactName: artifact.name,
      projectId: project?.id ?? null,
      projectName: project?.name ?? '',
    })
  }

  if (openArtifact) {
    const sourceSessionId = artifactSourceSessionId(openArtifact, sessions, sourceSchedules)
    return (
      <AtomicResourcePage>
        <ArtifactDetailPage
          // Current and exact saved revisions are separate page identities;
          // per-page selection cannot leak across artifacts or revision URLs.
          key={`${openArtifact.id}:${artifactRevision ?? 'current'}:${artifactMatch ?? ''}`}
          artifact={openArtifact}
          addressedRevision={artifactHistoryRevision(artifactRevision)}
          searchTarget={parseArtifactSearchTarget(artifactMatch)}
          onViewCurrent={() => rel.navigate('artifacts', openArtifact.id)}
          inTrash={inTrash}
          filingHeld={rel.mutation.pendingKeys.length > 0}
          projects={projects}
          currentProjectId={rel.artifactProjectId(openArtifact)}
          own={openArtifact.own !== false}
          onAssignProject={openArtifact.own !== false ? (projectId) => assignProject(openArtifact, projectId) : undefined}
          onOpenSource={sourceSessionId ? () => onOpenSession(sourceSessionId) : undefined}
          onBack={onBack}
          onDeleted={onOpenArtifactTrash ?? onBack}
          backTo={backTo}
          Section={FoldSection}
        />
      </AtomicResourcePage>
    )
  }
  if (artifactId) {
    return (
      <UnavailableResourcePage
        title="Artifact"
        state={resolveResourceUnavailable([artifactsQ, artifactRelationsQ, trashQ])}
        message="This artifact isn’t visible from this account (or no longer exists)."
        backTo={backTo ?? { kind: 'section', section: 'artifacts', projectId: null, scheduleId: null }}
        onBack={onBack}
        onRetry={() => retryResourceQueries([keys.artifacts, keys.relations, keys.artifactTrash])}
      />
    )
  }

  const projection = structuralCollectionProjection({
    section: 'artifacts',
    fallbackLabel: 'Artifacts',
    empty: collectionEmptyCopy('artifacts', artifacts.length),
    itemNoun: 'artifact',
    groups: shownGroups.map((group) => ({
      key: group.id,
      label: group.label,
      keepEmpty: selectedGroup?.id === group.id || group.id === ARTIFACT_TRASH_SECTION.id,
      startFolded: !selectedGroup && group.id === ARTIFACT_TRASH_SECTION.id && group.items.length === 0,
      empty: group.id === ARTIFACT_TRASH_SECTION.id ? trashQ.status === 'error' ? 'Couldn’t load Trash.' : trashQ.data === undefined ? 'Loading Trash…' : library.trashed.length ? 'No matching artifacts in Trash.' : 'Trash is empty.' : 'No artifacts in this section.',
      items: collectionProjectionItems(
        group.items,
        (artifact) => artifact.id,
        (artifact) => artifact.name,
      ),
    })),
  })

  return (
    <CompositeResourcePage section="artifacts" sectionPage={selectedGroup !== null}>
      <PageHeader title="Artifacts" subtitle={selectedGroup?.label}>
        <PageActionButton
          icon={<Plus size={15} />}
          onClick={() => setCreating(true)}
          mirrorsRailFor="artifacts"
          onRailInvoke={() => setCreating(true)}
        >
          New artifact
        </PageActionButton>
      </PageHeader>
      <CompositePageControls
        section="artifacts"
        filter={<SectionFilterMenu section="artifacts" placement="page" />}
        search={<SearchBox inline value={query} onChange={setQuery} placeholder="Search artifacts…" mirrorsRailFor="artifacts" />}
      />
      {trashQ.status === 'error' && <InlineOperationStatus tone="alert" message="Couldn’t refresh Trash. Previously loaded items may be out of date." action={{ label: 'Retry', onClick: () => retryResourceQueries([keys.artifactTrash]) }} />}
      {collectionSectionId === ARTIFACT_TRASH_SECTION.id && <p className="mb-3 text-[12px] text-ink-soft">Artifacts in Trash are hidden from shared readers. Restore an artifact to make it available again with its current sharing settings.</p>}
      {artifactsQ.status === 'success' && !selectedGroup && !needle && artifacts.length === 0 && (
        <div className="mb-6 rounded-lg border border-line bg-panel/40 px-5 py-8 text-center">
          <p className="text-[13px] font-medium text-ink">No artifacts yet</p>
          <p className="mt-1 text-[12px] text-ink-faint">
            Create a document, spreadsheet, or slide deck to author and share across projects.
          </p>
        </div>
      )}

      <MainCollectionTemplate
        projection={projection}
        renderItem={(item) => (
          <ArtifactPreviewRow
            artifact={item.value}
            source={rel.artifactSourceFor(item.value.id)}
            onOpen={() => rel.navigate('artifacts', item.value.id)}
          />
        )}
      />

      {creating && (
        <NewArtifactDialog
          projects={projects}
          onCreated={(id) => {
            setCreating(false)
            rel.navigate('artifacts', id)
          }}
          onClose={() => setCreating(false)}
        />
      )}
    </CompositeResourcePage>
  )
}

/** One artifact's INDEX preview. Every kind uses this same information shape:
 * identity, synopsis, provenance, and recency. The artifact's kind still has a
 * recognizable icon; it does not redraw the list row into a tiny document,
 * email, image, slide, or sheet. Rich content belongs to the canonical page. */
function ArtifactPreviewRow({
  artifact,
  source,
  onOpen,
}: {
  artifact: ArtifactItem
  source?: string
  onOpen: () => void
}) {
  const Icon = KIND_ICON[artifact.kind]
  const recovery = heldArtifactPermanentDeletionRow(artifact.id) ? 'Permanent deletion awaiting confirmation' : heldArtifactLifecycle(artifact.id) ? 'Waiting for confirmation' : (artifact.lifecycleRevision ?? 0) % 2 === 1 ? 'In Trash' : null
  const preview = recovery ?? (artifact.excerpt?.trim() || 'No preview available.')
  const specificMeta = artifactMetaIsSpecific(artifact.meta, KIND_LABEL[artifact.kind])
  return (
    // The row is the mouse target, its NAME the named keyboard door (UI-17).
    // Nested metadata stays descriptive rather than becoming extra controls.
    <div
      data-artifact-preview-row={artifact.kind}
      onClick={cardDoor.cardDoorClick(onOpen)}
      className={`flex items-start gap-3 py-3 ${cardDoor.ROW_DOOR_CLASS}`}
    >
      <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-panel-2 text-cap-workspace">
        <Icon size={16} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <button
            onClick={onOpen}
            className={`min-w-0 truncate text-left text-[13px] text-ink ${DOOR_CLASS}`}
          >
            {artifact.name}
          </button>
          <span className="shrink-0 text-[11px] text-ink-faint">{KIND_LABEL[artifact.kind]}</span>
        </div>
        <p
          data-artifact-preview-copy
          className={`mt-1 line-clamp-2 text-[12px] leading-relaxed ${artifact.excerpt?.trim() ? 'text-ink-soft' : 'text-ink-faint'}`}
        >
          {preview}
        </p>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-ink-faint">
          {specificMeta && <span className="text-ink-soft">{artifact.meta}</span>}
          {specificMeta && <span aria-hidden="true">·</span>}
          <span>{artifact.source === 'Created here' ? artifact.source : `From ${artifact.source}`}</span>
          {source && (
            <>
              <span aria-hidden="true">·</span>
              <span>Context {source}</span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span>{`Edited ${relativeTime(artifact.editedAt)}`}</span>
        </div>
      </div>
    </div>
  )
}

export { ArtifactsSection }
