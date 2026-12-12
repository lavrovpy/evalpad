// Copying with a fallback: the clipboard API is missing outside secure contexts and refuses
// when the document has lost focus, while a selection copy still works in both cases.

export interface CopyEnv {
  writeText?: (text: string) => Promise<void>;
  /** Copies through a temporary selection. True when the browser says it copied. */
  execCopy(text: string): boolean;
}

export async function copyText(text: string, env: CopyEnv): Promise<boolean> {
  if (env.writeText) {
    try {
      await env.writeText(text);
      return true;
    } catch {
      // Fall through to the selection copy.
    }
  }
  try {
    return env.execCopy(text);
  } catch {
    return false;
  }
}

export function browserCopyEnv(): CopyEnv {
  const clipboard = typeof navigator === "undefined" ? undefined : navigator.clipboard;
  return {
    ...(clipboard ? { writeText: (text: string) => clipboard.writeText(text) } : {}),
    execCopy: selectionCopy,
  };
}

function selectionCopy(text: string): boolean {
  const previous = document.activeElement;
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.setAttribute("aria-hidden", "true");
  area.style.position = "fixed";
  area.style.top = "0";
  area.style.left = "0";
  area.style.opacity = "0";
  document.body.append(area);
  area.select();
  try {
    return document.execCommand("copy");
  } finally {
    area.remove();
    if (previous instanceof HTMLElement) previous.focus();
  }
}
