import type { ApiFile } from '@yawar/shared';

/**
 * Hands a downloaded file to the browser under the name the API gave it. The object URL lives only
 * for the click: nothing is kept in storage or caches and the link never reaches the page.
 */
export function saveFile({ blob, fileName }: ApiFile): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.hidden = true;
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    URL.revokeObjectURL(url);
  }
}
