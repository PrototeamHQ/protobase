type PresetSource = {
  name: string
  source: string
  /** Whether it processes images with sharp, which the Protobase images have and any other machine installs. */
  usesSharp?: boolean
}

/** The presets a new app starts from, each written from a project in this repository's tests/apps/. */
export const presets = [
  { name: 'automations', source: 'tests/apps/automations' },
  { name: 'erp', source: 'tests/apps/erp' },
  { name: 'property-portal', source: 'tests/apps/property-portal', usesSharp: true },
  { name: 'real-estate', source: 'tests/apps/real-estate' },
  { name: 'scratch', source: 'tests/apps/scratch' },
] as const satisfies PresetSource[]

export type Preset = (typeof presets)[number]
