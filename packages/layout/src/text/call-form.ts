import { strong } from './markdown'
import type { TextForm } from './text-form'

// A call is joined only in the app, with a microphone and a camera, and whether one goes on is live, which a text does
// not follow: a `Call` reads as its name alone, as the blocks of the signed-in person's own data read as their heading.
const Call: TextForm = () => strong('Call')

export const callForms: Record<string, TextForm> = { Call }
