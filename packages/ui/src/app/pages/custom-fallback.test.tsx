import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { LayoutNode } from '@protobase/layout'
import { RenderNode } from './render-node'

// An element that is no block and no frame element, which the server refuses in an app's config
const custom = (fallback?: LayoutNode['fallback']): LayoutNode => ({ type: 'UsageChart', props: {}, children: [], custom: true, ...(fallback && { fallback }) })

describe('an element the app cannot draw', () => {
  it('draws its fallback', () => {
    const html = renderToStaticMarkup(<RenderNode node={custom(['Open the chart on the web'])} />)
    expect(html).toContain('Open the chart on the web')
    expect(html).not.toContain('not a block')
  })

  it('says it is no block without a fallback', () => {
    expect(renderToStaticMarkup(<RenderNode node={custom()} />)).toContain('UsageChart is not a block this version of the app knows.')
  })
})
