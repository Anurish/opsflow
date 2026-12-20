import { isTrustedMutationOrigin, sanitizedCsrfDiagnostics } from '../../apps/web/app/proxy/csrf-origin';

const publicOrigin = 'https://opsflow-test-3000.app.github.dev';
const browserHeaders = () => new Headers({
  origin: 'http://localhost:3000',
  host: 'opsflow-test-3000.app.github.dev',
  'x-forwarded-host': 'opsflow-test-3000.app.github.dev',
  'x-forwarded-proto': 'https',
  referer: `${publicOrigin}/login?returnTo=%2Fdashboard`,
  'sec-fetch-site': 'same-origin',
  'x-opsflow-request': '1'
});

describe('Codespaces rewritten-Origin CSRF compatibility', () => {
  test('accepts the observed localhost:3000 Origin and Host rewrite with the exact public forwarded host', () => {
    const headers = browserHeaders();
    headers.set('host', 'localhost:3000');
    expect(isTrustedMutationOrigin(headers, publicOrigin, true)).toBe(true);
  });

  test('keeps the ordinary exact configured Origin path working when compatibility is disabled', () => {
    const headers = browserHeaders();
    headers.set('origin', publicOrigin);
    expect(isTrustedMutationOrigin(headers, publicOrigin, false)).toBe(true);
  });

  const rejectedCases: Array<[string, (headers: Headers) => void, boolean]> = [
    ['compatibility disabled', () => {}, false],
    ['different localhost origin', headers => headers.set('origin', 'http://localhost:4000'), true],
    ['wrong public Host', headers => headers.set('host', 'attacker.example'), true],
    ['localhost Host without a public forwarded host', headers => {
      headers.set('host', 'localhost:3000');
      headers.delete('x-forwarded-host');
    }, true],
    ['localhost Host with a mismatched public forwarded host', headers => {
      headers.set('host', 'localhost:3000');
      headers.set('x-forwarded-host', 'attacker.example');
    }, true],
    ['localhost Host on another port', headers => headers.set('host', 'localhost:3001'), true],
    ['wrong forwarded host', headers => headers.set('x-forwarded-host', 'attacker.example'), true],
    ['ambiguous forwarded host', headers => headers.set('x-forwarded-host', `${new URL(publicOrigin).host},attacker.example`), true],
    ['non-HTTPS forwarded protocol', headers => headers.set('x-forwarded-proto', 'http'), true],
    ['missing or cross-origin browser metadata', headers => headers.set('sec-fetch-site', 'cross-site'), true],
    ['referer from another origin', headers => headers.set('referer', 'https://attacker.example/login'), true],
    ['missing request marker', headers => headers.delete('x-opsflow-request'), true]
  ];
  test.each(rejectedCases)('rejects %s', (_name, mutate, enabled) => {
    const headers = browserHeaders();
    mutate(headers);
    expect(isTrustedMutationOrigin(headers, publicOrigin, enabled)).toBe(false);
  });

  test('diagnostics retain safe origins and omit Referer path, query, and credentials', () => {
    const headers = browserHeaders();
    headers.set('referer', `${publicOrigin}/login?access_token=not-for-logs`);
    const diagnostics = sanitizedCsrfDiagnostics(headers, publicOrigin, true);
    const serialized = JSON.stringify(diagnostics);
    expect(diagnostics.origin).toBe('http://localhost:3000');
    expect(diagnostics.refererOrigin).toBe(publicOrigin);
    expect(serialized).not.toContain('access_token');
    expect(serialized).not.toContain('/login');
    expect(serialized).not.toContain('not-for-logs');
  });
});
