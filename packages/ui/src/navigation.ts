import type { Menu } from '@weact/api'
/** Intersect the returned menu with this application's compiled routes. */
export function visibleMenu(items: Menu[], paths: Set<string>): Menu[] {
  return items.flatMap((item): Menu[] => {
    if (item.children?.length) {
      const children = visibleMenu(item.children, paths)
      return children.length ? [{ ...item, children }] : []
    }
    return item.path && paths.has(item.path) ? [item] : []
  })
}
export function links(items: Menu[]): Menu[] {
  return items.flatMap((item) => (item.children?.length ? links(item.children) : [item]))
}
