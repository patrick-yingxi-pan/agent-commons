/** ── An independent conversation in a pane (universal split Phases 3+5) ──────
 *  The SAME fully-fledged ConversationView every host mounts — two panes on
 *  one session are two views in sync with the same keyed model (the store
 *  dedupes by key; the server's one-live-turn-per-session slot is the
 *  concurrency wall). This component is only the pane's WIRING: the
 *  per-session command adapter — send/stop/retry through the store, attach /
 *  remove through the shared funnels (useSessionContextCommands, the draft
 *  funnel), escalation approval through useSessionEscalation — never a
 *  parallel implementation. */
import { useCallback, useMemo, useRef, useState } from 'react'
import { SessionTitleBar, type PaneHeaderActions } from './SessionTitleBar'
import { ConversationView } from './ConversationView'
import { DeferredConversationSearch } from './DeferredConversationSearch'
import { DeferredConversationDownload } from './DeferredConversationDownload'
import { EmptyState } from './EmptyState'
import { AtomicResourcePage } from './ResourcePage'
import type { MainPaneNav, PaneBackOut } from './MainSplit'
import { navLocationOfLoc } from '../lib/paneHistory'
import { useSessions, useSchedules, useProviders, useAgents, keys, peek } from '../api'
import { runSessionId } from '../../contract/ids.ts'
import { pickedProvider, type ModelPick } from '../lib/models'
import { providerModelSelection } from '../../contract/providers.ts'
import { conversationModelPick, type ConversationBinding } from '../lib/conversationBinding'
import { DEFAULT_PROVIDER_ID } from '../../contract/index.ts'
import { useModelPreferences } from '../controller/modelPreferences'
import { conversations } from '../controller/conversationStore'
import { usePaneConversation } from '../controller/usePaneConversation'
import { useSessionContextCommands } from '../controller/useSessionContextCommands'
import { enqueueSessionMetadataMutation } from '../controller/sessionMetadataMutations'
import { dismissContextMutation, retryContextMutation } from '../controller/contextMutations'
import { useSessionEscalation } from '../controller/useSessionEscalation'
import { useRelations } from '../controller/useRelations'
import { draft } from '../controller/draftController'
import { DRAFT_ID, approvalView } from '../data/liveSession'
import type { Session } from '../types'
import { modelSetupRequired } from '../lib/modelExecution'

export function ConversationPane({
  sessionId,
  nav,
  backOut,
  paneActions,
}: {
  sessionId: string
  nav: MainPaneNav
  /** The carried back stack's top (ADAPT-18) — non-null when this
   *  conversation was opened from a PAGE (a session row, a run row): the
   *  title bar leads with the back control naming that origin. */
  backOut?: PaneBackOut
  paneActions?: PaneHeaderActions
}) {
  const conv = usePaneConversation(sessionId)
  // The LIVE row — with the loadSession-cache fallback for rows the list
  // doesn't carry (run sessions): title, routine breadcrumb, compact, and the
  // writable model pick all resolve for them too.
  const listRow = (useSessions().data ?? []).find((s) => s.id === sessionId)
  const cachedRow = peek<Session>(keys.session(sessionId))
  const row =
    listRow && cachedRow
      ? {
          ...cachedRow,
          ...listRow,
          forkedFrom: listRow.forkedFrom ?? cachedRow.forkedFrom,
        }
      : (listRow ?? cachedRow)
  const isDraft = sessionId === DRAFT_ID
  const [tool, setTool] = useState<{ sessionId: string; kind: 'search' | 'download' } | null>(null)
  const canControlTurn = isDraft || row?.own === true
  const providersQ = useProviders()
  const providers = providersQ.data ?? []
  const { preferences } = useModelPreferences()
  const relations = useRelations()
  const needsModelSetup = isDraft && providersQ.data !== undefined && modelSetupRequired(providersQ.data)

  // A run session's row isn't in the sessions list, and on its FIRST visit it
  // isn't in the loadSession cache either — but its ROUTINE identity already
  // sits in the live schedules registry (the run-history click-down that
  // navigated here read it). Deriving `scheduledRunOf` from that registry
  // keeps the title, breadcrumb, and run switcher mounted across a run switch
  // instead of blinking out until the server row resolves (UI-12: read the
  // live source).
  const schedules = useSchedules().data ?? []
  const runOfFallback = useMemo(() => {
    if (row) return undefined
    for (const t of schedules) {
      if (t.runs.some((r) => runSessionId(t.id, r.id) === sessionId)) return { taskId: t.id, taskName: t.name }
    }
    return undefined
  }, [row, schedules, sessionId])

  // A single draft binding survives pane remounts and is shared across splits.
  // Explicit New session/account disposal resets it with the conversation.
  const agents = useAgents().data ?? []
  const draftPick: ConversationBinding = conv.draftBinding ?? {
    providerId: preferences.providerId,
    modelId: preferences.modelId,
  }
  const draftPickRef = useRef(draftPick)
  draftPickRef.current = draftPick
  const binding = isDraft ? draftPick : row ?? {}
  const agentId = binding.agentId ?? 'agent-default'
  const modelPick = conversationModelPick(binding, agents)
  const draftModelRef = useMemo(() => {
    if (!isDraft) return undefined
    const provider = pickedProvider(providers, modelPick)
    if (!provider) return undefined
    const selection = providerModelSelection(provider, modelPick.modelId)
    const model = selection.model
    return {
      providerId: provider.id,
      providerLabel: provider.label,
      modelId: selection.modelId,
      ...(model ? { modelLabel: model.label, windowTokens: model.contextWindow } : {}),
    }
  }, [isDraft, providers, modelPick])

  // A pane-hosted DRAFT sends through the SHARED draft funnel (draftCore.ts —
  // coalesced materialization, FWD-1 flush before the turn, FWD-2 focus
  // carry). This host's `onAdopted` retargets every draft pane to the real id.
  const sendDraft = useCallback(
    (text: string) => {
      conversations.update(DRAFT_ID, (s) => ({
        ...s,
        typing: true,
        busy: true,
        sendFailure: null,
        retryableSend: null,
        // The SHARED optimistic-id mint (not a hand-rolled `u-${Date.now()}`) so a
        // coalesced double-send can't collide on a React key / retry lookup.
        live: { ...s.live, messages: [...s.live.messages, { id: conversations.nextUserMessageId(), role: 'user' as const, content: text }] },
      }))
      void draft.sendDraftTurn(
        text,
        () => draftPickRef.current,
        undefined,
        (realId) => nav.onDraftAdopted(realId),
      )
    },
    [nav],
  )

  // Consent resolved: the one shared approval funnel (C27/C29).
  const approve = useSessionEscalation(sessionId, nav.sessionLabel)

  // The attach / remove funnels, session-parametric — the SAME hook a
  // context-panel pane's remove affordances use (useSessionContextCommands), so
  // the mapping can't fork per host. A pane session is always real (no
  // draft-buffering branch).
  const { addContext, removeContexts, removeFolder } = useSessionContextCommands(sessionId)

  const retry = useCallback(() => {
    if (isDraft) {
      // A draft whose first materialization failed must try the mint funnel
      // again; sending directly to the client-only draft id could never make
      // the recovered conversation durable. beginRetry keeps its one user row.
      const logical = conversations.beginRetry(DRAFT_ID)
      if (!logical) return
      void draft.sendDraftTurn(
        logical.text,
        () => draftPickRef.current,
        undefined,
        (realId) => nav.onDraftAdopted(realId),
      )
      return
    }
    void conversations.retryTurn(sessionId)
  }, [isDraft, nav, sessionId])

  // One write funnel for both controls. Agent selection omits overrides;
  // the wire's empty strings explicitly clear them on a saved conversation.
  const selectBinding = (next: ConversationBinding) => {
    if (isDraft) conversations.patch(DRAFT_ID, { draftBinding: next })
    else void enqueueSessionMetadataMutation(sessionId, { ...next, providerId: next.providerId ?? '', modelId: next.modelId ?? '' })
  }
  const selectAgent = (agentId: string) => selectBinding({ agentId })
  // The menu's absent provider means an explicit registry-default override,
  // while a draft must retain its independently chosen Agent.
  const selectModel = (pick: ModelPick) => selectBinding({
    ...(isDraft ? draftPickRef.current : {}), providerId: pick.providerId ?? DEFAULT_PROVIDER_ID, modelId: pick.modelId,
  })

  return (
    <AtomicResourcePage layout="workspace" data-conversation-pane={sessionId}>
      {/* The SAME title bar every conversation wears (a run session outside
          the live list falls back to a title-only shell). */}
      <SessionTitleBar
        session={
          row ?? {
            id: sessionId,
            title: isDraft ? 'New session' : (runOfFallback?.taskName ?? nav.sessionLabel(sessionId)),
            scheduledRunOf: runOfFallback,
          }
        }
        leading={nav.railToggle}
        back={backOut ? { to: navLocationOfLoc(backOut.loc), onBack: backOut.go } : undefined}
        onOpenProject={nav.onOpenProject}
        onOpenSchedule={nav.onOpenSchedule}
        onOpenForkSource={(source) => {
          nav.onOpenSession(source.sessionId)
          nav.onFocusHere({ messageId: source.atMessageId })
        }}
        // A run session's floating run-history click-down (UI-15): selecting a
        // sibling run retargets THIS pane in place — the same session door as
        // every navigation.
        onSelectRun={nav.onOpenSession}
        onFind={!isDraft && row ? () => setTool({ sessionId, kind: 'search' }) : undefined}
        onDownload={!isDraft && row ? () => setTool({ sessionId, kind: 'download' }) : undefined}
        paneActions={paneActions}
      />
      {tool?.sessionId === sessionId && tool.kind === 'search' && <DeferredConversationSearch key={sessionId}
        sessionId={sessionId} onClose={() => setTool(null)}
        onSelect={(messageId) => nav.onFocusHere({ messageId })} />}
      {tool?.sessionId === sessionId && tool.kind === 'download' && <DeferredConversationDownload key={sessionId}
        sessionId={sessionId} onClose={() => setTool(null)} />}
      <ConversationView
        sessionId={sessionId}
        draft={isDraft}
        onOpenSession={nav.onOpenSession}
        live={conv.live}
        composerText={conv.composerText}
        onComposerTextChange={(composerText) => conversations.patch(sessionId, { composerText })}
        typing={conv.typing}
        busy={conv.busy}
        streaming={!!(conv.busy && conv.liveTurn)}
        sendFailure={conv.sendFailure}
        stopRequest={conv.stopRequest}
        canControlTurn={canControlTurn}
        turnControlPending={!isDraft && !row}
        canRetry={conv.retryableSend !== null}
        contextMutation={conv.contextMutation}
        pendingApproval={conv.pendingEscalation ? approvalView(conv.pendingEscalation.escalation) : null}
        history={conv.history}
        reconciled={conv.reconciled}
        initialReadError={conv.initialReadError}
        onRetryInitialRead={conv.retryInitialRead}
        onLoadEarlier={isDraft ? undefined : conv.loadEarlier}
        onApprove={approve}
        onSend={isDraft ? sendDraft : (text) => void conversations.dispatchTurn(sessionId, text)}
        onStop={() => conversations.stop(sessionId)}
        onRetry={retry}
        onRetryContext={() => retryContextMutation(sessionId)}
        onDismissContext={() => dismissContextMutation(sessionId)}
        canCompact={!!row && row.own !== false}
        modelPick={modelPick}
        agentId={agentId}
        onSelectAgent={canControlTurn ? selectAgent : undefined}
        onSelectModel={canControlTurn ? selectModel : undefined}
        usageModel={draftModelRef}
        focus={conv.focus}
        // A DRAFT has no server row to bind against — its attach AND removes
        // route through the draft funnel (FWD-1: buffered / purged, panel
        // opened / cleared, flushed onto the real session at materialization).
        // The composer attach STACKS (draft.attach) — never the launcher's
        // reset semantic, which would wipe an in-progress draft thread. A real
        // session takes the shared server-backed funnel.
        onAddContext={isDraft ? (ctx) => draft.attach(ctx) : addContext}
        onOpenContext={(f) => nav.onOpenSessionContext(sessionId, f)}
        onRemoveContexts={isDraft ? (fs) => draft.removeContexts(fs) : removeContexts}
        onRemoveFolder={isDraft ? (id) => draft.removeFolder(id) : removeFolder}
        empty={
          // The SAME empty surface for every host (one primitive — a draft
          // looks identical wherever it lives). The FWD-1 launcher reseeds
          // the shared draft entry; every draft view follows.
          <EmptyState
            mode={isDraft ? 'draft' : 'empty'}
            live={conv.live}
            onNewSessionWith={isDraft ? (ctx) => draft.addSeed(ctx) : undefined}
            onOpenModelSetup={needsModelSetup ? () => relations.navigate('models') : undefined}
            onOpenSection={isDraft ? (section) => relations.navigate(section) : undefined}
          />
        }
      />
    </AtomicResourcePage>
  )
}
