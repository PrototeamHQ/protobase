import { describe, expect, it } from 'vitest'
import { Page } from './blocks'
import { customElement as component } from './testing/custom-element'
import { Box, Row } from './elements'
import { ListDisplay, ListFilters, ListHeader, ListPage, ListSearch } from './list-page-blocks'
import { listPageProblems } from './list-page-tree'

describe('listPageProblems', () => {
  it('takes the list blocks in any order, arranged in rows and boxes', () => {
    expect(listPageProblems(ListPage({ children: [Row({ children: [ListHeader({}), ListSearch({})] }), ListDisplay({}), ListFilters({})] }))).toEqual([])
  })

  it('needs a ListPage root, and only there', () => {
    expect(listPageProblems(Box({ children: ListPage({}) }))).toEqual(['the root element is <Box>, it must be <ListPage>', '<Box> › <ListPage>: <ListPage> is only allowed as the root'])
  })

  it('refuses blocks that read on their own, and custom components', () => {
    const Badge = component('Badge')
    expect(listPageProblems(ListPage({ children: [Page({ title: 'Home' }), Badge({})] }))).toEqual([
      "<ListPage> › <Page>: <Page> cannot sit in a list page: it holds the list page's blocks and Row, Column, Box, Text, Link, Trans",
      '<ListPage> › <Badge>: a list page holds only built-in blocks; <Badge> is no built-in block, such as a frame element',
    ])
  })

  it('refuses an element that scrolls inside', () => {
    expect(listPageProblems(ListPage({ children: Box({ className: 'max-h-96 md:overflow-y-auto', children: ListDisplay({}) }) }))).toEqual([
      '<ListPage> › <Box>: scrolls inside (overflow-auto or overflow-scroll): the page itself scrolls',
    ])
  })
})
