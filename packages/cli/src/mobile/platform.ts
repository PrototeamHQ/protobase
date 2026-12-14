export const platforms = ['ios', 'android'] as const

/** The platform a mobile command builds for. */
export type Platform = (typeof platforms)[number]

/** How help and messages name each platform. */
export const platformLabels: Record<Platform, string> = { ios: 'iOS', android: 'Android' }
