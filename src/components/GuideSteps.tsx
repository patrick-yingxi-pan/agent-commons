/** One ordered step list for every server-derived guide: partner enrollment,
 * task requesters and task contributors. The current step carries
 * aria-current and a strong rule; every status is text. */
export interface GuideStepItem {
  key: string
  title: string
  status: string
  message: string
  until?: { label: string; at: string }
}

const when = (iso: string) => new Date(iso).toLocaleString()

export function GuideSteps({ label, steps, current }: { label: string; steps: GuideStepItem[]; current: number }) {
  return (
    <ol className="space-y-3" aria-label={label}>
      {steps.map((s, i) => (
        <li
          key={s.key}
          aria-current={i === current ? 'step' : undefined}
          className={'grid min-w-0 gap-0.5 border-l-2 pl-3 ' + (i === current ? 'border-ink' : 'border-line')}
        >
          <span className="text-[13px] font-medium text-ink">
            {i + 1}. {s.title}
          </span>
          <span className="text-[13px] font-medium">{s.status}</span>
          <span className="break-words text-[13px] text-ink-faint">{s.message}</span>
          {s.until && (
            <span className="text-[12px] text-ink-faint">
              {s.until.label} <time dateTime={s.until.at}>{when(s.until.at)}</time>
            </span>
          )}
        </li>
      ))}
    </ol>
  )
}
