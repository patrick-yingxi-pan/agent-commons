/** ── Theme preference + recipe funnel ───────────────────────────────────────
 *  Appearance is three orthogonal layers, all owned here:
 *    • MODE — Light / Dark / System resolves to `data-theme`.
 *    • PRESET — one of PALETTES, stamped as `data-palette`.
 *    • RECIPE OVERRIDES — sparse edits over that preset's shared dimensions.
 *
 *  A named palette is therefore a starting recipe, not a sealed CSS block.
 *  `deriveThemeTokens` turns the effective recipe into exactly
 *  PALETTE_TOKENS; `applyTheme` writes those token values inline on <html>
 *  before React renders. Semantic status, capability and diff colors never
 *  enter this varying set. The persisted shape is versioned and sparse so a
 *  preset may evolve while untouched dimensions follow it, and every edited
 *  dimension can reset independently.
 *
 *  Nothing else may stamp a theme data attribute or write palette token values
 *  — invariant INV-1, locked by theme.test.ts + spec-conformance.test.ts. */

export type ThemePref = 'light' | 'dark' | 'system'
export type ResolvedTheme = 'light' | 'dark'

export const THEME_PREFS: readonly ThemePref[] = ['light', 'dark', 'system']
export const DEFAULT_THEME_PREF: ThemePref = 'system'

const MODE_STORAGE_KEY = 'claude-ui.customize.theme'
const LEGACY_PALETTE_STORAGE_KEY = 'claude-ui.customize.palette'
const SETTINGS_STORAGE_KEY = 'claude-ui.customize.theme-recipe.v1'
const DARK_QUERY = '(prefers-color-scheme: dark)'

/* ── Orthogonal recipe dimensions ─────────────────────────────────────────── */

export const RAIL_TREATMENTS = [
  { value: 'flush', label: 'Flush' },
  { value: 'tonal', label: 'Tonal' },
  { value: 'response', label: 'Response-tinted' },
  { value: 'contrast', label: 'High contrast' },
] as const

export const OPTICAL_FINISHES = [
  { value: 'atelier', label: 'Atelier architectural' },
  { value: 'flat', label: 'Flat' },
  { value: 'duotone', label: 'Duotone focus' },
  { value: 'halo', label: 'Soft focus halo' },
  { value: 'hairline', label: 'Chromatic hairline' },
] as const

export type RailTreatment = (typeof RAIL_TREATMENTS)[number]['value']
export type OpticalFinish = (typeof OPTICAL_FINISHES)[number]['value']

export type ThemeRecipe = {
  groundHue: number
  groundChroma: number
  inkHue: number
  actionHue: number
  responseHue: number
  energy: number
  separation: number
  rail: RailTreatment
  tint: number
  finish: OpticalFinish
}

export type ThemeAxis = keyof ThemeRecipe
export type NumericThemeAxis = {
  [K in ThemeAxis]: ThemeRecipe[K] extends number ? K : never
}[ThemeAxis]
export type ChoiceThemeAxis = Exclude<ThemeAxis, NumericThemeAxis>

export type NumericAxisDefinition = {
  kind: 'range'
  key: NumericThemeAxis
  label: string
  min: number
  max: number
  step: number
  unit: string
}

export type ChoiceAxisDefinition = {
  kind: 'choice'
  key: ChoiceThemeAxis
  label: string
  options: readonly { value: string; label: string }[]
}

export type ThemeAxisDefinition = NumericAxisDefinition | ChoiceAxisDefinition

/** The Customize UI derives every advanced control from this registry. Grouping
 *  is presentation; the recipe keys are the persisted contract. */
export const THEME_AXIS_GROUPS: readonly {
  id: 'foundation' | 'voices' | 'structure' | 'finish'
  label: string
  axes: readonly ThemeAxisDefinition[]
}[] = [
  {
    id: 'foundation',
    label: 'Foundation',
    axes: [
      { kind: 'range', key: 'groundHue', label: 'Ground hue', min: 0, max: 359, step: 1, unit: '°' },
      { kind: 'range', key: 'groundChroma', label: 'Ground chroma', min: 0, max: 50, step: 1, unit: '%' },
      { kind: 'range', key: 'inkHue', label: 'Ink cast', min: 0, max: 359, step: 1, unit: '°' },
    ],
  },
  {
    id: 'voices',
    label: 'Voices',
    axes: [
      { kind: 'range', key: 'actionHue', label: 'Action hue', min: 0, max: 359, step: 1, unit: '°' },
      { kind: 'range', key: 'responseHue', label: 'Response hue', min: 0, max: 359, step: 1, unit: '°' },
      { kind: 'range', key: 'energy', label: 'Color energy', min: 18, max: 100, step: 1, unit: '%' },
    ],
  },
  {
    id: 'structure',
    label: 'Structure',
    axes: [
      { kind: 'range', key: 'separation', label: 'Surface separation', min: 0, max: 12, step: 1, unit: ' steps' },
      { kind: 'choice', key: 'rail', label: 'Rail treatment', options: RAIL_TREATMENTS },
    ],
  },
  {
    id: 'finish',
    label: 'Finish',
    axes: [
      { kind: 'range', key: 'tint', label: 'Tint weight', min: 6, max: 26, step: 1, unit: '%' },
      { kind: 'choice', key: 'finish', label: 'Optical finish', options: OPTICAL_FINISHES },
    ],
  },
]

type PalettePreset = {
  id: string
  label: string
  blurb: string
  family: 'atelier' | 'classic' | 'vivid'
  recipe: ThemeRecipe
}

const preset = <Id extends string>(
  id: Id,
  label: string,
  blurb: string,
  family: PalettePreset['family'],
  groundHue: number,
  groundChroma: number,
  inkHue: number,
  actionHue: number,
  responseHue: number,
  energy: number,
  separation: number,
  rail: RailTreatment,
  tint: number,
  finish: OpticalFinish,
) => ({
  id,
  label,
  blurb,
  family,
  recipe: { groundHue, groundChroma, inkHue, actionHue, responseHue, energy, separation, rail, tint, finish } satisfies ThemeRecipe,
})

/** One home for the six Atelier haute-couture palettes (direct from the bright
 *  luxury lifestyle collection & #23–#32: sunlit champagne silk, Riviera white &
 *  azure, Alpine snow & midnight Prussian sapphire, Tuscan pure marble & red
 *  lacquer, racing emerald marble, and Klein gallery — zero dull grey grounds),
 *  four established classics, and ten vivid additions. */
export const PALETTES = [
  preset('champagne', 'Parisian Champagne', 'Sunlit warm champagne silk and jet obsidian lacquer accented in antique gold leaf and emerald.', 'atelier', 40, 46, 32, 158, 38, 68, 6, 'tonal', 14, 'atelier'),
  preset('riviera', 'Riviera Azure', 'Sunlit Mediterranean limestone white with an azure sky rail and blazing Hermès orange verbs.', 'atelier', 40, 12, 215, 18, 207, 84, 6, 'response', 15, 'atelier'),
  preset('alpine', 'Alpine & Midnight', 'Crisp Alpine snow-white and glacier ice by day; deep royal midnight Prussian sapphire by night.', 'atelier', 214, 46, 218, 214, 192, 68, 6, 'tonal', 14, 'atelier'),
  preset('tuscany', 'Tuscany Crimson', 'Pure sunlit marble white and deep velvet burgundy lacquer cut by Louboutin scarlet and Tuscan gold.', 'atelier', 348, 34, 342, 352, 39, 76, 6, 'tonal', 14, 'atelier'),
  preset('emerald', 'Emerald & Brass', 'Luminous celadon-ivory silk and deep British racing emerald marble edged in brushed antique brass.', 'atelier', 158, 46, 162, 158, 39, 68, 6, 'tonal', 14, 'atelier'),
  preset('klein', 'Klein Gallery', 'Stark pure museum white and deep nocturnal cobalt struck by electric International Klein Blue.', 'atelier', 224, 48, 226, 224, 204, 86, 6, 'tonal', 13, 'atelier'),
  preset('claret', 'Claret', 'Crimson-claret verbs and sapphire responses on crisp warm paper.', 'classic', 335, 9, 265, 350, 216, 72, 8, 'tonal', 15, 'flat'),
  preset('terracotta', 'Terracotta', 'Warm clay verbs and slate responses on clean parchment.', 'classic', 38, 11, 36, 18, 212, 70, 8, 'tonal', 16, 'flat'),
  preset('indigo', 'Indigo', 'Crisp blueprint indigo and cobalt on cool porcelain.', 'classic', 222, 10, 228, 234, 208, 76, 8, 'tonal', 15, 'flat'),
  preset('forest', 'Forest', 'Deep botanical pine and fjord blue on clean sage linen.', 'classic', 140, 10, 145, 152, 198, 62, 8, 'tonal', 16, 'flat'),
  preset('kintsugi', 'Kintsugi Noir', 'Lacquer, washi and molten gold with a blue-glass answer.', 'vivid', 40, 30, 30, 40, 192, 80, 7, 'contrast', 18, 'hairline'),
  preset('biolume', 'Biolume Lagoon', 'Abyssal teal lit by cyan actions and ultraviolet responses.', 'vivid', 168, 35, 182, 176, 258, 90, 7, 'tonal', 18, 'halo'),
  preset('night-bloom', 'Night Bloom', 'Shell pink, bougainvillea and jade with a velvet nocturne.', 'vivid', 340, 35, 328, 330, 174, 83, 7, 'tonal', 18, 'flat'),
  preset('saffron', 'Saffron Circuit', 'Sun-warmed paper crossed by saffron and cerulean signals.', 'vivid', 45, 45, 45, 40, 198, 86, 7, 'tonal', 16, 'hairline'),
  preset('ultraviolet', 'Ultraviolet Peach', 'Lilac fog, saturated violet and one ripe-peach countervoice.', 'vivid', 280, 28, 284, 270, 18, 78, 8, 'tonal', 17, 'duotone'),
  preset('delft', 'Delft Coral', 'Porcelain, cobalt and a crisp vermilion response.', 'vivid', 216, 26, 220, 218, 4, 86, 8, 'tonal', 14, 'flat'),
  preset('acid-plum', 'Acid Plum', 'Citron paper, aubergine ink and chartreuse voltage.', 'vivid', 64, 46, 290, 292, 75, 89, 9, 'tonal', 23, 'halo'),
  preset('glacier', 'Glacier Ember', 'Blue ice and arctic cyan interrupted by live ember.', 'vivid', 193, 35, 200, 195, 15, 86, 7, 'tonal', 15, 'duotone'),
  preset('opal', 'Mineral Opal', 'Sea glass and amethyst joined by a shifting two-tone edge.', 'vivid', 145, 20, 155, 174, 270, 75, 7, 'response', 18, 'duotone'),
  preset('carbon', 'Carbon Laser', 'Graphite restraint cut by signal lime and electric blue.', 'vivid', 110, 5, 130, 72, 232, 96, 6, 'contrast', 12, 'halo'),
] as const satisfies readonly PalettePreset[]

export type PaletteId = (typeof PALETTES)[number]['id']
export const DEFAULT_PALETTE: PaletteId = 'champagne'
export const DEFAULT_DARK_PALETTE: PaletteId = 'alpine'

/** The exact token surface a recipe may vary. Status, diff and capability hues
 *  stay palette-invariant by their absence here. */
export const PALETTE_TOKENS = [
  '--color-canvas',
  '--color-sidebar',
  '--color-surface',
  '--color-panel',
  '--color-panel-2',
  '--color-ink',
  '--color-ink-soft',
  '--color-ink-faint',
  '--color-line',
  '--color-line-strong',
  '--color-accent',
  '--color-accent-strong',
  '--color-accent-tint',
  '--color-accent-solid',
  '--color-accent-solid-strong',
  '--color-co',
  '--color-co-strong',
  '--color-co-tint',
  '--color-co-solid',
  '--color-userbubble',
] as const

export type PaletteToken = (typeof PALETTE_TOKENS)[number]
export type ThemeTokenMap = Record<PaletteToken, string>
export type ThemeOverrides = Partial<ThemeRecipe>
export type ThemeSettings = { version: 1; preset: PaletteId; overrides: ThemeOverrides }

export const THEME_RECIPE_VERSION = 1 as const

export function paletteById(id: PaletteId) {
  return PALETTES.find((palette) => palette.id === id)!
}

export function themeSettingsForPreset(preset: PaletteId): ThemeSettings {
  return { version: THEME_RECIPE_VERSION, preset, overrides: {} }
}

export function effectiveThemeRecipe(settings: ThemeSettings): ThemeRecipe {
  return { ...paletteById(settings.preset).recipe, ...settings.overrides }
}

export function themeOverrideCount(settings: ThemeSettings): number {
  return Object.keys(settings.overrides).length
}

export function setThemeAxis(settings: ThemeSettings, key: ThemeAxis, value: ThemeRecipe[ThemeAxis]): ThemeSettings {
  const overrides: ThemeOverrides = { ...settings.overrides, [key]: value }
  if (value === paletteById(settings.preset).recipe[key]) delete overrides[key]
  return { ...settings, overrides }
}

export function resetThemeAxis(settings: ThemeSettings, key: ThemeAxis): ThemeSettings {
  const overrides = { ...settings.overrides }
  delete overrides[key]
  return { ...settings, overrides }
}

export function formatThemeAxisValue(axis: ThemeAxisDefinition, value: ThemeRecipe[ThemeAxis]): string {
  if (axis.kind === 'range') return `${value}${axis.unit}`
  return axis.options.find((option) => option.value === value)?.label ?? String(value)
}

/* ── Tolerant persistence ─────────────────────────────────────────────────── */

export function parseThemePref(raw: string | null): ThemePref {
  return (THEME_PREFS as readonly string[]).includes(raw ?? '') ? (raw as ThemePref) : DEFAULT_THEME_PREF
}

export function resolveTheme(pref: ThemePref, systemDark: boolean): ResolvedTheme {
  if (pref === 'system') return systemDark ? 'dark' : 'light'
  return pref
}

export function parsePalettePref(raw: string | null): PaletteId {
  return PALETTES.some((palette) => palette.id === raw) ? (raw as PaletteId) : DEFAULT_PALETTE
}

function normalizeAxis(
  axis: ThemeAxisDefinition,
  raw: unknown,
): ThemeRecipe[ThemeAxis] | undefined {
  if (axis.kind === 'choice') {
    return typeof raw === 'string' && axis.options.some((opt) => opt.value === raw)
      ? raw as ThemeRecipe[ThemeAxis]
      : undefined
  }
  const { min, max, step } = axis
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return undefined
  const clipped = Math.min(max, Math.max(min, raw))
  return (min + Math.round((clipped - min) / step) * step) as ThemeRecipe[ThemeAxis]
}

/** Unknown versions/ids fall back; unknown keys are ignored; known values are
 *  clipped to their axis contract. A corrupt preference can never strand the
 *  app with invalid CSS. */
export function parseThemeSettings(raw: string | null, fallbackPreset: PaletteId = DEFAULT_PALETTE): ThemeSettings {
  if (!raw) return themeSettingsForPreset(fallbackPreset)
  try {
    const value = JSON.parse(raw) as { version?: unknown; preset?: unknown; overrides?: unknown }
    if (value.version !== THEME_RECIPE_VERSION || typeof value.preset !== 'string') {
      return themeSettingsForPreset(fallbackPreset)
    }
    const preset = parsePalettePref(value.preset)
    if (preset !== value.preset) return themeSettingsForPreset(fallbackPreset)
    const baseRecipe = paletteById(preset).recipe
    const overrides: ThemeOverrides = {}
    const writableOverrides = overrides as Record<string, unknown>
    if (value.overrides && typeof value.overrides === 'object' && !Array.isArray(value.overrides)) {
      const rawOverrides = value.overrides as Record<string, unknown>
      for (const group of THEME_AXIS_GROUPS) {
        for (const axis of group.axes) {
          const normalized = normalizeAxis(axis, rawOverrides[axis.key])
          if (normalized === undefined || normalized === baseRecipe[axis.key]) continue
          writableOverrides[axis.key] = normalized
        }
      }
    }
    return { version: THEME_RECIPE_VERSION, preset, overrides }
  } catch {
    return themeSettingsForPreset(fallbackPreset)
  }
}

export function loadThemePref(): ThemePref {
  try {
    return parseThemePref(localStorage.getItem(MODE_STORAGE_KEY))
  } catch {
    return DEFAULT_THEME_PREF
  }
}

export function defaultPaletteForMode(mode: ResolvedTheme): PaletteId {
  return mode === 'dark' ? DEFAULT_DARK_PALETTE : DEFAULT_PALETTE
}

export function hasStoredThemeSettings(): boolean {
  try {
    return localStorage.getItem(SETTINGS_STORAGE_KEY) !== null || localStorage.getItem(LEGACY_PALETTE_STORAGE_KEY) !== null
  } catch {
    return false
  }
}

/** The legacy palette key is read only when the recipe record does not yet
 *  exist, giving existing installs a lossless one-time migration path. When no
 *  preset has been explicitly pinned, Light and Dark modes each inherit their
 *  own Atelier default (`champagne` for Light, `alpine` for Dark). */
export function loadThemeSettings(mode?: ResolvedTheme): ThemeSettings {
  const fallbackMode = mode ?? resolveTheme(loadThemePref(), systemPrefersDark())
  const fallback = defaultPaletteForMode(fallbackMode)
  try {
    const current = localStorage.getItem(SETTINGS_STORAGE_KEY)
    if (current !== null) return parseThemeSettings(current, fallback)
    const legacy = localStorage.getItem(LEGACY_PALETTE_STORAGE_KEY)
    if (legacy !== null) return themeSettingsForPreset(parsePalettePref(legacy))
    return themeSettingsForPreset(fallback)
  } catch {
    return themeSettingsForPreset(fallback)
  }
}

export function saveThemePref(pref: ThemePref): void {
  try {
    localStorage.setItem(MODE_STORAGE_KEY, pref)
  } catch {
    /* ignore quota / privacy-mode errors */
  }
  const resolved = resolveTheme(pref, systemPrefersDark())
  applyTheme(pref, loadThemeSettings(resolved))
}

export function saveThemeSettings(settings: ThemeSettings): void {
  const normalized = parseThemeSettings(JSON.stringify(settings))
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(normalized))
  } catch {
    /* ignore quota / privacy-mode errors */
  }
  applyTheme(loadThemePref(), normalized)
}

export function resetThemeToModeDefaults(): ThemeSettings {
  try {
    localStorage.removeItem(SETTINGS_STORAGE_KEY)
    localStorage.removeItem(LEGACY_PALETTE_STORAGE_KEY)
  } catch {
    /* ignore quota / privacy-mode errors */
  }
  const pref = loadThemePref()
  const resolved = resolveTheme(pref, systemPrefersDark())
  const settings = themeSettingsForPreset(defaultPaletteForMode(resolved))
  applyTheme(pref, settings)
  return settings
}

/* ── Pure recipe → token derivation ───────────────────────────────────────── */

type Rgb = [number, number, number]

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

function hslToRgb(hue: number, saturation: number, lightness: number): Rgb {
  const h = ((hue % 360) + 360) % 360
  const s = saturation / 100
  const l = lightness / 100
  const chroma = (1 - Math.abs(2 * l - 1)) * s
  const segment = h / 60
  const x = chroma * (1 - Math.abs((segment % 2) - 1))
  let rgb: Rgb = [0, 0, 0]
  if (segment < 1) rgb = [chroma, x, 0]
  else if (segment < 2) rgb = [x, chroma, 0]
  else if (segment < 3) rgb = [0, chroma, x]
  else if (segment < 4) rgb = [0, x, chroma]
  else if (segment < 5) rgb = [x, 0, chroma]
  else rgb = [chroma, 0, x]
  const offset = l - chroma / 2
  return rgb.map((channel) => channel + offset) as Rgb
}

function rgbToHex(rgb: Rgb): string {
  return `#${rgb.map((channel) => Math.round(clamp(channel, 0, 1) * 255).toString(16).padStart(2, '0')).join('')}`
}

function color(hue: number, saturation: number, lightness: number): string {
  return rgbToHex(hslToRgb(hue, saturation, lightness))
}

function luminance(rgb: Rgb): number {
  const linear = rgb.map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
}

function ratio(a: Rgb, b: Rgb): number {
  const first = luminance(a)
  const second = luminance(b)
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)
}

function alphaBlend(fg: Rgb, bg: Rgb, alpha: number): Rgb {
  return [
    fg[0] * alpha + bg[0] * (1 - alpha),
    fg[1] * alpha + bg[1] * (1 - alpha),
    fg[2] * alpha + bg[2] * (1 - alpha),
  ]
}

function readableLightness(hue: number, saturation: number, backgrounds: readonly Rgb[], mode: ResolvedTheme, target: number, start?: number): number {
  let lightness = start ?? (mode === 'light' ? 38 : 70)
  const direction = mode === 'light' ? -0.5 : 0.5
  while (
    backgrounds.some((background) => ratio(hslToRgb(hue, saturation, lightness), background) < target) &&
    lightness > 6 && lightness < 95
  ) {
    lightness += direction
  }
  return lightness
}

/** Directional lightness stepper for structural planes and architectural lines:
 *  guarantees both strict luminance polarity (darker than reference grounds in
 *  Light mode, lighter in Dark mode) and a minimum perceptual contrast step. */
function stepSurfaceLightness(
  hue: number,
  saturation: number,
  startLightness: number,
  referenceGrounds: readonly Rgb[],
  isLight: boolean,
  minRatio: number,
  minLightness: number,
  maxLightness: number,
): number {
  let lightness = clamp(startLightness, minLightness, maxLightness)
  const step = isLight ? -0.5 : 0.5
  while (
    referenceGrounds.some((ground) => {
      const candidate = hslToRgb(hue, saturation, lightness)
      const ordered = isLight
        ? luminance(candidate) < luminance(ground)
        : luminance(candidate) > luminance(ground)
      return !ordered || ratio(candidate, ground) < minRatio
    }) &&
    lightness > minLightness &&
    lightness < maxLightness
  ) {
    const next = clamp(lightness + step, minLightness, maxLightness)
    if (next === lightness) break
    lightness = next
  }
  return lightness
}

/** Solid fill lightness carrying white text. Dark mode takes the lightest value
 *  above 4.65:1 so solid fills keep a crisp edge against obsidian grounds; light
 *  mode deepens to 6.4:1 so CTAs read as weighty haute-couture garnet/bronze/blue
 *  rather than bright candy fills on warm cotton paper. */
function solidLightness(hue: number, saturation: number, mode: ResolvedTheme): number {
  let lightness = 60
  const white: Rgb = [1, 1, 1]
  const target = mode === 'light' ? 6.4 : 4.65
  while (ratio(hslToRgb(hue, saturation, lightness), white) < target && lightness > 10) lightness -= 1
  return lightness
}

/** Smooth 0..1 weight for the yellow/gold/olive band (26°–106°): radiant
 *  champagne silk at high Light luminance, but muddy khaki-brown if given high
 *  saturation in Dark mode. Damping dark saturation here turns warm gold/amber
 *  grounds into deep jet obsidian lacquer instead of olive mud, while jewel
 *  hues (emerald, sapphire, Klein cobalt, burgundy, amethyst) stay lush. */
function warmDarkObsidianWeight(hue: number): number {
  const h = ((hue % 360) + 360) % 360
  const dist = Math.abs(h - 62)
  if (dist >= 46) return 0
  if (dist <= 26) return 1
  return 0.5 * (1 + Math.cos(((dist - 26) / 20) * Math.PI))
}

export function deriveThemeTokens(recipe: ThemeRecipe, mode: ResolvedTheme): ThemeTokenMap {
  const { groundHue, groundChroma, inkHue, actionHue, responseHue, energy, separation, rail, tint } = recipe
  const isLight = mode === 'light'
  const warmObsidian = isLight ? 0 : warmDarkObsidianWeight(groundHue)
  const warmResponseObsidian = isLight ? 0 : warmDarkObsidianWeight(responseHue)
  const groundSat = isLight
    ? clamp(groundChroma * 1.85, 0, 86)
    : clamp(groundChroma * 1.32, 0, 62) * (1 - 0.72 * warmObsidian)
  const canvasLightness = isLight
    ? clamp(99.3 - groundChroma * 0.036, 97.4, 99.5)
    : 5.8 + groundSat * 0.048 - warmObsidian * 0.4
  const surfaceLightness = isLight
    ? 100
    : canvasLightness + 3.6 + separation * 0.16

  // Plane-0 rail lightness across all four treatments (`flush`, `tonal`,
  // `response`, `contrast`) always sits below Plane-2 `surface` in luminance.
  const tonalSidebarLightness = isLight
    ? canvasLightness - 2.6 - separation * 0.11
    : Math.max(3.4, canvasLightness - 2.2 - separation * 0.06)
  const contrastSidebarLightness = isLight
    ? canvasLightness - 4.0 - separation * 0.14
    : Math.max(2.2, canvasLightness - 3.4 - separation * 0.08)

  const tintSaturation = clamp(energy * 0.76, 18, 76)
  const tintLightness = isLight ? 100 - tint * 0.44 : Math.min(19.5, surfaceLightness + tint * 0.46)

  const surfaceRgb = hslToRgb(groundHue, isLight ? 0 : clamp(groundSat * 0.86, 0, 56), surfaceLightness)
  const canvasRgb = hslToRgb(groundHue, groundSat, canvasLightness)
  const tonalSidebarRgb = hslToRgb(groundHue, clamp(groundSat * 0.96, 0, 82), tonalSidebarLightness)
  const contrastSidebarRgb = hslToRgb(groundHue, clamp(groundSat * 0.98, 0, 84), contrastSidebarLightness)
  const responseSidebarSat = isLight
    ? clamp(tintSaturation * 0.82, 20, 68)
    : clamp(tintSaturation * 0.82, 22, 62) * (1 - 0.55 * warmResponseObsidian)
  let responseSidebarLightness = isLight
    ? canvasLightness - 2.8 - separation * 0.10
    : clamp(canvasLightness - 0.4 - separation * 0.04, 3.8, surfaceLightness - 3.4)
  if (isLight) {
    const maxLightDrop = 1.11 + separation * 0.004
    while (
      ratio(surfaceRgb, hslToRgb(responseHue, responseSidebarSat, responseSidebarLightness)) > maxLightDrop &&
      responseSidebarLightness < 97.2
    ) {
      responseSidebarLightness += 0.4
    }
  } else {
    while (
      luminance(hslToRgb(responseHue, responseSidebarSat, responseSidebarLightness)) >= luminance(surfaceRgb) * 0.62 &&
      responseSidebarLightness > 3.0
    ) {
      responseSidebarLightness -= 0.4
    }
  }
  const responseSidebarRgb = hslToRgb(responseHue, responseSidebarSat, responseSidebarLightness)

  const activeSidebarRgb = rail === 'flush'
    ? canvasRgb
    : rail === 'tonal'
      ? tonalSidebarRgb
      : rail === 'response'
        ? responseSidebarRgb
        : contrastSidebarRgb

  const panelSat = clamp(groundSat * 0.88, 0, 74)
  const panelTwoSat = isLight ? clamp(groundSat * 0.68, 0, 54) : clamp(groundSat * 0.90, 0, 76)
  const panelLightness = isLight
    ? canvasLightness - 1.8 - separation * 0.22
    : surfaceLightness + 2.0 + separation * 0.20
  const basePanelTwoLightness = isLight
    ? Math.min(panelLightness - 2.4 - separation * 0.20, tonalSidebarLightness - 3.0)
    : Math.min(20.5 - warmObsidian * 2.4, panelLightness + 2.0 + separation * 0.20)
  const panelTwoLightness = stepSurfaceLightness(
    groundHue,
    panelTwoSat,
    basePanelTwoLightness,
    [activeSidebarRgb, canvasRgb],
    isLight,
    isLight ? 1.072 : 1.15,
    isLight ? 62 : 11,
    isLight ? 95 : 24,
  )

  const panelRgb = hslToRgb(groundHue, panelSat, panelLightness)
  const panelTwoRgb = hslToRgb(groundHue, panelTwoSat, panelTwoLightness)

  const lineSat = isLight ? clamp(groundSat * 0.38, 6, 30) : clamp(groundSat * 0.65, 8, 52)
  const strongLineSat = isLight ? clamp(groundSat * 0.32, 6, 26) : clamp(groundSat * 0.72, 10, 56)
  const lineLightness = stepSurfaceLightness(
    groundHue,
    lineSat,
    isLight ? canvasLightness - 9.5 - separation * 0.38 : surfaceLightness + 10.2 + separation * 0.38,
    [surfaceRgb, canvasRgb],
    isLight,
    isLight ? 1.33 : 1.50,
    isLight ? 62 : 16,
    isLight ? 92 : 38,
  )
  const strongLineLightness = stepSurfaceLightness(
    groundHue,
    strongLineSat,
    isLight ? lineLightness - 8.0 : lineLightness + 8.6,
    [surfaceRgb, canvasRgb],
    isLight,
    isLight ? 1.74 : 1.86,
    isLight ? 48 : 22,
    isLight ? 86 : 50,
  )

  const accentTintRgb = hslToRgb(actionHue, tintSaturation, tintLightness)
  const responseTintRgb = hslToRgb(
    responseHue,
    isLight ? tintSaturation : tintSaturation * (1 - 0.45 * warmResponseObsidian),
    tintLightness,
  )
  const userBubbleHue = !isLight && warmResponseObsidian > 0.5 ? groundHue : responseHue
  const userBubbleSat = isLight
    ? clamp(tintSaturation * 0.68, 16, 48)
    : warmResponseObsidian > 0.5
      ? clamp(groundSat * 0.92, 12, 54)
      : clamp(tintSaturation * 0.55, 16, 42)
  const userBubbleRgb = hslToRgb(
    userBubbleHue,
    userBubbleSat,
    isLight ? clamp(tintLightness + 1.0, 0, 98.5) : clamp(surfaceLightness + 3.4, 0, 20.5),
  )

  const neutralTextBackgrounds = [surfaceRgb, canvasRgb, activeSidebarRgb, panelRgb, panelTwoRgb, userBubbleRgb]
  const inkSaturation = clamp(8 + groundSat * 0.14, 6, 20)
  const faintInkSaturation = clamp(6 + groundSat * 0.12, 5, 16)
  const inkSoftLightness = readableLightness(inkHue, inkSaturation, neutralTextBackgrounds, mode, 6.1, isLight ? 30 : 76)
  const inkFaintLightness = readableLightness(inkHue, faintInkSaturation, neutralTextBackgrounds, mode, 4.65, isLight ? 50 : 58)
  const accentLightness = readableLightness(actionHue, energy, neutralTextBackgrounds, mode, 4.65)
  const responseLightness = readableLightness(responseHue, energy, neutralTextBackgrounds, mode, 4.65)
  const accentRgb = hslToRgb(actionHue, energy, accentLightness)
  const responseRgb = hslToRgb(responseHue, energy, responseLightness)
  const accentHoverBgs = neutralTextBackgrounds.map((bg) => alphaBlend(accentRgb, bg, 0.2))
  const responseHoverBgs = neutralTextBackgrounds.map((bg) => alphaBlend(responseRgb, bg, 0.2))
  const accentStrongLightness = readableLightness(
    actionHue,
    energy,
    [...neutralTextBackgrounds, accentTintRgb, ...accentHoverBgs],
    mode,
    4.65,
    isLight ? accentLightness - 4 : accentLightness + 6,
  )
  const responseStrongLightness = readableLightness(
    responseHue,
    energy,
    [...neutralTextBackgrounds, responseTintRgb, ...responseHoverBgs],
    mode,
    4.65,
    isLight ? responseLightness - 4 : responseLightness + 6,
  )
  const accentSolidLightness = solidLightness(actionHue, energy, mode)
  const responseSolidLightness = solidLightness(responseHue, energy, mode)

  return {
    '--color-canvas': rgbToHex(canvasRgb),
    '--color-sidebar': rail === 'flush' ? 'var(--color-canvas)' : rgbToHex(activeSidebarRgb),
    '--color-surface': rgbToHex(surfaceRgb),
    '--color-panel': rgbToHex(panelRgb),
    '--color-panel-2': rgbToHex(panelTwoRgb),
    '--color-ink': color(inkHue, clamp(10 + groundSat * 0.16, 8, 22), isLight ? 8.0 : 95.5),
    '--color-ink-soft': color(inkHue, inkSaturation, inkSoftLightness),
    '--color-ink-faint': color(inkHue, faintInkSaturation, inkFaintLightness),
    '--color-line': color(groundHue, lineSat, lineLightness),
    '--color-line-strong': color(groundHue, strongLineSat, strongLineLightness),
    '--color-accent': color(actionHue, energy, accentLightness),
    '--color-accent-strong': color(actionHue, energy, accentStrongLightness),
    '--color-accent-tint': rgbToHex(accentTintRgb),
    '--color-accent-solid': color(actionHue, energy, accentSolidLightness),
    '--color-accent-solid-strong': color(actionHue, energy, Math.max(10, accentSolidLightness - 6)),
    '--color-co': color(responseHue, energy, responseLightness),
    '--color-co-strong': color(responseHue, energy, responseStrongLightness),
    '--color-co-tint': rgbToHex(responseTintRgb),
    '--color-co-solid': color(responseHue, energy, responseSolidLightness),
    '--color-userbubble': rgbToHex(userBubbleRgb),
  }
}

export function paletteSwatch(palette: (typeof PALETTES)[number]): string {
  return deriveThemeTokens(palette.recipe, 'light')['--color-accent']
}

/* ── The one DOM apply funnel ─────────────────────────────────────────────── */

function systemPrefersDark(): boolean {
  return typeof matchMedia === 'function' && matchMedia(DARK_QUERY).matches
}

function applyTheme(pref: ThemePref, settings: ThemeSettings): void {
  const resolved = resolveTheme(pref, systemPrefersDark())
  const recipe = effectiveThemeRecipe(settings)
  const root = document.documentElement
  root.dataset.theme = resolved
  root.dataset.palette = settings.preset
  root.dataset.themeFinish = recipe.finish
  const tokens = deriveThemeTokens(recipe, resolved)
  for (const token of PALETTE_TOKENS) root.style.setProperty(token, tokens[token])
}

/** Boot-time wiring: apply stored state before React renders, then re-resolve on
 *  OS-mode or cross-tab changes. */
export function initTheme(): void {
  const applyCurrent = () => {
    const pref = loadThemePref()
    const resolved = resolveTheme(pref, systemPrefersDark())
    applyTheme(pref, loadThemeSettings(resolved))
  }
  applyCurrent()
  if (typeof matchMedia === 'function') {
    matchMedia(DARK_QUERY).addEventListener('change', applyCurrent)
  }
  window.addEventListener('storage', (event) => {
    if ([MODE_STORAGE_KEY, SETTINGS_STORAGE_KEY, LEGACY_PALETTE_STORAGE_KEY].includes(event.key ?? '')) {
      applyCurrent()
    }
  })
}
