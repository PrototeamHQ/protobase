import { describe, expect, it } from 'vitest'
import { ActionGroup, Box, FunctionData, Text, type LayoutNode, type ShellModel } from '@protobase/layout'
import type { ViewModel } from '@protobase/schema'
import { checkTreeClasses, configTrees, treeClassProblems } from './check-tree-classes'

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

describe('the trees and props it checks', () => {
  it("checks a part's classes, such as a group's line and a read's loading and failure lines", () => {
    const parts = Box({ children: [ActionGroup({ lineClassName: 'line-glow', children: [] }), FunctionData({ name: 'devices', function: 'devices', loadingClassName: 'text-muted-foreground', failureClassName: 'fail-glow' })] })
    expect(treeClassProblems([{ at: 'Page "home"', tree: parts }]).map((problem) => problem.match(/class "([^"]+)"/)![1])).toEqual(['line-glow', 'fail-glow'])
  })

  it("reads the shell's end of the top bar and a named list's cards", () => {
    const shell = { topBar: [], topBarEnd: [tree('end-glow')], banner: [] } as unknown as ShellModel
    const view = { resource: 'tasks', layout: [], fields: {}, lists: [{ name: 'mine', names: { singular: 'Task', plural: 'My tasks' }, list: { displays: [{ kind: 'cards', name: 'cards', cardTree: tree('card-glow') }] } }] } as unknown as ViewModel
    const trees = configTrees({ pages: [], dialogs: [], views: [view], shell })
    expect(treeClassProblems(trees)).toEqual([
      'View "tasks" list "mine" display "cards" card: <Box> › <Text> uses class "card-glow", which the shell\'s stylesheet does not have',
      'The shell: <Box> › <Text> uses class "end-glow", which the shell\'s stylesheet does not have',
    ])
  })

  it("reads the fallback of a field's frame, which draws where the frame does not", () => {
    const shell = { topBar: [], topBarEnd: [], banner: [] } as unknown as ShellModel
    const view = { resource: 'tasks', layout: [], fields: { due: { frame: { type: 'DueDial', props: {}, children: [], custom: true, fallback: [tree('fallback-glow')] } } } } as unknown as ViewModel
    expect(treeClassProblems(configTrees({ pages: [], dialogs: [], views: [view], shell }))).toEqual([
      'View "tasks" frame <DueDial> fallback: <Box> › <Box> › <Text> uses class "fallback-glow", which the shell\'s stylesheet does not have',
    ])
  })
})

