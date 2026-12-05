export type PageItem = number | 'gap';

/**
 * Page buttons for a 0-based current page: first, last, and one either side of the current one,
 * with gaps between. Always 7 slots once there are more than 7 pages, so the pager never changes
 * width while clicking through.
 */
export function pageItems(current: number, pages: number): PageItem[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i);
  if (current <= 3) return [0, 1, 2, 3, 4, 'gap', pages - 1];
  if (current >= pages - 4) return [0, 'gap', pages - 5, pages - 4, pages - 3, pages - 2, pages - 1];
  return [0, 'gap', current - 1, current, current + 1, 'gap', pages - 1];
}
