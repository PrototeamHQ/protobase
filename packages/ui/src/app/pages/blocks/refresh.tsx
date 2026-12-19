import { useEffect, useMemo } from 'react'
import { walkTree, type LayoutNode, type RefreshProps } from '@protobase/layout'
import { useLayoutRecord, useScopeStack } from '../record-scope'
import { useStackConditions } from '../use-conditions'
import { useRefreshResource } from '../use-layout-data'
import { propsOf, type BlockProps } from './block-props'

// The props of a block that name the resources it reads
const readProps = ['resource', 'reference', 'nodes', 'edges']

/** The resources the blocks inside `node` read, each once. */
export const refreshedResources = (node: LayoutNode): string[] => {
  const found = new Set<string>()
  walkTree(node, (inner) => {
    for (const prop of readProps) if (typeof inner.props[prop] === 'string') found.add(inner.props[prop])
  })
  return [...found]
}

/**
 * Its children, read again every `every` seconds while `when` holds and the tab is in view: every read of the resources
 * the blocks inside it read, and of the record around it, whose read tells when `when` stops holding. Nothing is read
 * again while a value `when` reads loads, or once it does not hold.
 */
export const RefreshBlock = ({ node, children, className }: BlockProps) => {
  const { every, when } = propsOf<RefreshProps>(node)
  const [holds] = useStackConditions(when === undefined ? [] : [when], useScopeStack())
  const active = when === undefined || holds === true
  const around = useLayoutRecord()?.model.name
  const refresh = useRefreshResource()
  const resources = useMemo(() => [...new Set([...refreshedResources(node), ...(around === undefined ? [] : [around])])], [node, around])
  const key = resources.join('\n')
  useEffect(() => {
    if (!active || resources.length === 0) return
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh(...resources)
    }, every * 1000)
    return () => clearInterval(timer)
    // The resources are named by their key, so a new list of the same ones keeps the timer
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, every, refresh, key])
  return className === undefined ? <>{children}</> : <div className={className}>{children}</div>
}
