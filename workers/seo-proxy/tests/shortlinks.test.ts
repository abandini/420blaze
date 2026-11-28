import { describe, it, expect } from 'vitest';
import { shortLinkTarget, shortLinkResponse } from '../src/shortlinks.js';

describe('short links', () => {
  it('maps the printed paths to tagged destinations', () => {
    expect(shortLinkTarget('/qr')).toContain('/strain-finder?utm_source=card');
    expect(shortLinkTarget('/book')).toContain('amazon.com/dp/B0GPG71T22');
    expect(shortLinkTarget('/card')).toContain('utm_campaign=bizcard');
  });
  it('tolerates a trailing slash and nothing else', () => {
    expect(shortLinkTarget('/qr/')).toBe(shortLinkTarget('/qr'));
    for (const p of ['/', '/qr2', '/books', '/strain-finder', '/go/qr', '/QR']) expect(shortLinkTarget(p)).toBeNull();
  });
  it('answers with a 302, noindex, short cache', () => {
    const r = shortLinkResponse('/book')!;
    expect(r.status).toBe(302);
    expect(r.headers.get('Location')).toContain('B0GPG71T22');
    expect(r.headers.get('X-Robots-Tag')).toBe('noindex');
    expect(shortLinkResponse('/nope')).toBeNull();
  });
});
