import type { CSSProperties } from 'react'

/**
 * A small logo before a link's or an action's label, such as another app's in a menu; it only decorates, as the label
 * names it. `tint` `text` draws it in the text's colour, as a mask of its shape, so a one-colour mark follows dark mode;
 * `alone` draws a wordmark that stands for the label, as wide as it is.
 */
export const ItemLogo = ({ src, tint, alone }: { src: string | undefined; tint?: 'text' | undefined; alone?: boolean }) => {
  if (src === undefined) return null
  // A logo alone, such as a wordmark, keeps its own width at the text's height
  if (alone) return <img src={src} alt="" className="h-4 w-auto max-w-40 shrink-0 object-contain" />
  if (tint !== 'text') return <img src={src} alt="" className="size-4 shrink-0 object-contain" />
  const mask = `url("${src.replaceAll('"', '%22')}") center / contain no-repeat`
  const style: CSSProperties = { mask, WebkitMask: mask }
  return <span aria-hidden="true" data-logo-tint="text" className="size-4 shrink-0 bg-current" style={style} />
}
