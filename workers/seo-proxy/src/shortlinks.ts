// Short, printable paths for offline material (business cards, the book's back matter).
// A fixed map, no KV, no logging beyond the UTM tags the destination page's analytics read.
//   /qr    -> the Strain Finder, tagged as a card scan
//   /book  -> the book on Amazon, tagged as a card referral
// Add a path here when it goes on something printed; never remove one that was printed.
const SHORT: Record<string, string> = {
  '/qr':   'https://420blazin.com/strain-finder?utm_source=card&utm_medium=print&utm_campaign=bizcard',
  '/book': 'https://www.amazon.com/dp/B0GPG71T22?utm_source=420blazin&utm_medium=print&utm_campaign=bizcard',
  '/card': 'https://420blazin.com/?utm_source=card&utm_medium=print&utm_campaign=bizcard',
};

export function shortLinkTarget(pathname: string): string | null {
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return SHORT[p] ?? null;
}

export function shortLinkResponse(pathname: string): Response | null {
  const target = shortLinkTarget(pathname);
  if (!target) return null;
  return new Response(null, {
    status: 302,
    headers: { Location: target, 'Cache-Control': 'public, max-age=300', 'X-Robots-Tag': 'noindex' },
  });
}
