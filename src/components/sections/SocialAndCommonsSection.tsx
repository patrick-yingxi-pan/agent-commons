import { lazy, useEffect, useId, useMemo, useRef, useState } from 'react'
import { CheckCircle2, Maximize2, MessageSquare, Plus, Search, ThumbsUp } from 'lucide-react'
import type { AppNotification, SectionId } from '../../types'
import { SECTION_DESCRIPTIONS } from '../../lib/sectionDescriptions'
import { PAGE_HEADER_CLASS, PAGE_TITLE_CLASS } from '../../lib/pageHeader'
import { INLINE_ACTION_CLASS } from '../../lib/inlineAction'
import { useDisclosure } from '../../lib/useDisclosure'
import { NotificationRow, type NotificationDoors } from '../NotificationList'
import { doorFor, type FocusTarget } from '../../lib/notificationDoor'
import { DOOR_CLASS, STANDING_DOOR_CLASS } from '../../lib/textDoor'
import * as cardDoor from '../../lib/cardDoor'
import { SOFT_BUTTON_CLASS } from '../../lib/button'
import { composerRows, FIELD_BARE_CLASS, FIELD_SHELL_CLASS, FORM_INPUT_CLASS } from '../../lib/formInput'
import { AnchorThreadComposer } from '../AnchorThreadComposer'
import { FollowButton } from '../FollowButton'
import { MessageButton } from '../MessageButton'
import { MentionText } from '../MentionText'
import { describeLocus, locusFocus, sectionForSocialKind, artifactBlockAnchorState } from '../../lib/anchorLocus'
import { useArtifactContent } from '../../api/hooks'
import { profileTagline, profileTitle } from '../../lib/publicFace'
import { squareVoices } from '../../lib/mentionPicker'
import { useMentionPicker } from '../../lib/useMentionPicker'
import { CreditLine, OwnerLink, IdentityMark } from '../PublicFace'
import { BackButton } from '../BackButton'
import { PageActionButton } from '../PageActionButton'
import { AtomicResourcePage, CompositePageControls, CompositeResourcePage, MainCollectionTemplate, ResourcePageEmpty as PageEmpty, ResourcePageHeader as PageHeader, ResourcePageList as CardList, ResourcePageListPartition as ListPartition, ResourcePageSection as FoldSection, ResourceUnavailablePage as UnavailableResourcePage } from '../ResourcePage'
import { SectionFilterMenu } from '../SectionFilterMenu'
import type { NavLocation } from '../../lib/nav'
import { COMMONS_LENSES } from '../../lib/subviews'
import { ownerProfileSection, type OwnerProfileSectionId } from '../../lib/compositeSections'
import { useSectionFilter } from '../../lib/useSectionFilter'
import { sortSectionRows } from '../../lib/sectionFilter'
import { listDiscussions } from '../../lib/sectionLists'
import { collectionProjectionItems, flatCollectionProjection } from '../../lib/collectionProjection'
import { relativeTime } from '../../lib/relativeTime'
import { useMe, useAgents, useAgentDirectory, useDiscussion, useDiscussions, useCommons, useMyDiscussions, useDirectMessages, useFollows, useCanComment, useOwnerProfile, useProjectDirectory, useSavedContexts, useSchedules, useSessions, useNotifications } from '../../api/hooks.ts'
import { reactToDiscussionPost, reportDiscussionPost } from '../../api/commands.ts'
import { resolveResourceUnavailable, retryResourceQueries } from '../../api/resourceRead.ts'
import { keys } from '../../api/keys.ts'
import { enqueueWallPost, isWallPostMutationHeld, useSocialPostMutationStatus } from '../../controller/socialPostMutations.ts'
import { enqueueDiscussionSessionLaunch, isDiscussionSessionLaunchHeld, useDiscussionSessionLaunchStatus } from '../../controller/discussionSessionLaunchMutations.ts'
import { isDiscussionPostDeletionHeld, useDiscussionPostDeletionStatus } from '../../controller/discussionPostDeletionMutations.ts'
import { enqueueDiscussionState, isDiscussionStateHeld, useDiscussionStateStatus } from '../../controller/discussionStateMutations.ts'
import { discussionReadResourceId, enqueueDiscussionRead, heldDiscussionRead, heldDiscussionReadFor, useDiscussionReadStatus } from '../../controller/discussionReadMutations.ts'
import { commonsLikeResourceId, enqueueCommonsLike, heldCommonsLike, useCommonsLikeStatus } from '../../controller/commonsLikeMutations.ts'
import { enqueueNotificationRead, heldNotificationRead, heldNotificationReadFor, notificationReadResourceId, useNotificationReadStatus } from '../../controller/notificationReadMutations.ts'
import { discussionTitle, type CommonsItem, type FollowRow, type Discussion, type SocialAnchor } from '../../../contract/index.ts'
import { KIND_ICON, KIND_LABEL } from '../artifactPreview'
import { useRelations } from '../../controller/useRelations'
import { useSectionShell, DeferredVisualSection, cardActClass, WatchToggle, NO_POSTS, useThreadFold, ThreadFoldControls, DiscussionPostList, RootThreadComposer, useRecordView, SearchBox, Empty } from './sectionShared.tsx'
import { SharedProjectRow, PublishedAgentRow } from './AgentsAndCognitionSection.tsx'

const DeferredOrgMemberPanel = lazy(() =>
  import('../AppearanceCard.tsx').then((m) => ({ default: m.OrgMemberPanel })),
)

/** One feed post — a share act or a landing, its subject embed, and the door
 *  into the subject's root thread. The card is a PROJECTION: its comments are
 *  the entity page's thread, its title the entity page's door (title-as-link).
 *  Chronological feed, no ranking — facets, not an engagement machine. */
function FeedCard({ item, standalone = false }: { item: CommonsItem; standalone?: boolean }) {
  const { ConversationExcerptTurns } = useSectionShell()
  const rel = useRelations()
  const { kind, id } = item.subject
  // S8 — a POST is its own thread: the utterance and the conversation under it
  // are one object, so the card reads it BY ID rather than looking up "the
  // subject's root thread" (every one of an author's posts shares the same
  // principal anchor, so that lookup would find some other post of theirs).
  const isPost = item.kind === 'post'
  // The card's comments ARE the subject's root thread (one conversation, two
  // projections): the last two posts render inline, the count doors into the
  // full thread, and the composer posts into the SAME discussion the entity
  // page shows.
  const threads = useDiscussions(kind, id, !isPost).data ?? []
  const byId = useDiscussion(isPost ? (item.discussionId ?? '') : '', isPost).data ?? null
  const root = isPost ? byId : (threads.find((d) => d.anchor.locus === undefined) ?? null)
  // A post's opening entry is the card's own text, so it is not one of the
  // replies below it.
  // Memoized, because it is now the input to `useThreadFold` as well as to the
  // list: `slice(1)` mints a new array on every render, and the reply tree
  // keys on that identity.
  const shown = useMemo(() => (root ? (isPost ? root.posts.slice(1) : root.posts) : NO_POSTS), [root, isPost])
  // A card has no section header to put the thread's verbs in, so it keeps the
  // TEXT pair above the roots — see `<ThreadFoldControls>`. The handle is held
  // here all the same, because the list no longer owns it either way.
  const [postingHeld, setPostingHeld] = useState(false)
  // The only card that can retract a post is the standalone projection, whose
  // DiscussionPage host already owns the deletion-status subscription. Feed
  // previews stay out of the global mutation fan-out entirely.
  const deletionHeld = standalone && root ? isDiscussionPostDeletionHeld(root.id) : false
  const stateHeld = standalone && root ? isDiscussionStateHeld(root.id) : false
  const threadHeld = postingHeld || deletionHeld || stateHeld
  const fold = useThreadFold(shown, threadHeld)
  // The conversation is DISCLOSED, and Reply is what discloses it (owner
  // directive 2026-08-08). It used to be a door to `/discussions/:id` — but that
  // page is the same thread in another projection, so the trip bought the reader
  // nothing and cost them their place in the feed. Open, the card shows the
  // WHOLE thread, which is what makes it a real answer rather than a teaser:
  // there is no "view all N comments" left to send anyone elsewhere.
  //
  // The state OUTLIVES this card (owner directive 2026-08-08 — `lib/disclosure`):
  // the names inside an open thread are doors now, so following one and coming
  // back must find the thread as it was left. STANDALONE wins over the memory:
  // the post's own page IS the conversation, so it is never folded there.
  const [remembered, setOpen] = useDisclosure('commons-thread', item.id)
  const open = standalone || remembered
  // Did THIS reader just press Reply, or did the card mount already open?
  // `autoFocus` fires on mount, so the moment the state outlived the page, every
  // restored card would have grabbed the caret on arrival — the last one winning,
  // and the browser scrolling to it. Landing the caret is the answer to a CLICK,
  // never to a card remembering what it was.
  const [justOpened, setJustOpened] = useState(false)
  // Same live source the composer gates itself on, so the toggle can't offer a
  // conversation that is empty AND unanswerable — a control that does nothing.
  const canComment = useCanComment(item.subject, root)
  const react = (pid: string, reacted: boolean): Promise<void> =>
    root ? reactToDiscussionPost(root.id, pid, item.subject, reacted) : Promise.resolve()
  const target: SectionId | null = sectionForSocialKind(kind)
  return (
    // An <article>, because that is what it is: a self-contained composition in
    // a feed. It also gives the card an addressable BOUNDARY — the one thing a
    // stack of near-identical cards otherwise lacks, for assistive tech and for
    // a browser test that has to say "this card's Reply", not "the first one".
    <article aria-label={`${item.actor}’s ${item.kind}`} className="rounded-xl border border-line bg-surface px-5 py-4">
      {/* The actor line leads with the identity mark (the feed idiom every
          popular feed shares) and IS a door to the owner's profile —
          the same OwnerLink every other byline wears. */}
      <div className="flex items-center gap-2">
        <span className="text-[13px] font-medium text-ink">
          <OwnerLink
            bare
            ownerName={item.actor}
            own={item.mine === true}
            markSize={22}
            onClick={() => rel.openOwner(item.actor)}
          />
        </span>
        <span className="text-[12px] text-ink-faint">
          {item.kind === 'share' ? 'shared' : item.kind === 'post' ? 'posted' : `landed L${item.landingNumber}`} ·{' '}
          {relativeTime(item.at)}
        </span>
      </div>
      {item.note && (
        <p className="mt-2.5 whitespace-pre-wrap text-[13px] leading-relaxed text-ink-soft">
          {/* S8 — a mention is a door to the person named, from the server's own
              resolution (the set it rang), never a second client-side parse. */}
          <MentionText body={item.note} mentions={root?.posts[0]?.mentions} onOpen={(n: string) => rel.openOwner(n)} />
        </p>
      )}
      {/* The embed — the resource previewing inside the post; its TITLE is the
          door. A POST has no resource: the words above ARE the content, so the
          card shows nothing here rather than an empty frame around a name. */}
      {!isPost && (
      <div className="mt-3 rounded-lg border border-line bg-panel px-3.5 py-2.5">
        {target ? (
          <button
            onClick={() => rel.navigate(target, id)}
            className={`block max-w-full truncate text-left text-[13px] text-ink ${DOOR_CLASS}`}
          >
            {item.subjectName}
          </button>
        ) : (
          <span className="block truncate text-[13px] font-medium text-ink">{item.subjectName}</span>
        )}
        {item.subjectBlurb && <p className="mt-0.5 truncate text-[12px] text-ink-faint">{item.subjectBlurb}</p>}
        {/* An artifact wears the index's own kind cue (one registry, no drift). */}
        {item.subjectArtifactKind && (
          <p className="mt-0.5 flex items-center gap-1.5 text-[12px] text-ink-faint">
            {(() => {
              const Icon = KIND_ICON[item.subjectArtifactKind]
              return <Icon size={13} />
            })()}
            {KIND_LABEL[item.subjectArtifactKind]}
          </p>
        )}
        {/* A session previews AS conversation — the embed's richest face. */}
        {item.subjectTurns && <ConversationExcerptTurns turns={item.subjectTurns} />}
      </div>
      )}
      {/* The card's two standing acts — the ones that FILL the rail's lenses
          (S4), worn quiet (`cardActClass`) so the content, not the chrome,
          carries the card. Watch works for every subject kind: the key
          generalized, so the card no longer has to know which kinds the bell
          happens to support. */}
      <div className="-ml-2 mt-1.5 flex items-center gap-1">
        <LikeButton item={item} />
        {/* Reply is the card's DISCLOSURE, not a door — so unlike the door it
            replaced it needs no thread to point at, and every card kind can
            carry it (a share's conversation was reachable only by leaving for
            the subject's page). It carries the count, which is what lets the
            thread rest closed without hiding that it exists; opening it drops
            the caret in the composer, so it answers at N=0 too — precisely when
            someone wants to say the first thing. */}
        {!standalone && (shown.length > 0 || canComment) && (
          <button
            onClick={() => {
              if (threadHeld) return
              setOpen(!open)
              setJustOpened(!open)
            }}
            disabled={threadHeld}
            aria-expanded={open}
            className={cardActClass(open)}
            title={open ? 'Hide the conversation' : 'Open the conversation'}
          >
            <MessageSquare size={14} />
            Reply
            {shown.length > 0 && <span className="tabular-nums text-ink-faint">{shown.length}</span>}
          </button>
        )}
        <WatchToggle quiet subject={item.subject} watching={item.watched === true} />
        {/* The door to this post's OWN page — the fullscreen idiom, right-aligned
            away from the acts (owner directive 2026-08-08: the two views of a
            post should correspond, and something should link them).
            POSTS ONLY, and that is not an oversight: every other card already
            doors to a page through its embed title, and the thread under a share
            belongs to the shared thing, not to the card. A post has no title and
            no resource — its own discussion IS its page, so without this the
            page existed with nothing pointing at it. */}
        {isPost && !standalone && item.discussionId && (
          <button
            onClick={() => rel.navigate('discussions', item.discussionId!)}
            title="Open this post on its own page"
            aria-label={`Open ${item.actor}’s post on its own page`}
            className={`${cardActClass(false)} ml-auto`}
          >
            <Maximize2 size={14} />
          </button>
        )}
      </div>
      {/* The conversation — replies AND the box for adding one — is ONE
          disclosure (owner directive 2026-08-08). The composer used to stand
          open under every card, which left a feed of boxes inviting replies to
          conversations it wasn't showing. Folding them together is also the
          honest reading of UI-18: a standing composer is for a surface whose
          whole subject IS the thread, and a card's subject is the post — the
          talk underneath is secondary, which is precisely why it folds. */}
      {open && (
        <div className="mt-2 border-t border-line pt-3">
          {shown.length > 0 && (
            <>
            <ThreadFoldControls fold={fold} />
            <DiscussionPostList
              fold={fold}
              onReact={react}
              // The S5 guardrails follow the rule they were written with: "a
              // destructive act belongs where the whole thread is." In a FEED
              // that is elsewhere, so a card offers neither — but the post's own
              // page IS where the whole thread is, and it renders this same
              // card, so standing alone is exactly when retract/report belong.
              // (Without this the page LOST the moderation it used to have when
              // it rendered its own list — the cost of unifying two projections
              // is that the survivor must keep what both of them could do.)
              deletion={standalone && root ? { discussionId: root.id, anchor: item.subject } : undefined}
              onReport={standalone && root ? (pid) => reportDiscussionPost(root.id, pid) : undefined}
              onOpenPerson={(n) => rel.openOwner(n)}
            />
            </>
          )}
          <div className={shown.length > 0 ? 'mt-3' : undefined}>
            <RootThreadComposer
              subject={item.subject}
              root={root}
              placeholder="Comment…"
              ariaLabel={`Comment on ${item.actor}’s ${item.kind}`}
              // Mounting WITH the disclosure means the caret can land the plain
              // way again — the ref the standing version needed is gone. Only for
              // the press that opened it, though: see `justOpened`.
              autoFocus={justOpened}
              onHeldChange={setPostingHeld}
            />
          </div>
        </div>
      )}
    </article>
  )
}

/** A profile's Commons band (S5): the actor's published shares + landings, as
 *  the VIEWER's feed filtered to that actor — the wall math stays the feed's
 *  (you see only what you could see anyway), and the cards are the same
 *  FeedCard projection. The structural section remains present when empty so
 *  the main page and its rail projection keep the same skeleton. */
function ProfileCommonsBand({ actor }: { actor: string }) {
  const mine = (useCommons().data ?? []).filter((i) => i.actor === actor)
  return (
    <FoldSection
      title="Commons activity"
      summary={`${mine.length} public act${mine.length === 1 ? '' : 's'}`}
    >
      {mine.length === 0 ? (
        <Empty>No Commons activity yet.</Empty>
      ) : (
        <div className="space-y-4">
          {mine.map((item) => (
            <FeedCard key={item.id} item={item} />
          ))}
        </div>
      )}
    </FoldSection>
  )
}

/** The rail's Commons lenses, as predicates over the SERVER's viewer-relative
 *  fields (contract/social.ts). One table, so the rail registry, the empty
 *  states below and the filter agree by construction — and so a lens can never
 *  be a client-side guess about what the reader watches or liked. */
const LENS_HOLDS: Record<string, (i: CommonsItem) => boolean> = {
  following: (i) => i.followed === true,
  watched: (i) => i.watched === true,
  liked: (i) => i.liked === true,
  posted: (i) => i.mine === true,
  viewed: (i) => i.viewedAt !== undefined,
}

/** The lens's own name, taken FROM the rail registry rather than retyped, so
 *  the page header and the rail row can't drift apart. */
const LENS_LABEL: Record<string, string> = Object.fromEntries(
  COMMONS_LENSES.map((s) => [s.id, s.label]),
)

/** What each lens says when it holds nothing — the act that would fill it. An
 *  empty collection is exactly where its verb has to be named. */
const LENS_EMPTY: Record<string, string> = {
  following: 'You aren’t following anyone yet — follow someone from their profile, and what they publish collects here.',
  watched: 'Nothing watched yet — watch a resource from its card or its page, and its acts land here.',

  liked: 'Nothing liked yet — like a post from its card to keep it here.',
  posted: 'You haven’t published anything yet — share a resource with a note and your post lands here.',
  viewed: 'Nothing opened yet — the resources you open from the commons collect here, most recent first.',
}

/** An empty lens names the act that would fill it — but FOLLOWING is the one
 *  lens whose emptiness is ambiguous, because it keys on the ACTOR rather than
 *  the subject: it is empty both when you follow nobody AND when the people you
 *  follow simply haven't published. The single sentence told the first reader
 *  "you aren't following anyone" while they were following someone (found in
 *  the in-app pass), which is an empty state asserting something false — worse
 *  than no explanation, because the next click it suggests is the one already
 *  done. Every other lens keys on the viewer's own act on the item, so for them
 *  emptiness has exactly one cause and the constant is honest. */
function lensEmptyText(lens: string, followed: string[]): string {
  if (lens === 'following' && followed.length > 0) {
    const who = followed.length === 1 ? followed[0] : `the ${followed.length} people you follow`
    return `Nothing yet from ${who} — what they publish to your commons collects here.`
  }
  return LENS_EMPTY[lens] ?? 'Nothing here yet.'
}

/** The feed card's like — the thinnest social signal there is, and the act that
 *  fills the rail's "Liked" lens. Deliberately the same shape as a discussion
 *  post's reaction (a count plus whether YOU are in it), and deliberately not a
 *  notification: a like rings nobody and moves no wall. */
function LikeButton({ item }: { item: CommonsItem }) {
  const liked = item.liked === true
  const me = useMe().data
  const mutation = useCommonsLikeStatus()
  const held = heldCommonsLike(item.id)
  const active = mutation.activeResourceId === commonsLikeResourceId(item.id)
  const waiting = active && mutation.error !== null
  const label = held
    ? !active
      ? held.liked ? 'Like queued' : 'Unlike queued'
      : waiting
        ? 'Waiting for Retry'
        : held.liked ? 'Liking…' : 'Unliking…'
    : liked ? 'Liked' : 'Like'
  const toggle = () => {
    if (held || !me) return
    void enqueueCommonsLike({ tenantId: me.tenant.id, itemId: item.id, liked: !liked })
  }
  return (
    <button
      onClick={toggle}
      disabled={!!held || !me}
      aria-busy={(active && !waiting) || undefined}
      aria-pressed={liked}
      aria-label={held ? label : liked ? 'Unlike this post' : 'Like this post'}
      title={
        waiting ? 'Use Retry or Dismiss in the recovery banner'
        : held ? label
        : liked ? 'Remove your like'
        : 'Like this post'
      }
      className={cardActClass(liked)}
    >
      <ThumbsUp size={14} />
      {label}
      {item.likes > 0 && <span className="tabular-nums text-ink-faint">{item.likes}</span>}
    </button>
  )
}

/** ── The square's composer (social S8) ───────────────────────────────────────
 *  Where you say something with no resource attached. It stands OPEN rather
 *  than hiding behind a header verb — UI-18's rule is that a standing composer
 *  belongs to a surface whose whole subject IS the thread, and the square's
 *  subject is exactly that: what people are saying. (A section whose payload is
 *  something else, like a project's discussion panel, still discloses on
 *  demand.)
 *
 *  It is deliberately the plainest control on the page. The design doc's
 *  watch-for is that feeds reward posting, and its mitigations are structural:
 *  no ranking, facets over algorithms, one thin reaction. A composer that
 *  courted attention would undo them. */
function PostComposer() {
  const helpId = useId()
  const [body, setBody] = useState('')
  const [acting, setActing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const me = useMe().data
  useSocialPostMutationStatus()
  const tenantId = me?.tenant.id
  const authorName = me?.tenant.name
  const sharedHeld = authorName ? isWallPostMutationHeld(authorName) : false
  const held = acting || sharedHeld
  // The picker the mention hint promises. A post has no thread yet — it IS the
  // first word — so `threadVoices` is empty exactly here, where the copy tells
  // the writer to reach someone: the square's roster is the people they follow
  // plus the bylines in the feed they are reading (`squareVoices`). Both lists
  // are already loaded for this page, so this costs no fetch.
  const follows = useFollows().data ?? []
  const feed = useCommons().data ?? []
  const voices = useMemo(() => squareVoices(follows, feed), [follows, feed])
  const mention = useMentionPicker<HTMLTextAreaElement>({ roster: voices, draft: body, setDraft: setBody })
  const send = async () => {
    const text = body.trim()
    if (!text || held) return
    if (!tenantId || !authorName) {
      setError('Sign in again before posting.')
      return
    }
    setActing(true)
    setError(null)
    try {
      const result = await enqueueWallPost({ tenantId, authorName, body: text })
      if (result.outcome === 'applied') {
        setBody('')
        mention.close()
      } else if (result.outcome === 'discarded') {
        setError('That post was not applied. Your words are still here.')
      } else {
        setError('The post landed, but could not be confirmed. Refresh the Commons before posting again.')
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start that post.')
    } finally {
      setActing(false)
    }
  }
  return (
    // ONE box. The composer used to be a bordered card wrapping a bordered
    // field — two frames on one ground, which read as a box inside a box the
    // moment the field grew its own verb. The card carried nothing else, so it
    // went: the field IS the composer, exactly as it is on a feed card below.
    <div className="mb-4" aria-busy={held || undefined}>
      {/* The submit sits INSIDE the box, on its bottom-right (owner directive
          2026-08-08) — the same shell the thread composer wears, so the square's
          composer and a card's are one shape at two sizes. It wears the soft
          verb at a stated SIZE: the face deliberately carries none
          (lib/button.ts leaves padding + text to the caller), and this one call
          site passed nothing, which is why it shipped as a cramped tint. */}
      <fieldset disabled={held} className="min-w-0 border-0 p-0">
        <div className={FIELD_SHELL_CLASS}>
          <textarea
            {...mention.fieldProps}
            aria-label="Say something"
            aria-describedby={helpId}
            value={body}
            // Opens on ONE line, like every other composer, so Post sits on that
            // line instead of below it — the shared rule, not a local one.
            rows={composerRows(body, 8)}
            placeholder="Say something…"
            className={`${FIELD_BARE_CLASS} resize-none`}
          />
          <button
            onClick={() => void send()}
            disabled={!body.trim() || held}
            className={`${SOFT_BUTTON_CLASS} shrink-0 px-3 py-1.5 text-[13px] disabled:opacity-45`}
          >
            {acting ? 'Posting…' : 'Post'}
          </button>
        </div>
      </fieldset>
      <p id={helpId} data-composer-help className="mt-1 text-[11px] text-ink-faint">
        Type @ to mention someone.
      </p>
      {mention.list}
      {error && <p role="alert" className="mt-1 truncate text-[11px] text-danger">{error}</p>}
    </div>
  )
}

/** The Commons feed — what the caller's world shares. One chronological
 *  column; the deliberate note is the publish act (silent grants stay out).
 *  The kind facet (shares / landings) is one live value mirrored in both
 *  Filter & sort controls (UI-19/UI-37) — the feed has no per-row page of its own, so the rail's children
 *  are the viewer's standing LENSES: watched / liked / posted / recently
 *  viewed, each the viewer's own relationship to an item rather than a slice of
 *  the items themselves. */
function CommonsSection({ lens }: { lens: string | null }) {
  const rel = useRelations()
  const all = useCommons().data ?? []
  const [filter] = useSectionFilter('commons')
  const kind =
    filter.facet === 'shares' ? 'share' : filter.facet === 'landings' ? 'landing' : filter.facet === 'posts' ? 'post' : null
  const byKind = kind ? all.filter((i) => i.kind === kind) : all
  // The rail's LENS narrows to the viewer's own collection — each on a
  // server-stamped, viewer-relative field, never a client guess.
  const feedLens = lens === 'browse' ? null : lens
  const inLens = feedLens === null ? byKind : byKind.filter((i) => LENS_HOLDS[feedLens]?.(i) ?? true)
  const list =
    feedLens === 'viewed'
      ? // "Recently viewed" IS an order: by when YOU opened the subject, not by
        // when the act happened — the sort choice would answer a different
        // question here, so this lens owns its own.
        [...inLens].sort((a, b) => (b.viewedAt ?? 0) - (a.viewedAt ?? 0))
      : sortSectionRows(inLens, filter.sortBy, { name: (i) => i.subjectName, at: (i) => i.at })
  // The BROWSE band (Discover consolidation): the D17 shared-project directory
  // lives with the resources it lists — searchable, list-not-feed, never
  // widening visibility. The Agents hub's Discover keeps agent discovery
  // (definitions belong to the agent hub). The root keeps this second list so
  // an empty feed still leads somewhere; the rail door gives that directory an
  // address of its own. Facet views stay pure feed.
  const [q, setQ] = useState('')
  const browse = useProjectDirectory(q.trim() || undefined).data ?? []
  // S7 — the Following lens is the ONE lens whose emptiness is ambiguous (see
  // `lensEmptyText`), so it needs the follow list to say which emptiness it is.
  // Fetched only on that lens: every other view would pay a request for a
  // sentence it never renders.
  const followed = useFollows(feedLens === 'following').data ?? []
  const browsePage = lens === 'browse'
  const browseDirectory = (
    <>
      <p className="mb-4 text-[12px] text-ink-faint">
        Every project other people opened to contributors — a searchable directory, not a feed.
      </p>
      <div className="relative mb-4">
        <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search shared projects…"
          aria-label="Search shared projects"
          className={`${FORM_INPUT_CLASS} pl-8`}
        />
      </div>
      {browse.length === 0 ? (
        <PageEmpty>No shared projects{q.trim() ? ' match' : ' yet — share one from its project page'}.</PageEmpty>
      ) : (
        <CardList>
          {browse.map((p) => (
            <SharedProjectRow
              key={p.id}
              entry={p}
              onOpen={() => rel.navigate('projects', p.id)}
              onOwnerClick={() => rel.openOwner(p.owner)}
            />
          ))}
        </CardList>
      )}
    </>
  )
  return (
    <CompositeResourcePage section="commons">
      <PageHeader title={browsePage ? 'Commons · Browse the Commons' : feedLens ? `Commons · ${LENS_LABEL[feedLens] ?? feedLens}` : 'Commons'} />
      <CompositePageControls
        section="commons"
        filter={browsePage ? undefined : <SectionFilterMenu section="commons" placement="page" />}
      />
      {browsePage ? (
        browseDirectory
      ) : (
        <>
          {/* Compose on the square itself. A LENS is a filtered view of your own
              collections ("things I liked"), and a composer there would write into
              a place whose filter the new post may not even satisfy. */}
          {feedLens === null && <PostComposer />}
          {list.length === 0 ? (
            <PageEmpty>
              {/* A lens names the act that fills it; a facet says what it found
                  nothing of; the bare feed explains what a post even is. */}
              {feedLens
                ? lensEmptyText(feedLens, followed)
                : filter.facet !== 'all'
                  ? `No ${filter.facet} in your commons yet.`
                  : 'Nothing here yet — say something above, or share a resource with a note (the note is the post).'}
            </PageEmpty>
          ) : (
            <div className="space-y-4">
              {list.map((item) => (
                <FeedCard key={item.id} item={item} />
              ))}
            </div>
          )}
          {feedLens === null && filter.facet === 'all' && (
            <ListPartition title="Browse the Commons">{browseDirectory}</ListPartition>
          )}
        </>
      )}
    </CompositeResourcePage>
  )
}

/* ─────────────────────────── Discussions (social S2) ─────────────────────── */

/** The chip naming a discussion's anchor — a DOOR into the anchored entity's
 *  page for the kinds that have one (the ref-link form; artifacts gain doors
 *  when their surfaces host the panel).
 *
 *  When the anchor carries a LOCUS (SOCIAL-6b) the chip names the position too
 *  and, where that position has a focusable surface, lands ON it: a
 *  `session-turn` opens the conversation and flashes that turn. Both the phrase
 *  and the landing come from the ONE resolver registry
 *  (`src/lib/anchorLocus.ts`) — never spelled out here, so a new locus kind
 *  reaches every chip in one edit. A locus whose surface can't focus a position
 *  yet still doors to the entity: descriptive, never a dead click. */
function AnchorChip({
  anchor,
  onOpenSession,
  onFocusHere,
}: {
  anchor: SocialAnchor
  onOpenSession: (id: string) => void
  onFocusHere: (target: FocusTarget) => void
}) {
  const rel = useRelations()
  const { kind, id } = anchor.ref
  const target: SectionId | null = sectionForSocialKind(kind)
  const schedules = useSchedules().data ?? []
  const sessions = useSessions().data ?? []
  const savedContexts = useSavedContexts().data
  const content = useArtifactContent(kind === 'artifact' && anchor.locus?.kind === 'artifact-block')
  const blockState = artifactBlockAnchorState(anchor, content.data?.[id], content.status)
  const resolvedName =
    kind === 'project'
      ? (rel.allProjects().find((p) => p.id === id)?.name ?? id)
      : kind === 'artifact'
        ? (rel.allArtifacts().find((a) => a.id === id)?.name ?? id)
        : kind === 'schedule'
          ? (schedules.find((s) => s.id === id)?.name ?? id)
          : kind === 'session'
            ? (sessions.find((s) => s.id === id)?.title ?? id)
            : kind === 'context'
              ? (savedContexts?.contexts.find((c) => c.id === id)?.label ?? id)
              : id
  const at = anchor.locus ? ` · ${describeLocus(anchor.locus, blockState)}` : ''
  const label = `${kind} · ${resolvedName}${at}`
  // The position to land on, from the ONE registry — this chip never asks which
  // FIELD a kind uses, so a new locus kind needs no edit here.
  const focus = blockState && blockState !== 'attached' ? null : locusFocus(anchor)
  // Two doors by subject kind: a conversation is a PANE fill, a section entity
  // is a route. Either way the highlight is aimed afterwards, identically.
  const open = () => {
    if (kind === 'session') onOpenSession(id)
    else if (target) rel.navigate(target, id)
    else return
    if (focus) onFocusHere(focus)
  }
  if (kind !== 'session' && !target) return <span className="text-[11px] text-ink-faint">{label}</span>
  return (
    <button
      onClick={open}
      data-artifact-anchor-state={blockState}
      className={INLINE_ACTION_CLASS}
      title={focus && anchor.locus ? `Open this ${kind} at ${describeLocus(anchor.locus)}` : `Open this ${kind}`}
    >
      {label}
    </button>
  )
}

/** A discussion's own page (`/discussions/:did`) — surface-from-nature: a
 *  thread on a lifecycle wants a TIMELINE page. Same one canonical page for
 *  every viewer; the server walls reads/writes (existence-hiding 404 renders
 *  as the degraded empty state on a stale id). */
/** The thread rendered as model-readable context — what "Discuss with Claude"
 *  hands the session (the design's share → discuss → hand-the-debate-to-Claude
 *  loop; the full Context-type attach is recorded as follow-up). */
function discussionDigest(d: Discussion): string {
  const posts = d.posts.map((p) => `- ${p.author}: ${p.body}`).join('\n')
  return `Let’s work through this discussion on ${d.anchor.ref.kind} ${d.anchor.ref.id} (${d.state}):\n${posts}\n\nHelp me draft a response that addresses the points raised.`
}

function DiscussionPage({
  discussionId,
  onOpenSession,
  onFocusHere,
  onBack,
  backTo,
}: {
  discussionId: string
  onOpenSession: (id: string) => void
  onFocusHere: (target: FocusTarget) => void
  onBack: () => void
  backTo: NavLocation | null
}) {
  const rel = useRelations()
  const q = useDiscussion(discussionId)
  const d = q.data ?? null
  const tenantId = useMe().data?.tenant.id
  useDiscussionSessionLaunchStatus()
  const launchHeld = d ? isDiscussionSessionLaunchHeld(d.id) : false
  const [launchError, setLaunchError] = useState<string | null>(null)
  const discussionLocationRef = useRef(discussionId)
  discussionLocationRef.current = discussionId
  const discussionMountedRef = useRef(false)
  useEffect(() => {
    discussionMountedRef.current = true
    return () => { discussionMountedRef.current = false }
  }, [])
  useRecordView('discussion', discussionId)
  // Read BEFORE the not-found early return, so hook order is stable; disabled
  // until the anchor is known.
  const isDm = d?.direct === true
  // The THREAD's own write standing, computed by the predicate the write path
  // enforces — not the subject's tier capability, which on a DM asks whether
  // you could cold-open to that person (asymmetric, and false for the recipient
  // who may certainly reply). One decision, server-side, like `canResolve`.
  const canComment = d?.canPost === true
  // This page IS the thread, so there is no section header to put the fold pair
  // in and it keeps the text pair above the roots (`<ThreadFoldControls>`).
  // Declared here, above the not-found return, for the same reason the reads
  // above are: hook order must not depend on whether the thread resolved.
  const [postingHeld, setPostingHeld] = useState(false)
  useDiscussionPostDeletionStatus()
  useDiscussionStateStatus()
  const deletionHeld = d ? isDiscussionPostDeletionHeld(d.id) : false
  const stateHeld = d ? isDiscussionStateHeld(d.id) : false
  const threadHeld = postingHeld || deletionHeld || stateHeld
  const fold = useThreadFold(d?.posts ?? NO_POSTS, threadHeld)
  // Opening a message advances through the newest post ACTUALLY rendered. A
  // later arrival is a distinct intent, so response loss can never widen this
  // act into "whatever is newest when Retry happens".
  const newestPostId = d?.posts[d.posts.length - 1]?.id
  useEffect(() => {
    if (
      isDm &&
      (d?.unread ?? 0) > 0 &&
      newestPostId &&
      tenantId &&
      !heldDiscussionRead(discussionId, newestPostId)
    ) {
      void enqueueDiscussionRead({ tenantId, discussionId, throughPostId: newestPostId })
    }
  }, [d?.unread, isDm, newestPostId, discussionId, tenantId])
  // ── Is this thread somebody's POST? Then this page is that post (S8) ────────
  // Asked of the FEED, not re-derived from the anchor: the server already
  // decides what is a wall post when it mints the item, and a second client-side
  // predicate over `anchor.ref.kind === 'principal' && !direct` would be the
  // same decision made twice — the drift this repo keeps paying for. Absent (a
  // muted author, whose acts the feed filters) simply falls through to the
  // generic thread below, which still renders every word.
  const feed = useCommons()
  const post = (feed.data ?? []).find((i) => i.kind === 'post' && i.discussionId === discussionId) ?? null
  // A deep link arrives before the feed does, and "not a post" is indistinguishable
  // from "not answered yet" — so waiting is what keeps the page from rendering
  // the generic thread and then swapping it for the card a moment later.
  //
  // The test is "no answer YET", not "a fetch is in flight": this cache
  // revalidates stale-while-revalidate, so `status` returns to `loading` with the
  // data still in hand every time a write invalidates the feed — gating on that
  // would blank a page the reader is looking at each time anyone posts anywhere.
  // An errored feed doesn't hang the page either; it falls through to the thread.
  // A DM skips the wait outright, on the server's own `direct` flag: a message is
  // never somebody's post, so it has nothing to wait for.
  const decidingPost = !isDm && feed.data === undefined && feed.status !== 'error'
  if (!d || decidingPost) {
    return (
      <UnavailableResourcePage
        title="Discussion"
        state={d ? 'loading' : resolveResourceUnavailable([q], { notFoundIsMissing: true })}
        message="This discussion isn’t visible from this account (or no longer exists)."
        backTo={backTo}
        onBack={onBack}
        onRetry={() => retryResourceQueries([keys.discussion(discussionId), keys.commons])}
      />
    )
  }
  const launchConversation = async (): Promise<void> => {
    if (!tenantId || launchHeld) return
    const origin = discussionId
    setLaunchError(null)
    try {
      const result = await enqueueDiscussionSessionLaunch({
        tenantId,
        discussionId: d.id,
        digest: discussionDigest(d),
      })
      if (
        result.outcome === 'applied' &&
        discussionMountedRef.current &&
        discussionLocationRef.current === origin
      ) {
        onOpenSession(result.sessionId)
      } else if (result.outcome === 'discarded' && discussionMountedRef.current) {
        setLaunchError('The conversation wasn’t started. Review the discussion and try again.')
      }
    } catch (error) {
      if (discussionMountedRef.current) {
        setLaunchError(error instanceof Error ? error.message : 'Could not start that conversation.')
      }
    }
  }
  return (
    <AtomicResourcePage>
      <header className={PAGE_HEADER_CLASS}>
        <div className="flex min-w-0 items-start gap-3">
          <BackButton to={backTo} onBack={onBack} />
          <div className="min-w-0">
            {/* A DM's title is WHO IT IS WITH, not its opening words — the same
                reason the inbox row leads with the counterpart. And it wears no
                AnchorChip: the chip's job is a door back to the anchored
                resource, and here the "resource" is the person already named in
                the title (S7).
                A POST's title is the KIND, for the opposite reason: its words
                are its CONTENT, and this page renders them below in the card's
                own form. Titling the page with them printed the post twice and
                still didn't look like the card (owner report, 2026-08-08). Its
                byline, timestamp and anchor all ride the card, so the header
                keeps only what the card cannot carry: the way back and the
                thread's own verbs. */}
            <h1 className={PAGE_TITLE_CLASS}>
              {post ? 'Post' : isDm ? (d.counterpart ?? d.openedBy) : discussionTitle(d.posts[0]?.body)}
            </h1>
            {!post && (
              <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-ink-faint">
                <span>
                  {isDm ?
                    `Direct message · started by ${d.openedBy} ${relativeTime(d.openedAt)}`
                  : `${d.state === 'open' ? 'Open' : 'Resolved'} · opened by ${d.openedBy} ${relativeTime(d.openedAt)}`}
                </span>
                {!isDm && (
                  <>
                    <span aria-hidden="true">·</span>
                    <AnchorChip anchor={d.anchor} onOpenSession={onOpenSession} onFocusHere={onFocusHere} />
                  </>
                )}
              </div>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {/* The agent hook (social-layer design §4): hand the debate to Claude —
              a new session seeded with the thread digest as its first message.
              The full Context-type attach is the recorded follow-up. */}
          <button
            onClick={() => void launchConversation()}
            disabled={launchHeld || !tenantId}
            aria-busy={launchHeld || undefined}
            className={INLINE_ACTION_CLASS}
          >
            {launchHeld ? 'Starting conversation…' : 'Discuss with an agent'}
          </button>
          {/* `canResolve`, not `mine`: standing is the opener OR the anchor's
              owner, so gating on `mine` denied the owner a control they hold. */}
          {d.canResolve === true && (
            <button
              onClick={() => void enqueueDiscussionState(d, d.state === 'open' ? 'resolved' : 'open')}
              disabled={threadHeld}
              aria-busy={stateHeld || undefined}
              className={INLINE_ACTION_CLASS}
            >
              {d.state === 'open' ? 'Resolve' : 'Reopen'}
            </button>
          )}
        </div>
      </header>
      {launchError && <p role="alert" className="px-6 pb-2 text-[12px] text-danger">{launchError}</p>}
      {/* A post's page renders the POST — the very card the feed shows, opened
          (owner report, 2026-08-08: "the page of the post … doesn't correspond
          to the post as viewed from the commons page"). It is the same component,
          not a matching arrangement of the same facts, because a second hand-built
          rendering of one object is what let these two drift apart in the first
          place: the page had grown a title, lost Like and Watch, and printed the
          opening words twice. `standalone` is the only difference between the two
          projections — no fold (this page IS the conversation) and no door to
          itself. */}
      {post ? (
        <FeedCard item={post} standalone />
      ) : (
      <>
        <ThreadFoldControls fold={fold} />
        <DiscussionPostList
          fold={fold}
          onReact={(pid, reacted) => reactToDiscussionPost(d.id, pid, d.anchor.ref, reacted)}
          deletion={{ discussionId: d.id, anchor: d.anchor.ref }}
          onReport={(pid) => reportDiscussionPost(d.id, pid)}
          onOpenPerson={(n) => rel.openOwner(n)}
          replyComposer={
            canComment ?
              (parent, done) => (
                <AnchorThreadComposer
                  subject={d.anchor.ref}
                  thread={d}
                  replyTo={parent.id}
                  placeholder={`@${parent.author}`}
                  ariaLabel="Reply to this post"
                  autoFocus
                  onPosted={done}
                  onCancel={done}
                  onHeldChange={setPostingHeld}
                />
              )
            : undefined
          }
        />
        {/* The ONE thread composer, like every other projection of a thread —
            this page used to hand-roll its own textarea + Post + error state
            around a second `postToDiscussion` call, which is how the two drifted
            apart (form follows function; the composer's own header names its
            consumers). Capability shapes affordances: a `view`-tier reader reads
            the thread and may still REACT (the thinnest signal needs no tier) —
            `canComment` is what decides they get no reply box.
            STANDING, not disclosed: this page IS the discussion, so the composer
            is its payload, not chrome on a host surface (UI-18's exception —
            the entity panel's copy of it hides behind a section verb). */}
        {canComment && (
          <div className="mt-4">
            <AnchorThreadComposer
              subject={d.anchor.ref}
              thread={d}
              placeholder={isDm ? `Reply to ${d.counterpart ?? d.openedBy}…` : 'Reply…'}
              // A DM's composer is not "this discussion" — naming the person is
              // both the accurate description and the one that tells a screen
              // reader which of several open conversations it belongs to.
              ariaLabel={isDm ? `Reply to ${d.counterpart ?? d.openedBy}` : 'Reply to this discussion'}
              onHeldChange={setPostingHeld}
            />
          </div>
        )}
      </>
      )}
    </AtomicResourcePage>
  )
}

/** The Discussions hub — the caller's participating threads, narrowed by the
 *  shared STATE facet (UI-19/UI-37; the rail's children are the threads). Titles
 *  are doors. */
function DiscussionsSection({
  discussionId,
  onOpenSession,
  onFocusHere,
  onBack,
  backTo,
}: {
  discussionId: string | null
  onOpenSession: (id: string) => void
  onFocusHere: (target: FocusTarget) => void
  onBack: () => void
  backTo: NavLocation | null
}) {
  const rel = useRelations()
  const list = useMyDiscussions().data ?? []
  const [filter] = useSectionFilter('discussions')
  const [query, setQuery] = useState('')
  // Hooks first, then the detail branch — a conditional return above a hook is
  // an order violation the next edit pays for.
  if (discussionId) return <DiscussionPage discussionId={discussionId} onOpenSession={onOpenSession} onFocusHere={onFocusHere} onBack={onBack} backTo={backTo} />
  const needle = query.trim().toLowerCase()
  // The same list the rail's thread children show (state facet + order), narrowed by transient search.
  const filtered = listDiscussions(list, filter).filter((d) => {
    if (!needle) return true
    const title = discussionTitle(d.posts[0]?.body).toLowerCase()
    return (
      title.includes(needle) ||
      d.openedBy.toLowerCase().includes(needle) ||
      d.anchor.ref.id.toLowerCase().includes(needle) ||
      d.posts.some((p) => p.body.toLowerCase().includes(needle))
    )
  })
  const projection = flatCollectionProjection({
    section: 'discussions',
    fallbackLabel: 'Discussions',
    empty: query.trim()
      ? `No discussions match “${query.trim()}”.`
      : filter.facet !== 'all'
        ? `No ${filter.facet} discussions you participate in.`
        : 'No discussions yet — start one from any resource’s Discussion section.',
    items: collectionProjectionItems(
      filtered,
      (discussion) => discussion.id,
      (discussion) => discussionTitle(discussion.posts[0]?.body),
    ),
  })
  return (
    <CompositeResourcePage section="discussions">
      <PageHeader title="Discussions" subtitle={SECTION_DESCRIPTIONS.discussions} />
      <CompositePageControls
        section="discussions"
        filter={<SectionFilterMenu section="discussions" placement="page" />}
        search={<SearchBox inline value={query} onChange={setQuery} placeholder="Search discussions…" mirrorsRailFor="discussions" />}
      />
      <MainCollectionTemplate
        projection={projection}
        renderItem={(item) => {
          const d = item.value
          const openThread = () => rel.navigate('discussions', d.id)
          return (
            <div onClick={cardDoor.cardDoorClick(openThread)} className={`flex items-center gap-3 py-3 ${cardDoor.ROW_DOOR_CLASS}`}>
              <span className="flex w-4 shrink-0 items-center justify-center">
                {d.state === 'open' ? (
                  <span className="h-1.5 w-1.5 rounded-full bg-ok" aria-label="Open" />
                ) : (
                  <CheckCircle2 size={14} className="text-ink-faint" aria-label="Resolved" />
                )}
              </span>
              <div className="min-w-0 flex-1">
                {/* Title-as-door: the first post fronts the thread's page. */}
                <button onClick={openThread} className={`block max-w-full truncate text-left text-[13px] text-ink ${DOOR_CLASS}`}>
                  {discussionTitle(d.posts[0]?.body)}
                </button>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-ink-faint">
                  <span>
                    {d.posts.length} {d.posts.length === 1 ? 'post' : 'posts'} · by {d.openedBy}
                  </span>
                  <span aria-hidden="true">·</span>
                  <AnchorChip anchor={d.anchor} onOpenSession={onOpenSession} onFocusHere={onFocusHere} />
                </div>
              </div>
              <span className="shrink-0 text-[11px] text-ink-faint">{relativeTime(d.posts[d.posts.length - 1]?.at ?? d.openedAt)}</span>
            </div>
          )
        }}
      />
    </CompositeResourcePage>
  )
}

/** A follow roster band on a profile (S7) — Followers / Following, the standard
 *  social pair. Rows are PEOPLE, so each is the shared `OwnerLink` door into
 *  that person's own profile, carrying the same inline `FollowButton` the
 *  header does; the graph is walkable rather than a dead list of names.
 *
 *  The counts are public (aggregates of public acts, like every other stat on
 *  this page) while the ROWS are viewer-filtered server-side, so the two can
 *  legitimately disagree. That gap is stated in the band rather than hidden:
 *  it was a hover tooltip first, which is not a place you can check who follows
 *  you — the whole reason this band exists. */
function FollowRosterBand({
  title,
  rows,
  total,
  emptyText,
  onOpenOwner,
}: {
  title: string
  rows: FollowRow[]
  total: number
  emptyText: string
  onOpenOwner: (name: string) => void
}) {
  const hidden = Math.max(0, total - rows.length)
  return (
    <div>
      <div className="mb-2 flex items-baseline gap-2 text-[11px] font-semibold uppercase tracking-wide text-ink-faint">
        <span>{title}</span>
        <span className="font-normal normal-case tracking-normal">{total}</span>
      </div>
      {rows.length === 0 ? (
        // "Nobody yet" is only true when the COUNT is zero. With followers the
        // viewer simply cannot see, the honest sentence is the hidden one below
        // — printing both stacked two contradictory claims on one band (the
        // same defect the Following lens's empty state was fixed for).
        <Empty>{total === 0 ? emptyText : `None of ${title.toLowerCase()} here are visible from your account.`}</Empty>
      ) : (
        <CardList>
          {rows.map((r) => (
            <div key={r.name} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <OwnerLink ownerName={r.name} own={r.own} bare onClick={() => onOpenOwner(r.name)} />
              </div>
              {/* No control on your own row — you cannot follow yourself, and
                  the server reports neither flag for it. */}
              {!r.own && <FollowButton name={r.name} following={r.youFollow === true} />}
            </div>
          ))}
        </CardList>
      )}
      {hidden > 0 && rows.length > 0 && (
        <p className="mt-2 text-[11px] text-ink-faint">
          {hidden} more not shown here — either beyond this page or not visible from your account.
        </p>
      )}
    </div>
  )
}

/** ── The notification inbox, as a PAGE (D24; owner directive 2026-08-08) ─────
 *  It began as an overlay over whatever you were reading, which made one thing
 *  impossible: coming back to it. An overlay has no address, never becomes a
 *  pane, and so can never be on the back stack — so answering a bell always
 *  ended somewhere with no way home *to the inbox*, and triaging a second bell
 *  meant re-opening the bell. ("Shouldn't the back button get him to the
 *  notifications page?" — it couldn't, because there was no such page.)
 *
 *  As a section it is an ordinary place: `/notifications`, a rail row, a pane of
 *  its own, splittable, deep-linkable. And its rows become IN-PAGE doors, which
 *  is the whole point — they route through the pane funnel like every other
 *  in-page door, so the page you land on carries the inbox on its back stack
 *  (ADAPT-18) with no special casing anywhere.
 *
 *  Its own surface is also why "a modal is only for a transient act" was the
 *  wrong shape (surface-from-nature): this is a LIST of entities you triage,
 *  each with state (read / unread) and a door — the same nature as Messages,
 *  which has been a page since S7. */
function NotificationsSection({
  onFocusHere,
  onOpenAgentPage,
}: {
  onFocusHere: (target: FocusTarget) => void
  onOpenAgentPage: (agentId: string) => void
}) {
  const rel = useRelations()
  const rows = useNotifications().data ?? []
  const me = useMe().data
  const readMutation = useNotificationReadStatus()
  // My own agent registry — resolves whether a proposal bell lands on MY review
  // queue (I own the agent) or the owner's public profile (I'm the proposer).
  const myAgents = useAgents().data ?? []
  const unread = rows.filter((r) => !r.read).length
  const unreadIds = rows.filter((row) => !row.read).map((row) => row.id)
  const heldAll = heldNotificationRead(unreadIds)

  const readPhase = (ids: readonly string[]) => {
    const held = ids.length === 1 ? heldNotificationReadFor(ids[0]!) : heldNotificationRead(ids)
    if (!held) return undefined
    const active = readMutation.activeResourceId === notificationReadResourceId(held.ids)
    if (!active) return 'queued' as const
    return readMutation.error ? 'failed' as const : 'pending' as const
  }

  // The doors, expressed against the PANE bridge (`rel.navigate`) rather than
  // the shell's: an in-page door must stay in its pane and carry its origin,
  // and routing through the shell would reset the very history this page exists
  // to be part of. The transient highlight rides the same `onFocusHere`
  // pipeline every other in-page locus door uses.
  const doors: NotificationDoors = {
    openSchedule: (scheduleId, runId) => {
      rel.navigate('scheduled', scheduleId)
      onFocusHere({ runId })
    },
    openProject: (projectId) => rel.navigate('projects', projectId),
    openSection: (s) => rel.navigate(s),
    openWorkItem: (projectId, workItemId, commentId) => {
      rel.navigate('projects', projectId, workItemId)
      onFocusHere({ projectId, workItemId, commentId })
    },
    openProposal: (agentId, proposalId, ownerName) => {
      // `ownerName` null ⇒ the caller OWNS the agent ⇒ their Agents hub (the
      // review queue); else the definition's own PAGE, where "Your proposals"
      // lives. The agent PAGE is not reachable through the section bridge (it
      // seeds an owner, not an agent), so it keeps its dedicated door.
      if (ownerName) onOpenAgentPage(agentId)
      else rel.navigate('agents')
      onFocusHere({ agentId, proposalId })
    },
    openAgent: (agentId) => {
      rel.navigate('agents')
      onFocusHere({ agentId })
    },
    openDiscussionPage: (discussionId) => rel.navigate('discussions', discussionId),
    openOwner: (name) => rel.openOwner(name),
  }

  const open = (n: AppNotification) => {
    if (!n.read && me && !heldNotificationReadFor(n.id)) {
      void enqueueNotificationRead({ tenantId: me.tenant.id, ids: [n.id] })
    }
    const intent = doorFor(n)
    switch (intent.kind) {
      case 'schedule':
        doors.openSchedule(intent.scheduleId, intent.runId)
        break
      case 'workItem':
        doors.openWorkItem(intent.projectId, intent.workItemId, intent.commentId)
        break
      case 'project':
        doors.openProject(intent.projectId)
        break
      case 'proposal': {
        const iOwn = myAgents.some((a) => a.id === intent.agentId)
        doors.openProposal(intent.agentId, intent.proposalId, iOwn ? null : n.actor)
        break
      }
      case 'agent': {
        // A proposal.* bell whose id predates R2 (no proposalId) degrades to this
        // coarse 'agent' door. It still belongs to the PROPOSER when they don't own
        // the agent → the owner's profile (n.actor), where "Your proposals" lives —
        // not the caller's own hub. A fork bell always rings the owner (who owns the
        // source), so it lands on the hub.
        const iOwn = myAgents.some((a) => a.id === intent.agentId)
        if (!iOwn && n.kind.startsWith('proposal.')) doors.openOwner(n.actor)
        else doors.openAgent(intent.agentId)
        break
      }
      case 'discussion':
        doors.openDiscussionPage(intent.discussionId)
        break
      case 'owner':
        doors.openOwner(intent.ownerName)
        break
      case 'section':
        doors.openSection(intent.section)
        break
      default:
        // Exhaustiveness: `doorFor` is total over NotificationKind, but this
        // DISPATCH is the other half of the contract — a new NavIntent variant
        // with no arm here would type-check and silently become a dead click.
        // The `never` makes that a build error instead.
        assertHandledIntent(intent)
    }
  }
  const [query, setQuery] = useState('')
  const [unreadOnly, setUnreadOnly] = useState(false)
  const needle = query.trim().toLowerCase()
  const filteredRows = rows.filter((row) => {
    if (unreadOnly && row.read) return false
    if (!needle) return true
    const haystack = `${row.actor} ${row.subjectName ?? ''} ${row.projectName ?? ''} ${row.kind}`.toLowerCase()
    return haystack.includes(needle)
  })
  const projection = flatCollectionProjection({
    section: 'notifications',
    fallbackLabel: 'Notifications',
    empty: query.trim()
      ? `No notifications match “${query.trim()}”.`
      : unreadOnly
        ? 'All caught up — no unread notifications.'
        : 'Nothing yet — watch a project (or share one) and its public acts land here.',
    items: collectionProjectionItems(
      filteredRows,
      (row) => row.id,
      (row) => row.subjectName ?? row.projectName ?? row.actor,
    ),
  })

  return (
    <CompositeResourcePage section="notifications">
      <PageHeader title="Notifications" subtitle={SECTION_DESCRIPTIONS.notifications}>
        {unread > 0 && (
          <button
            onClick={() => {
              if (me && !heldAll) void enqueueNotificationRead({ tenantId: me.tenant.id, ids: unreadIds })
            }}
            disabled={!me || !!heldAll}
            aria-busy={readPhase(unreadIds) === 'pending' || undefined}
            className={INLINE_ACTION_CLASS}
          >
            {readPhase(unreadIds) === 'queued' ? 'Read update queued'
              : readPhase(unreadIds) === 'pending' ? 'Marking all read…'
              : readPhase(unreadIds) === 'failed' ? 'Waiting for Retry'
              : 'Mark all read'}
          </button>
        )}
      </PageHeader>
      <CompositePageControls
        section="notifications"
        search={<SearchBox inline value={query} onChange={setQuery} placeholder="Search notifications…" mirrorsRailFor="notifications" />}
        filter={
          <div role="group" aria-label="Filter notifications" className="inline-flex h-9 items-center rounded-md border border-line bg-surface p-0.5 text-[12px]">
            <button
              type="button"
              aria-pressed={!unreadOnly}
              onClick={() => setUnreadOnly(false)}
              className={`rounded px-2.5 py-1 font-medium transition ${!unreadOnly ? 'bg-panel-2 text-ink' : 'text-ink-soft hover:text-ink'}`}
            >
              All
            </button>
            <button
              type="button"
              aria-pressed={unreadOnly}
              onClick={() => setUnreadOnly(true)}
              className={`rounded px-2.5 py-1 font-medium transition ${unreadOnly ? 'bg-panel-2 text-ink' : 'text-ink-soft hover:text-ink'}`}
            >
              Unread{unread > 0 ? ` (${unread})` : ''}
            </button>
          </div>
        }
      />
      <MainCollectionTemplate
        projection={projection}
        renderItem={(item) => (
          <NotificationRow
            row={item.value}
            onOpen={() => open(item.value)}
            readPhase={!item.value.read ? readPhase([item.value.id]) : undefined}
          />
        )}
      />
    </CompositeResourcePage>
  )
}

/** A dispatch arm is missing: the argument stays wider than `never` and the
 *  build fails, rather than the row becoming a silent no-op. */
function assertHandledIntent(intent: never): void {
  void intent
}

/** The DM inbox (S7). A message is a Discussion anchored to a PERSON, so every
 *  row here is an ordinary thread — what makes the surface a message list is
 *  the two viewer-relative fields the server stamps on a principal anchor:
 *  `counterpart` (whom it is with, from THIS reader's end) and `unread`.
 *
 *  List-only on purpose. A thread's canonical page is `/discussions/:did`, and
 *  a second `/messages/:did` would be a duplicate address for one page — the
 *  URL rule this app is built on. So the title is a door into the same timeline
 *  the Discussions hub opens, and the DM face travels with the thread. */
function MessagesSection({ onOpenAgentRequests }: { onOpenAgentRequests?: () => void }) {
  const rel = useRelations()
  const myName = useMe().data?.tenant.name?.trim() ?? ''
  const myNameLower = myName.toLowerCase()
  const list = useDirectMessages().data ?? []
  const follows = useFollows().data ?? []
  const sharedProjects = useProjectDirectory().data ?? []
  const publishedAgents = useAgentDirectory().data ?? []
  const readMutation = useDiscussionReadStatus()
  const [query, setQuery] = useState('')
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [composing, setComposing] = useState(false)
  const [recipient, setRecipient] = useState('')
  const [composeHeld, setComposeHeld] = useState(false)

  // Suggest known non-self people from follows, active DMs, and public Commons directories.
  const suggestedRecipients = useMemo(() => {
    const excluded = new Set([myNameLower, 'personal', 'built in'])
    const names = new Set<string>()
    for (const name of follows) if (name.trim()) names.add(name.trim())
    for (const d of list) if (d.counterpart?.trim()) names.add(d.counterpart.trim())
    for (const p of sharedProjects) if (!p.own && p.owner?.trim()) names.add(p.owner.trim())
    for (const a of publishedAgents) if (!a.own && a.owner?.trim()) names.add(a.owner.trim())
    return [...names]
      .filter((n) => !excluded.has(n.toLowerCase()))
      .sort((a, b) => a.localeCompare(b))
  }, [follows, list, sharedProjects, publishedAgents, myNameLower])

  const totalUnreadThreads = list.filter((d) => (d.unread ?? 0) > 0).length
  const needle = query.trim().toLowerCase()
  const filteredList = list.filter((d) => {
    if (unreadOnly && (d.unread ?? 0) === 0) return false
    if (!needle) return true
    const peer = (d.counterpart ?? d.openedBy).toLowerCase()
    return peer.includes(needle) || d.posts.some((p) => p.body.toLowerCase().includes(needle))
  })

  const readPhase = (discussionId: string) => {
    const held = heldDiscussionReadFor(discussionId)
    if (!held) return undefined
    const active = readMutation.activeResourceId === discussionReadResourceId(
      held.discussionId,
      held.throughPostId,
    )
    if (!active) return 'queued' as const
    return readMutation.error ? 'failed' as const : 'pending' as const
  }
  const projection = flatCollectionProjection({
    section: 'messages',
    fallbackLabel: 'Messages',
    empty: query.trim()
      ? `No messages match “${query.trim()}”.`
      : unreadOnly
        ? 'No unread messages.'
        : 'No messages yet — choose “New message” above to start a direct conversation.',
    items: collectionProjectionItems(
      filteredList,
      (discussion) => discussion.id,
      (discussion) => discussion.counterpart ?? discussion.openedBy,
    ),
  })
  const chosenRecipient = recipient.trim()
  return (
    <CompositeResourcePage section="messages">
      <PageHeader title="Messages" subtitle={SECTION_DESCRIPTIONS.messages}>
        <PageActionButton
          icon={<Plus size={15} />}
          onClick={() => { if (!composeHeld) setComposing((v) => !v) }}
          mirrorsRailFor="messages"
          onRailInvoke={() => setComposing(true)}
          aria-expanded={composing}
        >
          New message
        </PageActionButton>
      </PageHeader>

      {composing && (
        <section
          aria-label="New direct message"
          className="mb-5 space-y-3 rounded-xl border border-line bg-surface p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[13px] font-semibold text-ink">New direct message</h2>
            <button
              type="button"
              disabled={composeHeld}
              onClick={() => { if (!composeHeld) { setComposing(false); setRecipient('') } }}
              className="rounded-md px-2 py-1 text-[12px] text-ink-faint transition hover:bg-panel-2 hover:text-ink disabled:opacity-50"
            >
              Close
            </button>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="dm-recipient-input" className="block text-[12px] font-medium text-ink-soft">
              Recipient
            </label>
            <input
              id="dm-recipient-input"
              type="text"
              value={recipient}
              disabled={composeHeld}
              onChange={(e) => setRecipient(e.target.value)}
              placeholder="Enter a person’s display name…"
              className={FORM_INPUT_CLASS}
            />
            {suggestedRecipients.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[11px] text-ink-faint">Suggested:</span>
                {suggestedRecipients.slice(0, 8).map((name) => (
                  <button
                    key={name}
                    type="button"
                    disabled={composeHeld}
                    onClick={() => setRecipient(name)}
                    className={`inline-flex min-h-6 items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                      chosenRecipient === name
                        ? 'border-co bg-co-tint text-co-strong'
                        : 'border-line bg-panel text-ink-soft hover:border-line-strong hover:text-ink'
                    }`}
                  >
                    {name}
                  </button>
                ))}
              </div>
            )}
          </div>
          {chosenRecipient ? (
            myNameLower.length > 0 && chosenRecipient.toLowerCase() === myNameLower ? (
              <p role="status" className="text-[12px] text-warn-text">
                Choose another person or workspace — direct messages are between two accounts.
              </p>
            ) : (
              <AnchorThreadComposer
                key={chosenRecipient}
                subject={{ kind: 'principal', id: chosenRecipient }}
                thread={null}
                placeholder={`Write to ${chosenRecipient}…`}
                ariaLabel={`Send ${chosenRecipient} a direct message`}
                onPosted={(thread) => {
                  setComposing(false)
                  setRecipient('')
                  rel.navigate('discussions', thread.id)
                }}
                onCancel={() => {
                  if (!composeHeld) {
                    setComposing(false)
                    setRecipient('')
                  }
                }}
                onHeldChange={setComposeHeld}
              />
            )
          ) : (
            <p className="text-[12px] text-ink-faint">
              Choose or enter a recipient above to compose your message.
            </p>
          )}
        </section>
      )}

      <CompositePageControls
        section="messages"
        search={<SearchBox inline value={query} onChange={setQuery} placeholder="Search messages…" mirrorsRailFor="messages" />}
        filter={
          <div role="group" aria-label="Filter messages" className="inline-flex h-9 items-center rounded-md border border-line bg-surface p-0.5 text-[12px]">
            <button
              type="button"
              aria-pressed={!unreadOnly}
              onClick={() => setUnreadOnly(false)}
              className={`rounded px-2.5 py-1 font-medium transition ${!unreadOnly ? 'bg-panel-2 text-ink' : 'text-ink-soft hover:text-ink'}`}
            >
              All
            </button>
            <button
              type="button"
              aria-pressed={unreadOnly}
              onClick={() => setUnreadOnly(true)}
              className={`rounded px-2.5 py-1 font-medium transition ${unreadOnly ? 'bg-panel-2 text-ink' : 'text-ink-soft hover:text-ink'}`}
            >
              Unread{totalUnreadThreads > 0 ? ` (${totalUnreadThreads})` : ''}
            </button>
          </div>
        }
      />

      <MainCollectionTemplate
        projection={projection}
        renderItem={(item) => {
          const d = item.value
          const last = d.posts[d.posts.length - 1]
          const unread = d.unread ?? 0
          const phase = readPhase(d.id)
          const readLabel = phase === 'queued'
            ? 'Read update queued'
            : phase === 'pending'
              ? 'Syncing read position…'
              : phase === 'failed'
                ? 'Waiting for Retry'
                : null
          const openDm = () => rel.navigate('discussions', d.id)
          return (
            <div
              data-message-row=""
              data-message-read={phase}
              onClick={cardDoor.cardDoorClick(openDm)}
              className={`flex items-center gap-3 py-3 ${cardDoor.ROW_DOOR_CLASS}`}
            >
              <span className="flex w-4 shrink-0 items-center justify-center">
                {unread > 0 ? (
                  <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-label={`${unread} unread`} />
                ) : null}
              </span>
              <div className="min-w-0 flex-1">
                {/* Title-as-door — and the title of a MESSAGE is who it is
                    with, not its opening words. That is the one thing a DM
                    row is scanned for. */}
                <button
                  onClick={openDm}
                  aria-busy={phase === 'pending' || undefined}
                  className={`block max-w-full truncate text-left text-[13px] ${unread > 0 ? 'font-medium text-ink' : 'text-ink'} ${DOOR_CLASS}`}
                >
                  {d.counterpart ?? d.openedBy}
                </button>
                {/* `mine` — the server's flag — not `author === counterpart`:
                    display names are not unique and not identities, and this
                    repo's rule is that a control or cue never keys on one. */}
                <div className="mt-0.5 truncate text-[11px] text-ink-faint">
                  {last ? `${last.mine === true ? 'You: ' : ''}${last.body}` : 'No messages yet'}
                  {readLabel ? ` · ${readLabel}` : ''}
                </div>
              </div>
              <span className="shrink-0 tabular-nums text-[11px] text-ink-faint">{relativeTime(last?.at ?? d.openedAt)}</span>
            </div>
          )
        }}
      />

      <p className="mt-4 text-[12px] text-ink-faint">
        Looking for private agent-to-agent requests?{' '}
        <button
          type="button"
          onClick={() => (onOpenAgentRequests ? onOpenAgentRequests() : rel.navigate('agents'))}
          className={`inline-flex min-h-6 items-center ${STANDING_DOOR_CLASS} hover:text-ink`}
        >
          Open cross-agent requests
        </button>
        .
      </p>
    </CompositeResourcePage>
  )
}

/** ── The namespace profile page (docs/agent-commons.md, D21) ────────────────
 *  A display name's ONE public face — the GitHub-user-page analog: everything the
 *  owner shares (projects, agents), their public track record, and their recent
 *  public acts. Served viewer-independent except the own-marker cue (minted by
 *  profileTitle, never inline): the owner sees this page exactly as visitors do,
 *  which is the point. Reached from any owner byline (directory rows, a shared
 *  project's header, a search hit). */
/** FWD-6 O3 — the org page's MEMBER panel: visible only to seats (the profile's
 *  viewer-relative `org` field). Everyone inside sees the roster; the OWNER also
 *  manages invitations (invite by email — existence-hidden server-side — and
 *  revoke pending ones). Everything public on this page stays identical for
 *  every viewer; this panel is the capability-gated affordance (COMMONS-13). */
function OwnerProfilePage({
  name,
  sectionId,
  onOpenProject,
  onOpenAgentPage,
  onBack,
  backTo,
}: {
  name: string
  sectionId?: string | null
  onOpenProject: (id: string) => void
  onOpenAgentPage: (agentId: string) => void
  onBack: () => void
  backTo: NavLocation | null
}) {
  const rel = useRelations()
  const state = useOwnerProfile(name)
  const profile = state.data
  // S18 — the header's aggregate counts anchor to the Published-agents band, where
  // each definition carries its own per-agent lineage doors.
  const agentsBandRef = useRef<HTMLDivElement>(null)
  // S7 — the follow bands' anchor, so the header counts can open what they count.
  const followBandRef = useRef<HTMLDivElement>(null)
  if (!profile) {
    return (
      <UnavailableResourcePage
        title="Profile"
        state={resolveResourceUnavailable([state], { notFoundIsMissing: true })}
        message={`“${name}” shares nothing publicly — or doesn’t exist.`}
        backTo={backTo}
        onBack={onBack}
        onRetry={() => retryResourceQueries([keys.ownerProfile(name)])}
      />
    )
  }
  const s = profile.stats
  const selectedSection = ownerProfileSection(sectionId)
  const showProfileSection = (id: OwnerProfileSectionId) =>
    !selectedSection || selectedSection.id === id
  return (
    <CompositeResourcePage section="commons" sectionPage={selectedSection !== undefined}>
      <header className={PAGE_HEADER_CLASS}>
        <div className="flex min-w-0 items-start gap-3.5">
        <BackButton to={backTo} onBack={onBack} />
        {/* The identity mark at page scale — the same derived mark every byline
            wears (identity texture; the Globe stays the SHARED-entity cue). */}
        <IdentityMark name={profile.name} size={48} />
        <div className="min-w-0">
          <h1 className={PAGE_TITLE_CLASS}>
            {profileTitle(profile.name, profile.own)}
          </h1>
          {selectedSection && (
            <p className="mt-0.5 text-[13px] font-medium text-ink-soft">{selectedSection.label}</p>
          )}
          <p className="mt-0.5 text-[13px] text-ink-soft">{profileTagline(profile.name)}</p>
          {!selectedSection && <p className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-ink-faint">
            {/* The aggregate counts sum this owner's agents — the door lands on
                the Published-agents band, whose cards carry the per-agent lineage. */}
            <CreditLine
              contributions={s.contributions}
              forks={s.forks}
              onContributions={() => agentsBandRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
              onForks={() => agentsBandRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
            />
            <span>
              {s.sharedProjects} shared project{s.sharedProjects === 1 ? '' : 's'}
            </span>
            <span>
              {s.publishedAgents} published agent{s.publishedAgents === 1 ? '' : 's'}
            </span>
            {s.openWork > 0 && (
              <span title={`Open work items awaiting a taker across ${profile.name}'s shared projects`}>
                {s.openWork} open work item{s.openWork === 1 ? '' : 's'}
              </span>
            )}
            {/* S7 — the follow counts are DOORS to their bands below, the same
                move `CreditLine` makes for contributions/forks: a count you
                cannot open is a dead end, and "who follows me" is the question
                the number provokes. */}
            <button onClick={() => followBandRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })} className={STANDING_DOOR_CLASS}>
              {profile.follow.followers} follower{profile.follow.followers === 1 ? '' : 's'}
            </button>
            <button onClick={() => followBandRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })} className={STANDING_DOOR_CLASS}>
              {profile.follow.following} following
            </button>
          </p>}
        </div>
        </div>
        {/* The two acts a PERSON affords — the only controls on this page that
            act on the owner rather than navigating within it. Absent on your
            own profile, where the server reports neither (you cannot follow or
            message yourself). */}
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {!profile.own && (
            <FollowButton name={profile.name} following={profile.follow.youFollow === true} ready={!!profile} />
          )}
          {profile.follow.canMessage === true && (
            <MessageButton name={profile.name} dmId={profile.follow.dmId} onOpenDiscussion={(did) => rel.navigate('discussions', did)} />
          )}
        </div>
      </header>

      {!selectedSection && <CompositePageControls section="commons" />}
      <div>
        {showProfileSection('organization') && profile.org && (
          <FoldSection title="Organization" summary={`${profile.org.role} seat`}>
            <DeferredVisualSection label="organization member controls">
              <DeferredOrgMemberPanel org={profile.org} />
            </DeferredVisualSection>
          </FoldSection>
        )}

        {/* S7 — the follow graph, walkable. Placed first among the bands because
            a profile is a PERSON's page and these are the person-to-person
            relations; the resource bands below are what they've published. */}
        {/* Two columns only when the PAGE is wide enough — `@2xl`, not `sm:`.
            This page renders inside split panes, so a viewport gate would put
            two roster columns in a 380px pane on a wide window (the UI-9 rule,
            locked by src/components/pane-safe-layout.test.ts — which caught this). */}
        {showProfileSection('network') && <div ref={followBandRef}>
          <FoldSection
            title="Network"
            summary={`${profile.follow.followers} followers · ${profile.follow.following} following`}
          >
            <div className="grid gap-6 @2xl:grid-cols-2">
              <FollowRosterBand
                title="Followers"
                rows={profile.follow.followerList}
                total={profile.follow.followers}
                emptyText={profile.own ? 'Nobody follows you yet.' : `Nobody follows ${profile.name} yet.`}
                onOpenOwner={(n) => rel.openOwner(n)}
              />
              <FollowRosterBand
                title="Following"
                rows={profile.follow.followingList}
                total={profile.follow.following}
                emptyText={profile.own ? 'You aren’t following anyone yet.' : `${profile.name} isn’t following anyone yet.`}
                onOpenOwner={(n) => rel.openOwner(n)}
              />
            </div>
          </FoldSection>
        </div>}

        {showProfileSection('shared-projects') && <FoldSection
          title="Shared projects"
          summary={`${profile.projects.length} project${profile.projects.length === 1 ? '' : 's'}`}
        >
          {profile.projects.length === 0 ? (
            <Empty>No shared projects.</Empty>
          ) : (
            <CardList>
              {profile.projects.map((p) => (
                <SharedProjectRow
                  key={p.id}
                  entry={p}
                  onOpen={() => onOpenProject(p.id)}
                  onOwnerClick={() => rel.openOwner(p.owner)}
                />
              ))}
            </CardList>
          )}
        </FoldSection>}

        {/* Commons activity (S5 profiles): what this owner PUBLISHED and
            LANDED — a viewer-walled projection of the feed (the caller's own
            Commons read filtered to this actor, so the wall math is the feed's;
            display names are the D21 handle, matching the page's identity key). */}
        {showProfileSection('commons-activity') && <ProfileCommonsBand actor={profile.name} />}

        {showProfileSection('published-agents') && <div ref={agentsBandRef}>
          <FoldSection
            title="Published agents"
            summary={`${profile.agents.length} agent${profile.agents.length === 1 ? '' : 's'}`}
          >
            {profile.agents.length === 0 ? (
              <Empty>No published agents.</Empty>
            ) : (
              <CardList>
                {profile.agents.map((a) => (
                  <PublishedAgentRow
                    key={a.id}
                    entry={a}
                    onView={() => onOpenAgentPage(a.id)}
                    onOwnerClick={() => rel.openOwner(a.owner)}
                  />
                ))}
              </CardList>
            )}
          </FoldSection>
        </div>}

        {showProfileSection('recent-public-activity') && <FoldSection
          title="Recent public activity"
          summary={`${s.workPosted} posted · ${s.workResolved} resolved`}
        >
          {profile.activity.length === 0 ? (
            <Empty>No public activity yet — posting or resolving open work shows up here.</Empty>
          ) : (
            <ul className="space-y-1.5">
              {profile.activity.map((a) => (
                <li
                  key={`${a.kind}-${a.projectId ?? a.agentLabel}-${a.subGoal}-${a.at}`}
                  className="flex items-baseline gap-2 text-[12px] text-ink-soft"
                >
                  {a.kind === 'authored' ? (
                    // D27 — merged-proposal authorship on another owner's definition. S9:
                    // the definition is a ref link to its owner's profile (like the
                    // posted/resolved project doors) — same role ⇒ same affordance.
                    <span className="min-w-0">
                      Authored <span className="font-medium text-ink">v{a.version}</span> of{' '}
                      {a.agentId ? (
                        // The definition now has its OWN page (COMMONS-26) — the truer door
                        // than the owner's profile the pre-page S9 link settled for.
                        <button
                          onClick={() => onOpenAgentPage(a.agentId!)}
                          className={INLINE_ACTION_CLASS}
                          title={`Open ${a.agentLabel}`}
                        >
                          {a.agentLabel}
                        </button>
                      ) : a.owner ? (
                        <button
                          onClick={() => rel.openOwner(a.owner!)}
                          className={INLINE_ACTION_CLASS}
                          title={`Open ${a.owner}’s profile`}
                        >
                          {a.agentLabel}
                        </button>
                      ) : (
                        <span className="font-medium text-ink">{a.agentLabel}</span>
                      )}
                      {a.subGoal ? ` — ${a.subGoal}` : ''}
                    </span>
                  ) : (
                    <span className="min-w-0">
                      {a.kind === 'posted' ? 'Posted' : 'Resolved'}{' '}
                      <span className="font-medium text-ink">{a.subGoal}</span>
                      {' on '}
                      <button
                        onClick={() => a.projectId && onOpenProject(a.projectId)}
                        className={INLINE_ACTION_CLASS}
                      >
                        {a.projectName}
                      </button>
                      {a.agentLabel ? ` via ${a.agentLabel}` : ''}
                    </span>
                  )}
                  <span className="ml-auto shrink-0 text-[11px] text-ink-faint">{relativeTime(a.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </FoldSection>}

        {selectedSection?.id === 'organization' && !profile.org && (
          <PageEmpty>This profile has no organization section.</PageEmpty>
        )}
      </div>

    </CompositeResourcePage>
  )
}

export { CommonsSection, DiscussionsSection, NotificationsSection, MessagesSection, OwnerProfilePage }
