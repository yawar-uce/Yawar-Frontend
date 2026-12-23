/**
 * The frame of the staff screens: the chunk that holds it is the code the inventory and the blood request screens share (the
 * frame, the reads, the texts and the failure handling of ms-inventory).
 */
export const STAFF_CORE_ANCHOR = 'web/src/pages/inventory/InventoryFrame.tsx';

/**
 * The file name of a chunk (`output.chunkFileNames`). Only a NAME: the bundler still decides what is shared, so nothing moves
 * between chunks and the entry is untouched. The chunk with the frame is called `staff-core-*`, which is how
 * scripts/check-bundle-size.mjs finds it: it is downloaded once, cached, and budgeted apart from each staff route.
 */
export function chunkFileName({ moduleIds }: { moduleIds: readonly string[] }): string {
  const isCore = moduleIds.some((id) => id.replaceAll('\\', '/').endsWith(`/${STAFF_CORE_ANCHOR}`));
  return isCore ? 'assets/staff-core-[hash].js' : 'assets/[name]-[hash].js';
}
