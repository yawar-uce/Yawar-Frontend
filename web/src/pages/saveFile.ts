import { Capacitor } from '@capacitor/core';
import type { ApiFile } from '@yawar/shared';

/**
 * Hands a downloaded file to the user under the name the API gave it.
 *
 * Browsers and Electron click a temporary link whose object URL lives only for the click. The Android
 * WebView ignores that, so in the Capacitor app the file goes to the app cache and the system share sheet
 * opens (save to Files or Drive, send it). Either way nothing is kept in storage or caches afterwards and
 * nothing is logged.
 */
export async function saveFile(file: ApiFile): Promise<void> {
  if (Capacitor.isNativePlatform()) return shareNative(file);
  saveInBrowser(file);
}

function saveInBrowser({ blob, fileName }: ApiFile): void {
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

/** The client already sanitizes the name; this keeps a path out of the cache write regardless. */
const safeName = (fileName: string) =>
  fileName.split(/[\\/]/).pop()?.trim() || 'yawar-my-data.json';

/** Closing the share sheet without choosing anything is not a failure. */
const isCancelled = (error: unknown) => error instanceof Error && /cancel/i.test(error.message);

async function shareNative({ blob, fileName }: ApiFile): Promise<void> {
  const [{ Directory, Encoding, Filesystem }, { Share }] = await Promise.all([
    import('@capacitor/filesystem'),
    import('@capacitor/share'),
  ]);
  const path = safeName(fileName);

  await Filesystem.writeFile({
    path,
    data: await blob.text(),
    directory: Directory.Cache,
    encoding: Encoding.UTF8,
  });
  try {
    const { uri } = await Filesystem.getUri({ path, directory: Directory.Cache });
    await Share.share({ title: path, files: [uri] });
  } catch (error) {
    if (!isCancelled(error)) throw error;
  } finally {
    // The copy in the cache must not outlive the share; a failed delete changes nothing for the donor.
    await Filesystem.deleteFile({ path, directory: Directory.Cache }).catch(() => undefined);
  }
}
