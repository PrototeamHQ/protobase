import { createContext, useContext } from 'react'

/** How tightly a form draws its fields: Protobase's own size, or `compact`, a step smaller with less room between them. */
export type Density = 'default' | 'compact'

const DensityContext = createContext<Density>('default')

/** Puts a density around a form's fields and choices. */
export const DensityProvider = DensityContext.Provider

/** The density of the form around a field. */
export const useDensity = () => useContext(DensityContext)
