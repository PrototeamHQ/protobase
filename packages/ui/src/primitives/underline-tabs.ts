import { cn } from '../lib/cn'

/** Tabs as words over a rule, the shown one underlined: the strip's and each tab's classes. */
export const underlineTabsClass = {
  strip: 'flex gap-1 border-b',
  tab: (current: boolean) =>
    cn('-mb-px inline-flex h-9 items-center whitespace-nowrap border-b-2 px-3 font-medium transition-colors', current ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'),
}
