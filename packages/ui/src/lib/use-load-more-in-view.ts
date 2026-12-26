import { useEffect } from 'react'

/** Loads another page while the sentinel is in view of the list, checking again when the list grows. */
export const useLoadMoreInView = (list: HTMLElement | null, sentinel: HTMLElement | null, loaded: number, loadMore: (() => unknown) | undefined) => {
  useEffect(() => {
    if (!list || !sentinel || !loadMore) return
    const observer = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && loadMore(), { root: list })
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [list, sentinel, loaded, loadMore])
}
