// File names for the two downloads, and the download itself.

const SLUG_MAX = 80;

export function fileSlug(name: string): string {
  const slug = name
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")
    .replace(/^-/, "")
    .slice(0, SLUG_MAX)
    .replace(/-$/, "");
  return slug === "" ? "session" : slug;
}

export function exportFileNames(sessionName: string): { markdown: string; json: string } {
  const slug = fileSlug(sessionName);
  return { markdown: `${slug}-review.md`, json: `${slug}-labels.json` };
}

export function downloadText(text: string, fileName: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  // Revoking at once can cancel the download in some browsers before it has read the blob.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
