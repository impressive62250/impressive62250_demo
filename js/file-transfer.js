/**
 * Pass large uploads to viewer.html without IndexedDB copy (blob URLs + sessionStorage).
 */

const KEY_PREFIX = "lrvdcf-transfer:";

/**
 * @param {string} id
 * @param {{ plyUrl: string, basisUrl?: string, lutUrl?: string, fileName?: string, kind: 'lrvdcf'|'sh3' }} meta
 */
export function stashTransfer(id, meta) {
  sessionStorage.setItem(`${KEY_PREFIX}${id}`, JSON.stringify(meta));
}

/**
 * @param {string} id
 * @returns {{ plyUrl: string, basisUrl?: string, lutUrl?: string, fileName?: string, kind: 'lrvdcf'|'sh3' } | null}
 */
export function takeTransfer(id) {
  const key = `${KEY_PREFIX}${id}`;
  const raw = sessionStorage.getItem(key);
  if (!raw) return null;
  sessionStorage.removeItem(key);
  return JSON.parse(raw);
}

/** @param {{ plyUrl?: string, basisUrl?: string, lutUrl?: string }} meta */
export function revokeTransferUrls(meta) {
  if (meta.plyUrl) URL.revokeObjectURL(meta.plyUrl);
  if (meta.basisUrl) URL.revokeObjectURL(meta.basisUrl);
  if (meta.lutUrl) URL.revokeObjectURL(meta.lutUrl);
}
