import type { FlowStep } from '@protobase/schema'

/** A flow's switch steps, each a problem in an app without organizations, which has none to switch to. */
export const switchStepProblems = (steps: readonly FlowStep[], organizations: boolean) =>
  organizations ? [] : steps.flatMap((step, index) => ('switchOrganization' in step ? [`step ${index + 1}: switches the organization, but the app's sign-in has no organizations`] : []))
