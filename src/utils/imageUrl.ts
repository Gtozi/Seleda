/**
 * Normalize user-pasted image URLs so they render in <img> tags.
 * Cloud "share page" links (Google Drive, Dropbox) return HTML, not image
 * bytes — rewrite them to direct-display endpoints. Other URLs pass through.
 */
export function normalizePublicImageUrl(raw: string | null | undefined): string {
  const url = String(raw ?? '').trim();
  if (!url || url.startsWith('data:')) return url;

  // Google Drive: /file/d/{id}/..., /open?id={id}, /uc?id={id}
  // lh3.googleusercontent.com serves the raw image bytes directly — the
  // drive.google.com/thumbnail endpoint 302s and fails inside <img> tags.
  const gd = url.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?id=)([a-zA-Z0-9_-]{10,})/);
  if (gd) {
    return `https://lh3.googleusercontent.com/d/${gd[1]}=w1600`;
  }

  // Dropbox share links: force raw file download (dl=1 serves bytes inline)
  if (/dropbox\.com/i.test(url)) {
    if (/[?&]dl=0/.test(url)) return url.replace(/([?&])dl=0/, '$1dl=1');
    if (!/[?&]dl=/.test(url)) return `${url}${url.includes('?') ? '&' : '?'}dl=1`;
  }

  return url;
}
