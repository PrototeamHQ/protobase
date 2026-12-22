import { createContext, useContext } from 'react'

/** Whether a frame drawn here fills the area around it, as a record page's frame does, instead of sizing to its page. */
export const FrameFillContext = createContext(false)

export const useFrameFills = () => useContext(FrameFillContext)
