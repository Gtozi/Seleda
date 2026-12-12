import { describe, it, expect } from 'vitest';
import { isCustomDomainHost, isValidCustomDomain, normalizeCustomDomain, parseSubdomainFromHost } from './subdomainParser';

const BASE = 'seledabet.com';

describe('custom domain helpers', () => {
  it('normalizes user input', () => {
    expect(normalizeCustomDomain(' https://WWW.Hotel-ABC.com/booking?x=1 ')).toBe('www.hotel-abc.com');
    expect(normalizeCustomDomain('hotel.com:443')).toBe('hotel.com');
    expect(normalizeCustomDomain('')).toBeNull();
    expect(normalizeCustomDomain(null)).toBeNull();
  });

  it('validates domains outside the platform domain', () => {
    expect(isValidCustomDomain('www.hotel-abc.com', BASE)).toBe(true);
    expect(isValidCustomDomain('booking.hotel.co.uk', BASE)).toBe(true);
    expect(isValidCustomDomain('abc.seledabet.com', BASE)).toBe(false);
    expect(isValidCustomDomain('seledabet.com', BASE)).toBe(false);
    expect(isValidCustomDomain('localhost', BASE)).toBe(false);
    expect(isValidCustomDomain('bad_domain.com', BASE)).toBe(false);
  });

  it('detects custom domain hosts', () => {
    expect(isCustomDomainHost('www.hotel-abc.com', BASE)).toBe(true);
    expect(isCustomDomainHost('WWW.HOTEL-ABC.COM:443', BASE)).toBe(true);
    expect(isCustomDomainHost('abc.seledabet.com', BASE)).toBe(false);
    expect(isCustomDomainHost('seledabet.com', BASE)).toBe(false);
    expect(isCustomDomainHost('localhost:3000', BASE)).toBe(false);
    expect(isCustomDomainHost('abc.localhost:3000', BASE)).toBe(false);
    expect(isCustomDomainHost('10.0.1.5:3000', BASE)).toBe(false);
    expect(isCustomDomainHost('seleda-app', BASE)).toBe(false);
    // evil-seledabet.com is not a platform subdomain
    expect(isCustomDomainHost('evil-seledabet.com', BASE)).toBe(true);
    expect(parseSubdomainFromHost('evil-seledabet.com', BASE)).toBeNull();
  });
});
