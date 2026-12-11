export function randomizedFilename(name: string): string {
  const extensionStart = name.lastIndexOf('.');
  return crypto.randomUUID() + (extensionStart > 0 ? name.slice(extensionStart) : '');
}

/** Use the current composer preference even when the file was picked before it changed. */
export function uploadFilename(original: Blob, uploaded: Blob, randomize: boolean): string {
  const originalName = original instanceof File ? original.name : 'file';
  if (!randomize) return originalName;
  if (original instanceof File && uploaded instanceof File && uploaded.name !== originalName)
    return uploaded.name;
  return randomizedFilename(originalName);
}
