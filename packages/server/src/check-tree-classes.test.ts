import { describe, expect, it } from 'vitest'
import { Box, Text, type LayoutNode } from '@protobase/layout'
import { checkTreeClasses, treeClassProblems } from './check-tree-classes'

const tree = (className: string, from?: string): LayoutNode => Box({ className: 'flex gap-2', children: [{ ...Text({ className, children: 'Hi' }), ...(from !== undefined && { from }) }] })

describe('treeClassProblems', () => {
  it("passes the classes of the shell's stylesheet", () => {
    expect(treeClassProblems([{ at: 'Page "home"', tree: tree('text-muted-foreground md:flex') }])).toEqual([])
  })
  it('names each class no rule of the shell has, with the tree, the element and the named tree it came from', () => {
    expect(treeClassProblems([{ at: 'Page "home"', tree: tree('text-muted-foreground brand-glow', 'Hero') }])).toEqual([
      'Page "home": <Box> › <Text in Hero> uses class "brand-glow", which the shell\'s stylesheet does not have',
    ])
    expect(() => checkTreeClasses([{ at: 'View "tasks" blocks', tree: tree('rotate-[13deg]') }])).toThrow('View "tasks" blocks: <Box> › <Text> uses class "rotate-[13deg]"')
  })
})
