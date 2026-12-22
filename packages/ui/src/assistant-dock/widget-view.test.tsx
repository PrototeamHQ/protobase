import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { AssistantWidgetPart } from '@protobase/schema'
import { WidgetView } from './widget-view'

const part = (fallback?: AssistantWidgetPart['fallback']) => ({ type: 'widget', name: 'UsageChart', props: {}, ...(fallback && { fallback }) }) as AssistantWidgetPart

describe('a widget part', () => {
  it('draws its fallback card, saying the app cannot show it live', () => {
    const html = renderToStaticMarkup(<WidgetView part={part({ title: 'CPU usage this week', body: 'Peaked at 82% on Tuesday.' })} />)
    for (const shown of ['CPU usage this week', 'Peaked at 82% on Tuesday.', 'This version of the app cannot show it live.']) expect(html).toContain(shown)
  })

  it('names the part without a fallback', () => {
    expect(renderToStaticMarkup(<WidgetView part={part()} />)).toContain('UsageChart: This version of the app cannot show it live.')
  })
})
