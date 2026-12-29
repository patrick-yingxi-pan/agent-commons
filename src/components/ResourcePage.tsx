import {
  Fragment,
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useState,
  type HTMLAttributes,
  type ReactNode,
} from 'react'
import { ChevronDown, ChevronsDown, ChevronsUp } from 'lucide-react'
import { BackButton, PageBackContext } from './BackButton'
import { ROW_DOOR_CLASS, cardDoorClick } from '../lib/cardDoor'
import { FOLD_HEADER_CLASS, SECTION_BODY_CLASS, SECTION_GAP, SECTION_RULE_SPACE } from '../lib/foldHeader'
import { SECTION_REVEAL, SECTION_REVEAL_GROUP } from '../lib/hoverReveal'
import { INLINE_ACTION_CLASS } from '../lib/inlineAction'
import { LEDGER_LIST_CLASS, LEDGER_ROW_CLASS, LEDGER_RULE_CLASS } from '../lib/ledger'
import { PAGE_HEADER_CLASS, PAGE_TITLE_CLASS } from '../lib/pageHeader'
import { DOOR_CLASS } from '../lib/textDoor'
import { SOLID_BUTTON_CLASS } from '../lib/button'
import { useSectionFold } from '../lib/useSectionFold'
import type { ResourceUnavailableState } from '../api/resourceRead'
import type { SectionId } from '../types'
import { Spinner } from './Spinner'
import { useFocusedCompositeFold, usePublishFocusedCompositeFold } from '../lib/useCompositeFeatures'
import type { NavLocation } from '../lib/nav'
import {
  collectionProjectionCount,
  type CollectionProjection,
  type CollectionProjectionGroup,
  type CollectionProjectionItem,
} from '../lib/collectionProjection'

/** The two main-page templates are semantic specializations of this one frame.
 *
 * The shared frame owns resource identity and its DOM review handle. Reading
 * pages also inherit the container query, reading width and responsive inset;
 * an atomic conversation selects the workspace layout because its independently
 * scrolling transcript and fixed composer are real behavior, not another visual
 * representation of a reading page. `CompositeResourcePage` additionally opens
 * structural-section scope; `AtomicResourcePage` deliberately does not.
 */
function ResourcePageFrame({
  nature,
  layout = 'reading',
  children,
  className = '',
  ...rootProps
}: {
  nature: 'atomic' | 'composite'
  layout?: 'reading' | 'workspace'
  children: ReactNode
} & Omit<HTMLAttributes<HTMLDivElement>, 'children'>) {
  if (layout === 'workspace') {
    return (
      <div
        {...rootProps}
        data-resource-page
        data-resource-nature={nature}
        data-resource-layout="workspace"
        className={`flex min-h-0 min-w-0 flex-1 flex-col ${className}`}
      >
        {children}
      </div>
    )
  }

  return (
    <div
      {...rootProps}
      data-resource-page
      data-resource-nature={nature}
      data-resource-layout="reading"
      className={`flex-1 overflow-y-auto @container ${className}`}
    >
      <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-8 sm:py-8">{children}</div>
    </div>
  )
}

type FoldEntry = {
  id: string
  title: string
  folded: boolean
  setFolded: (next: boolean) => void
}
type FoldRegistry = {
  register: (entry: FoldEntry) => () => void
  update: (id: string, folded: boolean) => void
}

const FoldScopeContext = createContext<FoldRegistry | null>(null)
const FoldEntriesContext = createContext<readonly FoldEntry[]>([])
const CompositeSectionPageContext = createContext(false)
const CompositeProjectionContext = createContext<SectionId | null>(null)

/** A branch page in the account-resource forest.
 *
 * Its sections self-register so the overview's fold controls enumerate what
 * actually rendered (including viewer-relative visibility) rather than a second
 * hand-maintained list. `sectionPage` is the addressable projection of one
 * structural child; that section is forced open because navigation already
 * performed the disclosure.
 */
export function CompositeResourcePage({
  children,
  section,
  sectionPage = false,
  projectSections = true,
}: {
  children: ReactNode
  section: SectionId
  sectionPage?: boolean
  /** False when this composite root contains only information regions rather
   * than rail-projected structure (Customize is the standing example). */
  projectSections?: boolean
}) {
  const [entries, setEntries] = useState<FoldEntry[]>([])
  const register = useCallback<FoldRegistry['register']>((entry) => {
    setEntries((current) =>
      current.some((candidate) => candidate.id === entry.id) ? current : [...current, entry],
    )
    return () => setEntries((current) => current.filter((candidate) => candidate.id !== entry.id))
  }, [])
  const update = useCallback<FoldRegistry['update']>((id, folded) => {
    setEntries((current) => {
      const held = current.find((entry) => entry.id === id)
      if (!held || held.folded === folded) return current
      return current.map((entry) => entry.id === id ? { ...entry, folded } : entry)
    })
  }, [])
  const registry = useMemo(() => ({ register, update }), [register, update])

  return (
    <ResourcePageFrame nature="composite">
      <FoldEntriesContext.Provider value={entries}>
        <FoldScopeContext.Provider value={registry}>
          <CompositeProjectionContext.Provider value={projectSections ? section : null}>
            <CompositeSectionPageContext.Provider value={sectionPage}>
              {children}
            </CompositeSectionPageContext.Provider>
          </CompositeProjectionContext.Provider>
        </FoldScopeContext.Provider>
      </FoldEntriesContext.Provider>
    </ResourcePageFrame>
  )
}

/** A leaf page in the account-resource forest.
 *
 * The template standardizes navigation, resource identity and heading grammar
 * without prescribing the payload's form. An atomic lifecycle may be a
 * timeline; an artifact may be a document; a connector may expose settings; a
 * session may use the workspace layout for its transcript and fixed composer.
 * Information regions may still use `ResourcePageSection`, but they are facets
 * of this one resource and do not register as structural navigation children.
 */
export function AtomicResourcePage({
  children,
  layout = 'reading',
  ...frameProps
}: {
  children: ReactNode
  layout?: 'reading' | 'workspace'
} & Omit<HTMLAttributes<HTMLDivElement>, 'children'>) {
  return (
    <ResourcePageFrame nature="atomic" layout={layout} {...frameProps}>
      {children}
    </ResourcePageFrame>
  )
}

/** The canonical face of an addressed resource while its registry is pending or
 *  after it resolves absent. A detail URL must never fall through to the
 *  collection renderer: that leaves the address naming one page while the body
 *  shows another (and once produced a Projects index with “Back to Projects” at
 *  `/projects/missing`). Hidden and missing share the same final face so the UI
 *  preserves the server's existence-hiding wall. */
export function ResourceUnavailablePage({
  title,
  state,
  message,
  backTo,
  onBack,
  onRetry,
}: {
  title: string
  state: ResourceUnavailableState
  message: string
  backTo: NavLocation | null
  onBack: () => void
  onRetry: () => void
}) {
  return (
    <AtomicResourcePage data-resource-unavailable={state}>
      <header className={PAGE_HEADER_CLASS}>
        <div className="flex min-w-0 items-start gap-1">
          <BackButton to={backTo} onBack={onBack} />
          <h1 className={PAGE_TITLE_CLASS}>{title}</h1>
        </div>
      </header>
      <ResourcePageEmpty>
        {state === 'loading' ? (
          <div role="status" aria-live="polite" aria-atomic="true" className="inline-flex items-center gap-2">
            <Spinner size={13} />
            Loading {title.toLowerCase()}…
          </div>
        ) : state === 'error' ? (
          <div role="alert">
            <p className="font-medium text-ink">Couldn’t load this page</p>
            <p className="mt-1 text-[12px] leading-relaxed text-ink-faint">
              Check your connection, then try again.
            </p>
            <button
              type="button"
              onClick={onRetry}
              className={`mt-4 inline-flex items-center justify-center ${SOLID_BUTTON_CLASS} px-4 py-2 text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/35`}
            >
              Try again
            </button>
          </div>
        ) : (
          message
        )}
      </ResourcePageEmpty>
    </AtomicResourcePage>
  )
}

/** NarrowBar shows the section label. Hide a repeated heading only when it
 * really matches that label; a detail still needs its own visible identity. */
export const NarrowSectionTitle = createContext<string | null>(null)

/** The one page-title header for both templates. */
export function ResourcePageHeader({
  title,
  badge,
  subtitle,
  children,
}: {
  title: ReactNode
  badge?: ReactNode
  subtitle?: ReactNode
  children?: ReactNode
}) {
  const back = useContext(PageBackContext)
  const narrowBarTitle = useContext(NarrowSectionTitle)
  return (
    <header className={PAGE_HEADER_CLASS}>
      <div className="flex min-w-0 grow basis-64 items-start gap-1">
        {back && <BackButton to={back.to} onBack={back.onBack} />}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 [overflow-wrap:anywhere]">
            <h1 className={`${PAGE_TITLE_CLASS} ${title === narrowBarTitle ? 'max-sm:sr-only' : ''}`}>{title}</h1>
            {badge && <span>{badge}</span>}
          </div>
          {subtitle && <p className="mt-1.5 text-[13px] leading-relaxed text-ink-soft max-sm:mt-0">{subtitle}</p>}
        </div>
      </div>
      {children && <div className="ml-auto flex min-w-0 shrink-0 flex-wrap items-center gap-2.5">{children}</div>}
    </header>
  )
}

/** The hover-revealed verb cluster shared by a page header and a section. */
export function ResourcePageActions({ children }: { children: ReactNode }) {
  return <div className={`-my-1.5 flex shrink-0 items-center gap-0.5 ${SECTION_REVEAL}`}>{children}</div>
}

export type FoldAct = { act: () => void; title: string; name?: string }

/** The one Fold all · Unfold all button pair. Pages, discussions, and the rail
 * place the same controls in different flow wrappers without redrawing them. */
export function FoldPairButtons({ fold, unfold }: { fold?: FoldAct; unfold?: FoldAct }) {
  if (!fold && !unfold) return null
  return (
    <>
      {(
        [
          ['Fold all', ChevronsUp, fold],
          ['Unfold all', ChevronsDown, unfold],
        ] as const
      ).map(([text, Icon, action]) =>
        action ? (
          <button
            key={text}
            onClick={action.act}
            aria-label={action.name}
            title={action.title}
            className={INLINE_ACTION_CLASS}
          >
            <Icon size={12} className="shrink-0" />
            {text}
          </button>
        ) : null,
      )}
    </>
  )
}

/** Text-row placement for a thread whose host has no section-action cluster. */
export function FoldPairRow({ fold, unfold }: { fold?: FoldAct; unfold?: FoldAct }) {
  if (!fold && !unfold) return null
  return (
    <div className="mb-2 flex items-center justify-end gap-1">
      <FoldPairButtons fold={fold} unfold={unfold} />
    </div>
  )
}

/** The main-page projection of controls that naturally live with page content.
 *
 * `filter` is the same live control rendered on the rail row. Bulk disclosure
 * has moved to the shell's focus-aware Organize pane menu; this component still
 * discovers every rendered section (including local data-defined bands) and
 * publishes truthful availability from the page's one fold registry.
 */
export function CompositePageControls({
  section,
  filter,
  search,
}: {
  section: SectionId
  filter?: ReactNode
  search?: ReactNode
}) {
  const entries = useContext(FoldEntriesContext)
  const sectionPage = useContext(CompositeSectionPageContext)
  const foldable = sectionPage ? [] : entries.filter((entry) => !entry.folded)
  const unfoldable = sectionPage ? [] : entries.filter((entry) => entry.folded)
  useFocusedCompositeFold(
    section,
    (expanded) => entries.forEach((entry) => entry.setFolded(!expanded)),
    !sectionPage && entries.length > 0,
  )
  usePublishFocusedCompositeFold(
    section,
    foldable.length > 0,
    unfoldable.length > 0,
    !sectionPage && entries.length > 0,
  )
  if (!filter && !search) return null

  return (
    <div data-composite-page-controls className="mb-5 flex flex-wrap items-center gap-2">
      {search && <div className="min-w-0 flex-1 basis-52">{search}</div>}
      {filter && <div className={search ? 'shrink-0' : 'ml-auto shrink-0'}>{filter}</div>}
    </div>
  )
}

/** The complementary section primitive for both templates.
 *
 * In a composite template it registers as structural page anatomy. In an
 * atomic template it remains only a disclosure region within one leaf. That
 * contextual difference is what keeps ontology and visual layout separate.
 */
export function ResourcePageSection({
  title,
  projectionKey,
  actions,
  defaultFolded,
  initialFolded,
  heldOpen = false,
  reveal = false,
  persist = true,
  listPartition = false,
  summary,
  children,
}: {
  title: string
  projectionKey?: string
  actions?: ReactNode
  defaultFolded?: boolean
  /** Initial fold posture for non-persistent runtime collection bands. */
  initialFolded?: boolean
  /** A submitted child draft cannot be unmounted while its outcome is unknown. */
  heldOpen?: boolean
  /** Navigation reveals this mounted section without changing its global fold
   * preference. Explicit folding ends the reveal. Key the section by subject. */
  reveal?: boolean
  persist?: boolean
  /** A non-canonical view partition whose list capability is mirrored in the rail. */
  listPartition?: boolean
  summary: ReactNode
  children: ReactNode
}) {
  const [storedFolded, setStoredFolded] = useSectionFold(title, defaultFolded)
  const [localFolded, setLocalFolded] = useState((defaultFolded ?? initialFolded) === true)
  useEffect(() => {
    if (!persist && initialFolded !== undefined) setLocalFolded(initialFolded)
  }, [persist, initialFolded])
  const [revealed, setRevealed] = useState(reveal)
  useEffect(() => { if (reveal) setRevealed(true) }, [reveal])
  const folded = reveal || revealed ? false : persist ? storedFolded : localFolded
  const setFolded = useCallback((next: boolean) => {
    setRevealed(false)
    if (persist) setStoredFolded(next)
    else setLocalFolded(next)
  }, [persist, setStoredFolded])
  const sectionPage = useContext(CompositeSectionPageContext)
  const projection = useContext(CompositeProjectionContext)
  const effectiveFolded = sectionPage || heldOpen ? false : folded
  const register = useContext(FoldScopeContext)
  const foldId = useId()

  useEffect(
    () => register?.register({ id: foldId, title, folded, setFolded }),
    [register, foldId, title, setFolded],
  )
  useEffect(() => register?.update(foldId, folded), [register, foldId, folded])

  return (
    <section
      data-resource-page-section
      data-resource-section={title}
      data-collection-group-key={projectionKey}
      data-main-projection-entry={projection ? '' : undefined}
      data-main-list-partition={projection && listPartition ? '' : undefined}
      data-projection-entry-label={projection ? title : undefined}
      className={`${SECTION_REVEAL_GROUP} ${effectiveFolded ? SECTION_GAP.folded : SECTION_GAP.open}`}
    >
      <div
        data-theme-rule
        className={`flex items-center justify-between gap-2 ${LEDGER_RULE_CLASS} ${SECTION_RULE_SPACE.above} ${effectiveFolded ? '' : SECTION_RULE_SPACE.below}`}
      >
        <button
          onClick={() => !sectionPage && !heldOpen && setFolded(!effectiveFolded)}
          aria-expanded={!effectiveFolded}
          aria-disabled={sectionPage || heldOpen || undefined}
          className={`${FOLD_HEADER_CLASS} min-w-0 ${effectiveFolded ? 'flex-1' : ''}`}
        >
          <span
            data-section-title
            className="truncate text-[12px] font-semibold uppercase tracking-[0.1em] text-ink-soft"
          >
            {title}
          </span>
          <ChevronDown
            size={13}
            className={`shrink-0 text-ink-faint transition group-hover:text-ink-soft ${effectiveFolded ? '-rotate-90' : ''} ${sectionPage ? 'invisible' : ''}`}
          />
          {effectiveFolded && (
            <span className="min-w-0 flex-1 truncate text-left text-[12px] font-normal normal-case tracking-normal text-ink-faint">
              {summary}
            </span>
          )}
        </button>
        {actions && <ResourcePageActions>{actions}</ResourcePageActions>}
      </div>
      {effectiveFolded ? null : <div className={SECTION_BODY_CLASS}>{children}</div>}
    </section>
  )
}

/** A named but non-foldable collection partition. Sessions uses this when its
 * selected grouping has labels; the rail consumes the same groups through
 * `RailListPartition`. Keeping the static form beside the foldable form gives
 * the browser one complete enumeration handle for main-page list constructs. */
export function ResourcePageListPartition({
  title,
  projectionKey,
  children,
}: {
  title: string
  projectionKey?: string
  children: ReactNode
}) {
  const headingId = useId()
  const projection = useContext(CompositeProjectionContext)
  if (!title) return <>{children}</>
  return (
    <section
      data-main-projection-entry={projection ? '' : undefined}
      data-main-list-partition={projection ? '' : undefined}
      data-projection-entry-label={projection ? title : undefined}
      data-collection-group-key={projectionKey}
      aria-labelledby={headingId}
      className="mt-7 first:mt-0"
    >
      <h2
        id={headingId}
        data-resource-list-heading
        data-theme-rule
        className={`mb-3 pb-2 text-[12px] font-semibold uppercase tracking-[0.1em] text-ink-soft ${LEDGER_RULE_CLASS}`}
      >
        {title}
      </h2>
      <div className={SECTION_BODY_CLASS}>{children}</div>
    </section>
  )
}

/** The one collection-body template for a main page. The caller provides the
 * runtime projection plus resource-specific row content (and, rarely, content
 * for a standing resource-free group); this template owns list containment,
 * named-group presentation, disclosure, descriptions, empty answers, review
 * stamps, and muted posture. */
export function MainCollectionTemplate<T>({
  projection,
  renderItem,
  renderEmptyGroup,
}: {
  projection: CollectionProjection<T>
  renderItem: (
    item: CollectionProjectionItem<T>,
    group: CollectionProjectionGroup<T>,
  ) => ReactNode
  renderEmptyGroup?: (group: CollectionProjectionGroup<T>) => ReactNode
}) {
  const count = collectionProjectionCount(projection)
  const preservesEmptyGroup = projection.groups.some((group) => group.keepEmpty === true)
  if (count === 0 && !preservesEmptyGroup) {
    return (
      <div data-main-collection-template data-collection-projection={projection.section}>
        <ResourcePageEmpty>{projection.empty}</ResourcePageEmpty>
      </div>
    )
  }

  const body = (group: CollectionProjectionGroup<T>) => (
    <>
      {group.description && (
        <p className="mb-3 text-[12px] text-ink-faint">{group.description}</p>
      )}
      {group.items.length === 0 ? (
        renderEmptyGroup?.(group) ?? (
          <ResourcePageSectionEmpty>{group.empty ?? projection.empty}</ResourcePageSectionEmpty>
        )
      ) : (
        <ResourcePageList className={group.tone === 'muted' ? 'opacity-80' : ''}>
          {group.items.map((item) => (
            <Fragment key={item.key}>{renderItem(item, group)}</Fragment>
          ))}
        </ResourcePageList>
      )}
    </>
  )

  return (
    <div data-main-collection-template data-collection-projection={projection.section}>
      {projection.groups.map((group) => {
        if (group.presentation === 'flat') {
          return (
            <div key={group.key} data-collection-group-key={group.key} className={SECTION_BODY_CLASS}>
              {body(group)}
            </div>
          )
        }
        if (group.presentation === 'static') {
          return (
            <ResourcePageListPartition
              key={group.key}
              title={group.label}
              projectionKey={group.key}
            >
              {body(group)}
            </ResourcePageListPartition>
          )
        }
        return (
          <ResourcePageSection
            key={group.key}
            title={group.label}
            projectionKey={group.key}
            summary={group.summary}
            initialFolded={group.startFolded}
            persist={false}
            listPartition={group.role === 'partition'}
          >
            {body(group)}
          </ResourcePageSection>
        )
      })}
    </div>
  )
}

export function ResourcePageEmpty({ children }: { children: ReactNode }) {
  return <div className="py-16 text-center text-[13px] text-ink-faint">{children}</div>
}

/** A missing row inside a named section, aligned where that row would begin. */
export function ResourcePageSectionEmpty({ children }: { children: ReactNode }) {
  return <div className="py-1.5 text-[13px] text-ink-faint">{children}</div>
}

/** The one main-column list container, exported with the page grammar so a
 * section body cannot redraw the surrounding page's chrome. */
export function ResourcePageList({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div data-card-list className={`${LEDGER_LIST_CLASS} ${className}`}>
      {children}
    </div>
  )
}

/** The one synopsis-row projection for collection indexes.
 *
 * A row answers only three scan questions: what is it, what distinguishes it,
 * and what small state/count helps me choose it. Everything configuration-like
 * starts on the canonical resource page. The page template owns this vocabulary
 * because Projects, Agents, Models, directory entries, work queues, and run
 * ledgers are the same navigation problem even when their resource types differ.
 *
 * In narrow panes, project descriptions and bylines take their own line.
 * Other descriptors yield before identity or metadata. `trailing`
 * is reserved for row-local controls (edit/delete/review), whose own click is
 * spared by the shared card-door guard.
 */
export const ResourcePageSynopsisRow = forwardRef<
  HTMLDivElement,
  {
    title: ReactNode
    description?: ReactNode
    compactDescription?: boolean
    meta?: ReactNode
    prefix?: ReactNode
    trailing?: ReactNode
    onOpen?: () => void
    busy?: boolean
    className?: string
    titleClassName?: string
  }
>(function ResourcePageSynopsisRow(
  { title, description, compactDescription = false, meta, prefix, trailing, onOpen, busy = false, className = '', titleClassName = 'text-ink' },
  ref,
) {
  const titleClass = `min-w-0 flex-1 truncate text-left text-[13px] ${
    compactDescription ? '' : '@lg:max-w-[55%] @lg:flex-none'
  } ${
    onOpen ? `hover:text-co ${DOOR_CLASS}` : 'font-medium'
  } ${titleClassName}`
  const descriptionLayout = compactDescription
    ? 'order-last basis-full line-clamp-2 [overflow-wrap:anywhere]'
    : 'hidden flex-1 truncate @lg:block'
  return (
    <div
      ref={ref}
      data-resource-synopsis-row
      aria-busy={busy}
      onClick={onOpen ? cardDoorClick(onOpen) : undefined}
      className={`${LEDGER_ROW_CLASS} group min-w-0 @container ${compactDescription ? 'flex-wrap gap-y-1' : ''} ${onOpen ? ROW_DOOR_CLASS : ''} ${className}`}
    >
      {prefix}
      {onOpen ? (
        <button onClick={onOpen} className={titleClass}>{title}</button>
      ) : (
        <span className={titleClass}>{title}</span>
      )}
      {description !== undefined && (
        <span className={`min-w-0 text-[12px] text-ink-soft ${descriptionLayout}`}>{description}</span>
      )}
      {meta !== undefined && (
        <span className="ml-auto max-w-[38%] shrink-0 truncate text-right tabular-nums text-[11px] text-ink-faint">{meta}</span>
      )}
      {trailing}
    </div>
  )
})
