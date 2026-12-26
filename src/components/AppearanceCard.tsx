import { useState } from 'react'
import { AlertCircle, Check, ChevronDown, ChevronRight, FolderGit2, GitBranch, Github } from 'lucide-react'
import { defaultEntry, promptFitWarning } from '../../contract/index.ts'
import { useProviders, useSystemPrompts } from '../api/hooks.ts'
import { updateSystemPromptDefinition } from '../controller/systemPromptDefinitionMutations.ts'
import { SECONDARY_BUTTON_CLASS } from '../lib/button.ts'
import { FORM_INPUT_CLASS } from '../lib/formInput.ts'
import { INLINE_ACTION_CLASS } from '../lib/inlineAction.ts'
import { POPOVER_SURFACE } from '../lib/popover.ts'
import { useDismissable } from '../lib/useDismissable.ts'
import { usePopoverShift } from '../lib/usePopoverShift.ts'
import type { SavedContext } from '../types.ts'
import {
  PALETTES,
  THEME_AXIS_GROUPS,
  deriveThemeTokens,
  effectiveThemeRecipe,
  formatThemeAxisValue,
  loadThemePref,
  loadThemeSettings,
  resetThemeAxis,
  saveThemePref,
  saveThemeSettings,
  setThemeAxis,
  themeOverrideCount,
  themeSettingsForPreset,
  type PaletteId,
  type ThemeAxisDefinition,
  type ThemePref,
  type ThemeRecipe,
  type ThemeSettings,
} from '../lib/theme.ts'
import { ResourcePageSection } from './ResourcePage.tsx'

export default function AppearanceCard() {
  const [pref, setPref] = useState<ThemePref>(loadThemePref)
  const [settings, setSettings] = useState<ThemeSettings>(loadThemeSettings)
  const [pickingTheme, setPickingTheme] = useState(false)
  const preset = PALETTES.find((option) => option.id === settings.preset)!
  const recipe = effectiveThemeRecipe(settings)
  const preview = deriveThemeTokens(recipe, 'light')
  const overrideCount = themeOverrideCount(settings)

  const commitMode = (next: ThemePref) => {
    setPref(next)
    saveThemePref(next)
  }
  const commitSettings = (next: ThemeSettings) => {
    setSettings(next)
    saveThemeSettings(next)
  }
  const commitPreset = (next: PaletteId) => {
    commitSettings(themeSettingsForPreset(next))
  }
  const commitAxis = (axis: ThemeAxisDefinition, value: ThemeRecipe[typeof axis.key]) => {
    commitSettings(setThemeAxis(settings, axis.key, value))
  }
  const label = (opt: ThemePref) => opt[0].toUpperCase() + opt.slice(1)

  return (
    <ResourcePageSection
      title="Appearance"
      summary={`${label(pref)} · ${preset.label}${overrideCount ? ` · ${overrideCount} tuned` : ''}`}
      persist={false}
    >
      <div className="space-y-4">
        <div className="grid gap-3 @xl:grid-cols-[minmax(0,1fr)_auto] @xl:items-center">
          <div>
            <p className="text-[12px] font-medium text-ink">Lighting</p>
            <p className="mt-0.5 text-[12px] text-ink-faint">Choose a mode or follow this device.</p>
          </div>
          <div role="radiogroup" aria-label="Theme" className="flex flex-wrap gap-1.5">
            {(['light', 'system', 'dark'] as const).map((opt) => {
              const active = opt === pref
              return (
                <button
                  key={opt}
                  role="radio"
                  aria-checked={active}
                  onClick={() => commitMode(opt)}
                  className={`rounded-lg px-3 py-1 text-[12px] font-medium transition ${
                    active ? 'bg-co-tint text-co-strong ring-1 ring-co/30' : 'bg-panel-2 text-ink-soft hover:text-ink'
                  }`}
                >
                  {label(opt)}
                </button>
              )
            })}
          </div>
        </div>

        <div className="grid gap-3 border-t border-line pt-4 @xl:grid-cols-[minmax(0,1fr)_minmax(180px,240px)] @xl:items-start">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <div aria-hidden className="flex -space-x-1">
                {[
                  preview['--color-canvas'],
                  preview['--color-ink'],
                  preview['--color-accent'],
                  preview['--color-co'],
                ].map((color, index) => (
                  <span
                    key={`${color}-${index}`}
                    className="h-4 w-4 rounded-full ring-1 ring-ink/15"
                    style={{ backgroundColor: color }}
                  />
                ))}
              </div>
              <p className="text-[12px] font-medium text-ink">{preset.label}</p>
            </div>
            <p className="mt-1 max-w-xl text-[12px] text-ink-faint">{preset.blurb}</p>
          </div>
          <div>
            {pickingTheme ? (
              <label className="block">
                <span className="sr-only">Theme preset</span>
                <select
                  autoFocus
                  aria-label="Theme preset"
                  value={settings.preset}
                  onBlur={() => setPickingTheme(false)}
                  onChange={(event) => {
                    commitPreset(event.currentTarget.value as PaletteId)
                    setPickingTheme(false)
                  }}
                  className={`${FORM_INPUT_CLASS} w-full`}
                >
                  <optgroup label="Classic">
                    {PALETTES.filter((option) => option.family === 'classic').map((option) => (
                      <option key={option.id} value={option.id}>{option.label}</option>
                    ))}
                  </optgroup>
                  <optgroup label="Vivid">
                    {PALETTES.filter((option) => option.family === 'vivid').map((option) => (
                      <option key={option.id} value={option.id}>{option.label}</option>
                    ))}
                  </optgroup>
                </select>
              </label>
            ) : (
              <button
                type="button"
                onClick={() => setPickingTheme(true)}
                className={`${SECONDARY_BUTTON_CLASS} flex w-full items-center justify-between gap-2 px-3 py-1.5 text-[12px]`}
                aria-label={`Change theme preset, current ${preset.label}`}
              >
                <span>{preset.label}</span>
                <ChevronDown size={13} className="text-ink-faint" />
              </button>
            )}
          </div>
        </div>

        <details className="group border-t border-line pt-3">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-md py-1 text-[12px] font-medium text-ink-soft hover:text-ink [&::-webkit-details-marker]:hidden">
            <span className="flex items-center gap-1.5">
              <ChevronRight size={13} className="transition group-open:rotate-90" />
              Tune palette
            </span>
            <span className="font-normal text-ink-faint">
              {overrideCount ? `${overrideCount} override${overrideCount === 1 ? '' : 's'}` : 'Using preset values'}
            </span>
          </summary>
          <div className="mt-3 grid gap-x-7 gap-y-5 @2xl:grid-cols-2">
            {THEME_AXIS_GROUPS.map((group) => (
              <fieldset key={group.id} className="min-w-0">
                <legend className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-ink-faint">{group.label}</legend>
                <div className="space-y-3">
                  {group.axes.map((axis) => (
                    <ThemeAxisControl
                      key={axis.key}
                      axis={axis}
                      value={recipe[axis.key]}
                      overridden={Object.hasOwn(settings.overrides, axis.key)}
                      onChange={(value) => commitAxis(axis, value)}
                      onReset={() => commitSettings(resetThemeAxis(settings, axis.key))}
                    />
                  ))}
                </div>
              </fieldset>
            ))}
          </div>
          {overrideCount > 0 && (
            <div className="mt-4 border-t border-line pt-3 text-right">
              <button onClick={() => commitSettings(themeSettingsForPreset(settings.preset))} className={INLINE_ACTION_CLASS}>
                Reset all tuning
              </button>
            </div>
          )}
        </details>
      </div>
    </ResourcePageSection>
  )
}

function ThemeAxisControl({
  axis,
  value,
  overridden,
  onChange,
  onReset,
}: {
  axis: ThemeAxisDefinition
  value: ThemeRecipe[typeof axis.key]
  overridden: boolean
  onChange: (value: ThemeRecipe[typeof axis.key]) => void
  onReset: () => void
}) {
  const id = `theme-axis-${axis.key}`
  return (
    <div>
      <div className="mb-1 flex min-h-5 items-center justify-between gap-2">
        <label htmlFor={id} className="text-[12px] text-ink-soft">{axis.label}</label>
        <span className="flex items-center gap-2">
          <output htmlFor={id} className="tabular-nums text-[11px] text-ink-faint">
            {formatThemeAxisValue(axis, value)}
          </output>
          {overridden && (
            <button type="button" onClick={onReset} className={INLINE_ACTION_CLASS} aria-label={`Reset ${axis.label}`}>
              Reset
            </button>
          )}
        </span>
      </div>
      {axis.kind === 'range' ? (
        <input
          id={id}
          type="range"
          min={axis.min}
          max={axis.max}
          step={axis.step}
          value={value as number}
          onChange={(event) => onChange(Number(event.currentTarget.value))}
          className="block h-5 w-full cursor-pointer accent-accent"
        />
      ) : (
        <select
          id={id}
          value={value as string}
          onChange={(event) => onChange(event.currentTarget.value as ThemeRecipe[typeof axis.key])}
          className={`${FORM_INPUT_CLASS} w-full`}
        >
          {axis.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      )}
    </div>
  )
}

export function SystemPromptCard() {
  const prompts = useSystemPrompts().data ?? []
  const providers = useProviders().data ?? []
  const provider = defaultEntry(providers)
  const providerFamily = provider?.modelFamily ?? 'claude'
  const selected = defaultEntry(prompts)
  const selectedId = selected?.id ?? ''

  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ref = useDismissable<HTMLDivElement>(open, () => setOpen(false))
  const popRef = usePopoverShift<HTMLDivElement>(open)

  const pick = async (id: string) => {
    setOpen(false)
    if (id === selectedId) return
    setSaving(true)
    setError(null)
    try {
      const outcome = await updateSystemPromptDefinition(id, { isDefault: true })
      if (outcome !== 'applied') setError('Could not update the default prompt for this account.')
    } finally {
      setSaving(false)
    }
  }

  const selectedWarning = selected ? promptFitWarning(selected, providerFamily) : null
  const desc = 'The library prompt new Agents start from.'

  return (
    <ResourcePageSection title="Agent system prompt" summary={desc} persist={false}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="min-w-0 flex-1 basis-56 text-[12px] text-ink-faint">{desc}</p>
        <div className="shrink-0">
          <div ref={ref} className="relative flex flex-col items-end gap-1">
            <button
              onClick={() => setOpen((o) => !o)}
              disabled={saving || prompts.length === 0}
              aria-haspopup="dialog"
              aria-expanded={open}
              title={selectedWarning ?? undefined}
              className="group inline-flex items-center gap-1.5 rounded-lg bg-panel-2 px-3 py-1 text-[12px] font-medium text-ink ring-1 ring-transparent transition hover:ring-line-strong disabled:opacity-60"
            >
              {selectedWarning && <AlertCircle size={13} className="text-warn-strong" />}
              <span>{saving ? 'Saving…' : selected?.label ?? 'Choose a prompt'}</span>
              <ChevronDown size={12} className="text-ink-faint transition group-hover:text-ink-soft" />
            </button>
            {error && <p role="alert" className="text-[11px] text-danger-text">{error}</p>}
            {open && (
              <div
                ref={popRef}
                role="dialog"
                aria-label="Agent system prompt"
                className={`absolute right-0 top-full z-30 mt-1.5 w-[320px] p-2 ${POPOVER_SURFACE}`}
              >
                <div className="px-1.5 pb-1 pt-0.5 text-[11px] font-semibold uppercase tracking-wide text-ink-faint">
                  System prompt · checked against {provider?.label ?? 'provider'}
                </div>
                {prompts.map((p) => {
                  const on = p.id === selectedId
                  const warning = promptFitWarning(p, providerFamily)
                  return (
                    <button
                      key={p.id}
                      onClick={() => void pick(p.id)}
                      className={`flex w-full items-start gap-2.5 rounded-lg px-1.5 py-1.5 text-left transition ${
                        on ? 'bg-panel-2' : 'hover:bg-panel-2/60'
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                          on ? 'border-co-solid bg-co-solid text-on-solid' : 'border-line-strong'
                        }`}
                      >
                        {on && <Check size={11} strokeWidth={3} />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2">
                          <span className="block text-[13px] font-medium text-ink">{p.label}</span>
                          <span className="shrink-0 rounded bg-panel-2 px-1.5 py-0.5 text-[10px] text-ink-faint">
                            {p.targetFamily}
                          </span>
                        </span>
                        {warning && (
                          <span className="mt-1 flex items-start gap-1 text-[11px] leading-snug text-warn-text">
                            <AlertCircle size={12} className="mt-0.5 shrink-0" />
                            {warning}
                          </span>
                        )}
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </ResourcePageSection>
  )
}

export function RepoDetailBody({ ctx }: { ctx: SavedContext }) {
  const local = ctx.origin === 'local'
  const branch = ctx.detail.split('·')[1]?.trim() ?? 'main'
  const location = local ? ctx.detail.split('·')[0]?.trim() ?? ctx.label : ctx.label
  const grants = [
    'Read & edit files in the working tree',
    'Run commands and inspect diffs in a session',
    local ? 'Stays on your machine — nothing re-cloned' : 'Cloned on attach from GitHub',
  ]

  return (
    <>
      <div className="flex items-center gap-1.5 text-[12px] font-medium text-ok-text">
        <span className="h-2 w-2 rounded-full bg-ok" />
        Connected
      </div>
      <p className="mt-2 text-[13px] leading-relaxed text-ink-soft">
        {local
          ? 'A local repository you’ve worked in before — attach it to any session without re-cloning.'
          : 'A GitHub repository — attach it to any session and it’s cloned for you.'}
      </p>
      <div className="mt-4 text-[11px] font-semibold uppercase tracking-wide text-ink-faint">Location</div>
      <div className="mt-1.5 space-y-1.5">
        <div className="flex items-center gap-2 text-[13px] text-ink">
          {local ? <FolderGit2 size={14} className="shrink-0 text-cap-repo" /> : <Github size={14} className="shrink-0 text-cap-repo" />}
          <span className="min-w-0 truncate">{location}</span>
        </div>
        <div className="flex items-center gap-2 text-[13px] text-ink">
          <GitBranch size={14} className="shrink-0 text-cap-repo" />
          <span className="min-w-0 truncate font-mono text-[12px]">{branch}</span>
        </div>
      </div>
      <div className="mt-4 text-[11px] font-semibold uppercase tracking-wide text-ink-faint">What it grants</div>
      <div className="mt-1.5 space-y-1.5">
        {grants.map((g, i) => (
          <div key={i} className="flex items-center gap-2 text-[13px] text-ink">
            <Check size={14} className="shrink-0 text-cap-repo" />
            {g}
          </div>
        ))}
      </div>
    </>
  )
}
