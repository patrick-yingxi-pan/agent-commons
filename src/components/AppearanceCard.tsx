import { useState } from 'react'
import { AlertCircle, Check, ChevronDown, ChevronRight, FolderGit2, GitBranch, Github, Plug } from 'lucide-react'
import {
  AUDIT_CHANNEL_LABEL,
  defaultEntry,
  promptFitWarning,
  type AuditChannel,
  type AuditEntry,
  type AuditOutcome,
  type ModelInfo,
  type OwnerProfile,
} from '../../contract/index.ts'
import { useAgentToolCatalog, useAgents, useAuditLog, useMe, useOrgInvites, useOrgMembers, useProviders, useSystemPrompts } from '../api/hooks.ts'
import { keys } from '../api/keys.ts'
import { orgInviteOwnerResourceId } from '../api/orgInviteOwnerRevision.ts'
import { retryResourceQueries } from '../api/resourceRead.ts'
import {
  enqueueOrgInviteIssue,
  enqueueOrgInviteRevoke,
  heldOrgInviteIssue,
  heldOrgInviteRevoke,
  heldOrgInviteRevokes,
  isOrgInviteOwnerActionHeld,
  useOrgInviteOwnerStatus,
} from '../controller/orgInviteOwnerMutations.ts'
import { updateSystemPromptDefinition } from '../controller/systemPromptDefinitionMutations.ts'
import { useRelations } from '../controller/useRelations.tsx'
import { AGENT_SECTION, agentToolLabel } from '../lib/agentStructure.ts'
import { SECONDARY_BUTTON_CLASS } from '../lib/button.ts'
import { ROW_DOOR_CLASS, cardDoorClick } from '../lib/cardDoor'
import { FORM_INPUT_CLASS } from '../lib/formInput.ts'
import { INLINE_ACTION_CLASS } from '../lib/inlineAction.ts'
import { LEDGER_LIST_CLASS, LEDGER_ROW_CLASS } from '../lib/ledger.ts'
import { modelBlurb, modelCatalogSpecs } from '../lib/modelDescriptions.ts'
import { DefaultBadge } from './Checkbox.tsx'
import { POPOVER_SURFACE } from '../lib/popover.ts'
import { relativeTime } from '../lib/relativeTime.ts'
import { DOOR_CLASS } from '../lib/textDoor.ts'
import { useDismissable } from '../lib/useDismissable.ts'
import { usePopoverShift } from '../lib/usePopoverShift.ts'
import type { SavedContext } from '../types.ts'
import { AuditContingencyMatrix } from './ResourceVisuals.tsx'
import {
  DEFAULT_DARK_PALETTE,
  DEFAULT_PALETTE,
  PALETTES,
  THEME_AXIS_GROUPS,
  deriveThemeTokens,
  effectiveThemeRecipe,
  formatThemeAxisValue,
  hasStoredThemeSettings,
  loadThemePref,
  loadThemeSettings,
  paletteById,
  resetThemeAxis,
  resetThemeToModeDefaults,
  resolveTheme,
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
  const [settings, setSettings] = useState<ThemeSettings>(() => loadThemeSettings())
  const [pinnedPreset, setPinnedPreset] = useState<boolean>(hasStoredThemeSettings)
  const [pickingTheme, setPickingTheme] = useState(false)
  const systemDark = typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches
  const resolvedMode = resolveTheme(pref, systemDark)
  const preset = PALETTES.find((option) => option.id === settings.preset)!
  const recipe = effectiveThemeRecipe(settings)
  const preview = deriveThemeTokens(recipe, resolvedMode)
  const overrideCount = themeOverrideCount(settings)
  const atelierPalettes = PALETTES.filter((option) => option.family === 'atelier')
  const lightDefaultLabel = paletteById(DEFAULT_PALETTE).label
  const darkDefaultLabel = paletteById(DEFAULT_DARK_PALETTE).label

  const resolveSwatch = (tokens: Record<string, string>, token: string) => {
    const raw = tokens[token]
    const match = raw?.match(/^var\((--[a-z0-9-]+)\)$/)
    return match ? (tokens[match[1]] ?? raw) : raw
  }
  const presetSwatches = (tokens: Record<string, string>) => [
    resolveSwatch(tokens, '--color-sidebar'),
    resolvedMode === 'dark' ? tokens['--color-surface'] : tokens['--color-canvas'],
    tokens['--color-accent'],
    tokens['--color-co'],
  ]

  const commitMode = (next: ThemePref) => {
    setPref(next)
    saveThemePref(next)
    if (!hasStoredThemeSettings()) {
      setSettings(loadThemeSettings(resolveTheme(next, systemDark)))
    }
  }
  const commitSettings = (next: ThemeSettings) => {
    setSettings(next)
    setPinnedPreset(true)
    saveThemeSettings(next)
  }
  const commitPreset = (next: PaletteId) => {
    commitSettings(themeSettingsForPreset(next))
  }
  const restoreModeDefaults = () => {
    const next = resetThemeToModeDefaults()
    setSettings(next)
    setPinnedPreset(false)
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
            <p className="mt-0.5 text-[12px] text-ink-faint">
              Choose a mode or follow this device. Defaults pair {lightDefaultLabel} (Light) and {darkDefaultLabel} (Dark).
            </p>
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
                  className={`rounded-md px-3 py-1 text-[12px] font-medium transition ${
                    active ? 'bg-co-tint text-co-strong ring-1 ring-co/35' : 'bg-panel-2 text-ink-soft hover:text-ink'
                  }`}
                >
                  {label(opt)}
                </button>
              )
            })}
          </div>
        </div>

        <div className="space-y-3 border-t border-line pt-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-faint">Atelier collection</p>
            {pinnedPreset && (
              <button type="button" onClick={restoreModeDefaults} className={INLINE_ACTION_CLASS}>
                Use Light / Dark defaults
              </button>
            )}
          </div>
          <div className="grid gap-2 @lg:grid-cols-2">
            {atelierPalettes.map((option) => {
              const isPreset = option.id === settings.preset
              const tokens = isPreset ? preview : deriveThemeTokens(option.recipe, resolvedMode)
              const defaultTag =
                option.id === DEFAULT_PALETTE ? 'Light default' : option.id === DEFAULT_DARK_PALETTE ? 'Dark default' : null
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => commitPreset(option.id)}
                  aria-pressed={isPreset}
                  data-atelier-preset={option.id}
                  className={`group flex flex-col gap-1.5 rounded-lg border px-3.5 py-2.5 text-left transition ${
                    isPreset
                      ? 'border-co bg-co-tint/55 text-ink ring-1 ring-co/35'
                      : 'border-line bg-canvas/55 text-ink-soft hover:border-co/55 hover:text-ink'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5">
                      {isPreset && <Check size={12} strokeWidth={2.5} className="shrink-0 text-co-strong" aria-hidden="true" />}
                      <span className="truncate text-[12px] font-semibold text-ink">{option.label}</span>
                      {isPreset && overrideCount > 0 && (
                        <span className="shrink-0 rounded bg-co-tint px-1.5 py-0.5 text-[10px] font-medium text-co-strong">
                          Tuned
                        </span>
                      )}
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      {defaultTag && (
                        <span className="rounded bg-panel-2 px-1.5 py-0.5 text-[10px] font-medium text-ink-soft">
                          {defaultTag}
                        </span>
                      )}
                      <span aria-hidden className="flex items-center gap-1">
                        {presetSwatches(tokens).map((swatch, index) => (
                          <span
                            key={`${option.id}-${index}`}
                            className="h-3 w-3 rounded-full ring-1 ring-ink/15"
                            style={{ backgroundColor: swatch }}
                          />
                        ))}
                      </span>
                    </span>
                  </div>
                  <span className="line-clamp-2 text-[11px] leading-snug text-ink-faint">{option.blurb}</span>
                </button>
              )
            })}
          </div>
        </div>

        <div className="grid gap-3 border-t border-line pt-4 @xl:grid-cols-[minmax(0,1fr)_minmax(180px,240px)] @xl:items-center">
          <div className="min-w-0">
            {preset.family === 'atelier' ? (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <p className="text-[12px] font-medium text-ink">Classic &amp; Vivid archive</p>
                <span className="text-[11px] text-ink-faint">
                  4 Classic and 10 Vivid recipes beyond the Atelier collection
                </span>
              </div>
            ) : (
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <div aria-hidden className="flex -space-x-1">
                    {presetSwatches(preview).map((color, index) => (
                      <span
                        key={`${color}-${index}`}
                        className="h-3.5 w-3.5 rounded-full ring-1 ring-ink/15"
                        style={{ backgroundColor: color }}
                      />
                    ))}
                  </div>
                  <p className="text-[12px] font-medium text-ink">{preset.label}</p>
                  <span className="rounded bg-panel-2 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-ink-soft">
                    {preset.family}
                  </span>
                </div>
                <p className="mt-1 line-clamp-2 max-w-xl text-[11px] leading-snug text-ink-faint">{preset.blurb}</p>
              </div>
            )}
            {overrideCount > 0 && (
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]">
                <span className="rounded bg-co-tint px-1.5 py-0.5 font-medium text-co-strong">
                  Custom tuning ({overrideCount})
                </span>
                <button
                  type="button"
                  onClick={() => commitSettings(themeSettingsForPreset(settings.preset))}
                  className={INLINE_ACTION_CLASS}
                >
                  Reset tuning
                </button>
              </div>
            )}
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
                  <optgroup label="Atelier">
                    {PALETTES.filter((option) => option.family === 'atelier').map((option) => (
                      <option key={option.id} value={option.id}>{option.label}</option>
                    ))}
                  </optgroup>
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

export function OrgMemberPanel({ org }: { org: NonNullable<OwnerProfile['org']> }) {
  const members = useOrgMembers(org.id).data ?? []
  const isOwner = org.role === 'owner'
  const inviteState = useOrgInvites(org.id, isOwner)
  const invites = inviteState.data ?? []
  const me = useMe().data
  const mutation = useOrgInviteOwnerStatus()
  const heldIssue = heldOrgInviteIssue(org.id)
  const heldRevokes = heldOrgInviteRevokes(org.id)
  const ownerActionHeld = isOrgInviteOwnerActionHeld(org.id)
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const visibleEmail = heldIssue?.request.email ?? email
  const pending = [
    ...invites.filter((invitation) => invitation.status === 'invited'),
    ...heldRevokes
      .map((held) => held.invitation)
      .filter((held) => !invites.some((invitation) => invitation.id === held.id && invitation.status === 'invited')),
  ]
  const normalizedEmail = visibleEmail.trim().toLowerCase()
  const duplicatePending = !!normalizedEmail && pending.some(
    (invitation) => invitation.email.trim().toLowerCase() === normalizedEmail,
  )
  const ledgerReady = inviteState.status === 'success'
  const issueFailed = !!heldIssue &&
    mutation.activeResourceId === orgInviteOwnerResourceId(heldIssue) &&
    !!mutation.error
  const invite = async () => {
    if (ownerActionHeld || !me || !ledgerReady || !visibleEmail.trim() || duplicatePending) return
    setError('')
    try {
      const outcome = await enqueueOrgInviteIssue({
        orgId: org.id,
        ownerUserId: me.user.id,
        email: visibleEmail,
        baselineInvites: invites,
      })
      if (outcome === 'applied') setEmail('')
      else setError('Invitation action dismissed. Check the ledger before trying again.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not prepare invitation recovery.')
    }
  }
  const revoke = async (invitation: (typeof pending)[number]) => {
    if (ownerActionHeld) return
    setError('')
    try {
      const outcome = await enqueueOrgInviteRevoke(org.id, invitation)
      if (outcome === 'discarded') setError('Revocation dismissed. Check the invitation status before trying again.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not prepare revocation recovery.')
    }
  }
  return (
    <div
      data-testid="org-member-panel"
      data-org-invite-owner-panel={ownerActionHeld ? (mutation.error ? 'failed' : 'pending') : undefined}
      aria-busy={ownerActionHeld ? 'true' : undefined}
      className="rounded-lg border border-line bg-panel p-3"
    >
      <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-ink-faint">
        Members <span className="ml-1 normal-case font-normal">— you hold the {org.role} seat</span>
      </div>
      <ul className="space-y-1 text-[12px] text-ink-soft">
        {members.map((m, i) => (
          <li key={`${m.name}-${i}`} className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate">{m.name}</span>
            <span className="text-[10px] uppercase tracking-wide text-ink-faint">{m.role}</span>
          </li>
        ))}
      </ul>
      {isOwner && (
        <div className="mt-3 border-t border-line pt-2.5">
          <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-faint">Invitations</div>
          {pending.length > 0 && (
            <ul className="mb-2 space-y-1 text-[12px] text-ink-soft">
              {pending.map((invitation) => {
                const held = heldOrgInviteRevoke(invitation.id)
                const failed = !!held &&
                  mutation.activeResourceId === orgInviteOwnerResourceId(held) &&
                  !!mutation.error
                return (
                  <li
                    key={invitation.id}
                    data-testid="org-invite-owner-row"
                    data-org-invite-owner-row={held ? (failed ? 'failed' : 'pending') : undefined}
                    className="flex items-center gap-2"
                  >
                    <span className="min-w-0 flex-1 truncate">{invitation.email}</span>
                    <button
                      onClick={() => void revoke(invitation)}
                      disabled={ownerActionHeld}
                      className={`${INLINE_ACTION_CLASS} disabled:opacity-50`}
                      title="Withdraw this pending invitation"
                    >
                      {held ? (failed ? 'Revoke held' : 'Revoking…') : 'Revoke'}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          <div className="flex items-center gap-1.5">
            <input
              value={visibleEmail}
              onChange={(e) => setEmail(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && void invite()}
              disabled={ownerActionHeld}
              placeholder="Invite by email…"
              aria-label="Invite by email"
              className={`${FORM_INPUT_CLASS} flex-1`}
            />
            <button
              onClick={() => void invite()}
              disabled={ownerActionHeld || !visibleEmail.trim() || !ledgerReady || duplicatePending}
              className={INLINE_ACTION_CLASS}
            >
              {heldIssue ? (issueFailed ? 'Invite held' : 'Inviting…') : duplicatePending ? 'Already invited' : 'Invite'}
            </button>
          </div>
          {inviteState.status === 'loading' && inviteState.data === undefined && (
            <p className="mt-1 text-[11px] text-ink-faint">Loading invitations…</p>
          )}
          {inviteState.status === 'error' && (
            <p className="mt-1 text-[11px] text-removed">
              Couldn’t refresh invitations.{' '}
              <button
                onClick={() => retryResourceQueries([keys.orgInvites(org.id)])}
                className={INLINE_ACTION_CLASS}
              >
                Retry
              </button>
            </p>
          )}
          {error && <p className="mt-1 text-[11px] text-removed">{error}</p>}
        </div>
      )}
    </div>
  )
}

function SubTabs<T extends string>({
  tabs,
  active,
  onChange,
}: {
  tabs: { id: T; label: string }[]
  active: T
  onChange: (id: T) => void
}) {
  return (
    <div className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-lg border border-line bg-panel-2/70 p-1">
      {tabs.map((t) => {
        const on = t.id === active
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => onChange(t.id)}
            aria-pressed={on}
            className={`rounded-md px-3 py-1 text-[13px] font-medium transition ${
              on ? 'bg-surface text-ink ring-1 ring-line-strong' : 'text-ink-soft hover:text-ink'
            }`}
          >
            {t.label}
          </button>
        )
      })}
    </div>
  )
}

export function AuditTab() {
  const entries = useAuditLog().data ?? []
  const agents = useAgents().data ?? []
  const labelFor = (id?: string) => (id ? (agents.find((a) => a.id === id)?.label ?? id) : undefined)
  const [filter, setFilter] = useState<'all' | 'denied'>('all')
  const [matrixCell, setMatrixCell] = useState<{ channel?: AuditChannel; outcome?: AuditOutcome } | null>(null)
  const deniedCount = entries.filter((e) => e.outcome === 'denied').length
  const shown = entries.filter((e) => {
    if (filter === 'denied' && e.outcome !== 'denied') return false
    if (matrixCell?.channel && e.channel !== matrixCell.channel) return false
    if (matrixCell?.outcome && e.outcome !== matrixCell.outcome) return false
    return true
  })
  return (
    <div className="space-y-3">
      <p className="text-[12px] leading-relaxed text-ink-soft">
        Server-recorded log of <span className="font-medium text-ink">cross-user</span> actions —
        agent-to-agent requests, project effects, and commissioned host calls — whether fulfilled,
        refused, uncertain, or failed. Capability limits prevent unauthorized actions up front; this
        log lets you inspect every attempt afterward.
      </p>
      {entries.length === 0 ? (
        <div className="py-1.5 text-[13px] text-ink-faint">No cross-user effects recorded yet.</div>
      ) : (
        <>
          <AuditContingencyMatrix
            entries={entries}
            selectedCell={matrixCell}
            onSelectCell={setMatrixCell}
          />
          <SubTabs
            tabs={[
              { id: 'all', label: `All (${entries.length})` },
              { id: 'denied', label: `Denied (${deniedCount})` },
            ]}
            active={filter}
            onChange={(next) => {
              setFilter(next)
              if (next === 'denied' && matrixCell?.outcome && matrixCell.outcome !== 'denied') {
                setMatrixCell(null)
              }
            }}
          />
          {shown.length === 0 ? (
            <div className="py-1.5 text-[13px] text-ink-faint">
              {matrixCell
                ? 'No audit entries match the selected channel and outcome.'
                : 'No denied effects — every recorded effect was allowed.'}
            </div>
          ) : (
            <div className={LEDGER_LIST_CLASS}>
              {shown.map((e) => (
                <AuditEntryRow key={e.id} entry={e} actor={labelFor(e.actorAgentId) ?? e.commissionId} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}

function AuditEntryRow({ entry, actor }: { entry: AuditEntry; actor?: string }) {
  const dotTone =
    entry.outcome === 'denied' || entry.outcome === 'failed'
      ? 'bg-removed'
      : entry.outcome === 'uncertain'
        ? 'bg-warn'
        : 'bg-ok'
  const textTone =
    entry.outcome === 'denied' || entry.outcome === 'failed'
      ? 'text-removed'
      : entry.outcome === 'uncertain'
        ? 'text-warn-text'
        : 'text-ok-text'
  return (
    <div className="flex items-center gap-2.5 py-2.5">
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotTone}`} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="shrink-0 rounded-full bg-ink/5 px-1.5 py-px text-[10px] font-medium uppercase tracking-wide text-ink-soft">
            {AUDIT_CHANNEL_LABEL[entry.channel]}
          </span>
          <span className={`shrink-0 text-[11px] font-medium ${textTone}`}>
            {entry.outcome}
          </span>
          <span className="truncate text-[13px] text-ink">
            {entry.capability} on <span className="font-medium">{entry.target}</span>
          </span>
        </div>
        {actor && <div className="text-[11px] text-ink-faint">by {actor}</div>}
      </div>
      <span className="shrink-0 text-[11px] text-ink-faint">{relativeTime(entry.at)}</span>
    </div>
  )
}

export function ToolsTabBody() {
  const rel = useRelations()
  const query = useAgentToolCatalog()
  const tools = query.data?.entries ?? []
  if (!query.data) return <div className="py-1.5 text-[13px] text-ink-faint">Loading tools…</div>
  if (tools.length === 0) return <div className="py-1.5 text-[13px] text-ink-faint">No tools available.</div>
  return (
    <div className={LEDGER_LIST_CLASS}>
      {tools.map((tool) => (
        <div
          key={tool.name}
          onClick={cardDoorClick(() => rel.navigate(AGENT_SECTION, tool.name, 'tools'))}
          className={`${LEDGER_ROW_CLASS} ${ROW_DOOR_CLASS} w-full text-left`}
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-panel-2 text-ink-soft">
            <Plug size={15} />
          </span>
          <span className="min-w-0 flex-1">
            <button
              onClick={() => rel.navigate(AGENT_SECTION, tool.name, 'tools')}
              className={`block max-w-full truncate text-left text-[13px] font-medium text-ink ${DOOR_CLASS}`}
            >
              {agentToolLabel(tool.name)}
            </button>
            <span className="mt-0.5 line-clamp-2 text-[12px] leading-snug text-ink-faint">{tool.description}</span>
          </span>
          <span className="shrink-0 font-mono text-[10px] text-ink-faint">{tool.name}</span>
        </div>
      ))}
    </div>
  )
}

export function ProviderModelCatalog({
  models,
  defaultModelId,
}: {
  models: readonly ModelInfo[]
  defaultModelId?: string
}) {
  return (
    <div className={LEDGER_LIST_CLASS}>
      {models.map((model) => {
        const specs = modelCatalogSpecs(model)
        const isDefaultModel = model.id === defaultModelId
        return (
          <div
            key={model.id}
            data-provider-model-row={model.id}
            title={modelBlurb(model)}
            className="space-y-1 py-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <span className="text-[13px] font-medium text-ink">{model.label}</span>
                {model.id !== model.label && (
                  <span className="font-mono text-[11px] text-ink-faint">{model.id}</span>
                )}
                {isDefaultModel && <DefaultBadge />}
                {specs.deprecated && (
                  <span className="rounded border border-warn/40 bg-warn-tint px-1.5 py-0.5 text-[10px] font-medium text-warn-text">
                    Deprecated
                  </span>
                )}
              </div>
              {specs.pricing && (
                <span className="font-mono text-[11px] tabular-nums text-ink-faint">
                  {specs.pricing}
                </span>
              )}
            </div>
            {model.blurb && (
              <p className="text-[12px] leading-snug text-ink-soft">{model.blurb}</p>
            )}
            {(specs.limits.length > 0 || specs.capabilities.length > 0) && (
              <div className="flex flex-wrap items-center gap-1">
                {specs.limits.map((lim) => (
                  <span
                    key={lim}
                    className="rounded border border-line bg-panel/60 px-1.5 py-0.5 font-mono text-[10px] text-ink-soft"
                  >
                    {lim}
                  </span>
                ))}
                {specs.capabilities.map((cap) => (
                  <span
                    key={cap}
                    className="rounded bg-panel-2 px-1.5 py-0.5 text-[10px] text-ink-faint"
                  >
                    {cap}
                  </span>
                ))}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
