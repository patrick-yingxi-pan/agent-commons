import { useCallback, useEffect, useState } from 'react'
import { FileCode2, GitCompare, RefreshCw, SquareTerminal } from 'lucide-react'
import type { FsGitStatus } from '../../../contract/fs'
import { fetchRepoGitStatus } from '../../api/repoGitStatus'
import { SPINNER_CLASS } from '../../lib/spinner'
import type { DiffLine, FileNode } from '../../types'

type Tab = 'files' | 'diff' | 'terminal'

export function CodePanel({
  files,
  diff,
  terminal,
  branch,
  repoPath,
  sourceId,
}: {
  files: FileNode[]
  diff: DiffLine[]
  terminal: string[]
  branch: string
  repoPath?: string
  sourceId?: string
}) {
  const [tab, setTab] = useState<Tab>('diff')
  const [liveStatus, setLiveStatus] = useState<FsGitStatus | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshNonce, setRefreshNonce] = useState(0)

  const trimmedRepoPath = repoPath?.trim() ?? ''

  useEffect(() => {
    if (!trimmedRepoPath) {
      setLiveStatus(null)
      setRefreshing(false)
      return
    }
    const controller = new AbortController()
    setRefreshing(true)
    void fetchRepoGitStatus(trimmedRepoPath, sourceId, controller.signal).then((next) => {
      if (controller.signal.aborted) return
      setLiveStatus(next)
      setRefreshing(false)
    })
    return () => controller.abort()
  }, [trimmedRepoPath, sourceId, refreshNonce])

  const handleRefresh = useCallback(() => {
    setRefreshNonce((n) => n + 1)
  }, [])

  const isLive = liveStatus?.live === true
  const effectiveBranch = isLive ? liveStatus.branch : branch
  const effectiveFiles = isLive ? liveStatus.files : files
  const effectiveDiff = isLive ? liveStatus.diff : diff

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-center gap-1 border-b border-line px-2 py-1.5">
        <TabButton active={tab === 'files'} onClick={() => setTab('files')} icon={<FileCode2 size={13} />}>
          Files
        </TabButton>
        <TabButton active={tab === 'diff'} onClick={() => setTab('diff')} icon={<GitCompare size={13} />}>
          Diff
        </TabButton>
        <TabButton
          active={tab === 'terminal'}
          onClick={() => setTab('terminal')}
          icon={<SquareTerminal size={13} />}
        >
          Terminal
        </TabButton>
        <div className="ml-auto flex items-center gap-1.5">
          {isLive && (
            <span
              className="inline-flex items-center gap-1 rounded-full bg-added-bg px-2 py-0.5 text-[10px] font-medium text-added"
              title="Live Git working tree status"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-added" aria-hidden="true" />
              Live
            </span>
          )}
          {trimmedRepoPath && (
            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing}
              aria-label="Refresh repository Git status"
              title="Refresh Git status"
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-ink-soft transition hover:bg-surface/60 hover:text-ink disabled:opacity-50"
            >
              <RefreshCw size={12} className={refreshing ? SPINNER_CLASS : ''} />
            </button>
          )}
          <span className="inline-flex items-center gap-1 rounded-full bg-cap-repo-tint px-2 py-0.5 text-[11px] font-medium text-cap-repo">
            {effectiveBranch}
          </span>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        {tab === 'files' && <FilesView files={effectiveFiles} />}
        {tab === 'diff' && <DiffView diff={effectiveDiff} />}
        {tab === 'terminal' && <TerminalView lines={terminal} />}
      </div>
    </div>
  )
}

function TabButton({
  active,
  onClick,
  icon,
  children,
}: {
  active: boolean
  onClick: () => void
  icon: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[12px] font-medium transition ${
        active ? 'bg-surface text-ink ring-1 ring-line-strong' : 'text-ink-soft hover:bg-surface/60'
      }`}
    >
      {icon}
      {children}
    </button>
  )
}

function FilesView({ files }: { files: FileNode[] }) {
  const statusMeta = {
    added: { label: 'A', cls: 'text-added bg-added-bg' },
    modified: { label: 'M', cls: 'text-cap-repo bg-cap-repo-tint' },
    unchanged: { label: '·', cls: 'text-ink-faint bg-panel-2' },
  } as const
  return (
    <div className="p-2">
      {files.map((f) => {
        const meta = statusMeta[f.status]
        const parts = f.path.split('/')
        const name = parts.pop()
        return (
          <div key={f.path} className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-surface/60">
            <span
              className={`flex h-4 w-4 items-center justify-center rounded text-[10px] font-semibold ${meta.cls}`}
            >
              {meta.label}
            </span>
            <span className="truncate font-mono text-[12px] text-ink">
              <span className="text-ink-faint">{parts.length > 0 ? `${parts.join('/')}/` : ''}</span>
              {name}
            </span>
          </div>
        )
      })}
    </div>
  )
}

function DiffView({ diff }: { diff: DiffLine[] }) {
  return (
    <div className="p-2">
      <pre
        tabIndex={0}
        aria-label="Code changes"
        className="overflow-x-auto rounded-lg border border-line bg-panel py-1 font-mono text-[12px] leading-[1.7]"
      >
        {diff.map((line, i) => {
          if (line.kind === 'hunk') {
            return (
              <div
                key={i}
                className="bg-panel-2 px-3 py-1 text-[11px] font-semibold text-ink-soft"
              >
                {line.text}
              </div>
            )
          }
          const cls =
            line.kind === 'add'
              ? 'bg-added-bg text-added'
              : line.kind === 'del'
                ? 'bg-removed-bg text-removed'
                : 'text-ink-soft'
          const sign = line.kind === 'add' ? '+' : line.kind === 'del' ? '-' : ' '
          return (
            <div key={i} className={`px-3 ${cls}`}>
              <span className="mr-2 inline-block w-2 select-none opacity-70">{sign}</span>
              {line.text}
            </div>
          )
        })}
      </pre>
    </div>
  )
}

function TerminalView({ lines }: { lines: string[] }) {
  return (
    <div className="p-2">
      <div className="rounded-lg bg-[#2b2a24] p-3 font-mono text-[12px] leading-[1.7] text-[#e8e5db]">
        {lines.map((l, i) => (
          <div key={i} className={l.startsWith('$') ? 'text-[#e8b98f]' : 'text-[#cfccc0]'}>
            {l}
          </div>
        ))}
        <div className="mt-1 flex items-center text-[#e8b98f]">
          $<span className="stream-caret ml-1">.</span>
        </div>
      </div>
    </div>
  )
}
