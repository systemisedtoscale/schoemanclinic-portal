import "server-only";

/** TDL's Azure Blob containers, each reached by an address that carries its own signature: a secret. */

const TIMEOUT_MS = 15_000;

/** A container address, only if it is an https Azure Blob address with a signature. */
export function containerUrl(raw: string | undefined): URL | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || !url.hostname.endsWith(".blob.core.windows.net") || !url.searchParams.get("sig")) return null;
    if (url.pathname.split("/").filter(Boolean).length !== 1) return null;
    return url;
  } catch {
    return null;
  }
}

export function blobUrl(container: URL, name: string): string {
  const url = new URL(container);
  url.pathname = `${url.pathname.replace(/\/$/, "")}/${name.split("/").map(encodeURIComponent).join("/")}`;
  return url.toString();
}

export async function azure(url: string, method: "GET" | "DELETE" | "PUT", body?: string): Promise<Response> {
  return fetch(url, {
    method,
    headers: {
      "x-ms-version": "2021-12-02",
      // Never replaces a file already there.
      ...(method === "PUT" ? { "x-ms-blob-type": "BlockBlob", "Content-Type": "text/plain", "If-None-Match": "*" } : {}),
    },
    body,
    cache: "no-store",
    // The address carries the signature: never follow it elsewhere.
    redirect: "error",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}
