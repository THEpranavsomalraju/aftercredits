/**
 * Hands a file the page made to the browser to save. Browser only.
 * A link pressed by the page is how a browser is asked to save a file it was not sent.
 */
export function saveFile(name: string, file: Blob): void {
  const address = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = address;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  // The browser has the file by the time the press returns. Letting go a little later is the safe side.
  setTimeout(() => URL.revokeObjectURL(address), 1000);
}
