const rewrittenCodespacesOrigin = 'http://localhost:3000';
const fetchSites = new Set(['same-origin', 'same-site', 'cross-site', 'none']);

function parsedOrigin(value: string | null) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.username || url.password) return 'invalid';
    return url.origin;
  } catch {
    return 'invalid';
  }
}

function parsedHost(value: string | null) {
  if (!value || value.includes(',')) return value ? 'invalid' : null;
  try {
    const url = new URL(`https://${value}`);
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) return 'invalid';
    return url.host;
  } catch {
    return 'invalid';
  }
}

export function isTrustedMutationOrigin(headers: Headers, expectedOrigin: string, codespacesCompatibilityEnabled: boolean) {
  const origin = headers.get('origin');
  if (origin === expectedOrigin) return true;
  if (!codespacesCompatibilityEnabled || origin !== rewrittenCodespacesOrigin) return false;

  let expectedHost: string;
  try {
    const expected = new URL(expectedOrigin);
    if (expected.protocol !== 'https:' || expected.origin !== expectedOrigin) return false;
    expectedHost = expected.host;
  } catch {
    return false;
  }

  const host = parsedHost(headers.get('host'));
  const forwardedHost = headers.get('x-forwarded-host');
  const forwardedHostMatches = forwardedHost !== null && parsedHost(forwardedHost) === expectedHost;
  const hostMatches = host === expectedHost || (host === 'localhost:3000' && forwardedHostMatches);
  const forwardedHostIsConsistent = forwardedHost === null || forwardedHostMatches;
  const publicHostMatches = hostMatches && forwardedHostIsConsistent;
  const refererMatches = parsedOrigin(headers.get('referer')) === expectedOrigin;
  return publicHostMatches && headers.get('x-forwarded-proto') === 'https' &&
    refererMatches && headers.get('sec-fetch-site') === 'same-origin' &&
    headers.get('x-opsflow-request') === '1';
}

export function sanitizedCsrfDiagnostics(headers: Headers, expectedOrigin: string, accepted: boolean) {
  const forwardedProto = headers.get('x-forwarded-proto');
  const fetchSite = headers.get('sec-fetch-site');
  return {
    origin: parsedOrigin(headers.get('origin')),
    host: parsedHost(headers.get('host')),
    forwardedHost: parsedHost(headers.get('x-forwarded-host')),
    forwardedProto: forwardedProto === 'http' || forwardedProto === 'https' ? forwardedProto : forwardedProto ? 'invalid' : null,
    secFetchSite: fetchSite && fetchSites.has(fetchSite) ? fetchSite : fetchSite ? 'other' : null,
    refererOrigin: parsedOrigin(headers.get('referer')),
    configuredOrigin: parsedOrigin(expectedOrigin),
    requestMarkerPresent: headers.get('x-opsflow-request') === '1',
    accepted
  };
}
