// A file the player keeps, offered as a browser download (a saved replay; SaveService.exportFile does the same for a .tcsave). Nothing is sent anywhere.

export function offerDownload(name: string, bytes: Uint8Array, type = 'application/json'): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
