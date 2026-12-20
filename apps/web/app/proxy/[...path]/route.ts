import { NextRequest } from 'next/server';

type Context = { params: Promise<{ path: string[] }> };
const mutationMethods = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

function isTrustedMutationOrigin(request: NextRequest, expectedOrigin: string) {
  const origin = request.headers.get('origin');
  if (origin) return origin === expectedOrigin;

  // Codespaces can remove Origin at its HTTPS edge. Accept that case only when
  // its forwarded public origin is exact and the browser reports same-origin.
  if (request.headers.get('sec-fetch-site') !== 'same-origin') return false;
  const forwardedHost = request.headers.get('x-forwarded-host');
  const forwardedProto = request.headers.get('x-forwarded-proto');
  if (!forwardedHost || !/^[A-Za-z0-9.-]+(?::\d{1,5})?$/.test(forwardedHost) || forwardedProto !== 'https') return false;

  try {
    return new URL(`${forwardedProto}://${forwardedHost}`).origin === expectedOrigin;
  } catch {
    return false;
  }
}

async function forward(request: NextRequest, context: Context) {
  const apiOrigin = process.env.APP_ORIGIN;
  if (!apiOrigin) return Response.json({ message: 'The application is not configured.' }, { status: 503 });
  if (mutationMethods.has(request.method) && !isTrustedMutationOrigin(request, apiOrigin)) {
    return Response.json({ message: 'This request did not originate from OpsFlow.' }, { status: 403 });
  }

  const { path } = await context.params;
  const base = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';
  const target = new URL('/api/' + path.map(encodeURIComponent).join('/') + request.nextUrl.search, base);
  const headers = new Headers(request.headers);
  if (mutationMethods.has(request.method)) {
    headers.set('origin', apiOrigin);
    headers.set('x-opsflow-request', '1');
  }
  headers.delete('host');
  headers.delete('content-length');
  headers.delete('connection');
  const body = mutationMethods.has(request.method) ? await request.arrayBuffer() : undefined;
  const upstream = await fetch(target, { method: request.method, headers, body, redirect: 'manual', cache: 'no-store' });
  const responseHeaders = new Headers(upstream.headers);
  responseHeaders.delete('connection');
  responseHeaders.delete('transfer-encoding');
  return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
}

export const GET = forward;
export const POST = forward;
export const PATCH = forward;
export const DELETE = forward;
