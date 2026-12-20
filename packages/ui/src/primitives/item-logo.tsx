/** A small logo before a link's or an action's label, such as another app's in a menu; it only decorates, as the label names it. */
export const ItemLogo = ({ src }: { src: string | undefined }) => (src === undefined ? null : <img src={src} alt="" className="size-4 shrink-0 object-contain" />)
