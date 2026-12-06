import { getVercelOidcToken } from '@vercel/oidc';

const site = 'https://ieaum-control-center-test-site.vercel.app';
const api = 'https://ieaum-control-center-test-api.vercel.app';
const routes = {
  account: '/api/erae-session',
  ludo: '/api/uniludo',
  presentation: '/api/erae-tori',
  economics: '/api/presentation',
} as const;

function error(status: number, message: string) {
  return Response.json({ error:message }, {status,headers:{'Cache-Control':'private, no-store'}});
}

export default {
  async fetch(request: Request) {
    if (process.env.VERCEL_ENV !== 'preview') return error(404,'Preview gateway unavailable.');
    if (request.method !== 'GET' && request.method !== 'POST') return error(405,'Unsupported method.');
    if (request.method === 'POST' && request.headers.get('origin') !== site) return error(403,'Invalid origin.');
    const query = new URL(request.url).searchParams;
    const route = query.get('_preview_route') ?? '';
    if (!Object.hasOwn(routes,route)) return error(404,'Unknown route.');
    query.delete('_preview_route');
    const target = new URL(routes[route as keyof typeof routes],api);
    target.search = query.toString();
    try {
      const headers = new Headers({'x-vercel-trusted-oidc-idp-token':await getVercelOidcToken()});
      const contentType = request.headers.get('content-type');
      const origin = request.headers.get('origin');
      const session = request.headers.get('cookie')?.match(/(?:^|;\s*)(__Host-ieaum=[A-Za-z0-9_-]{32})(?:;|$)/)?.[1];
      const gameSession = route === 'ludo' ? request.headers.get('authorization') : null;
      if (origin) headers.set('Origin',origin);
      if (contentType) headers.set('Content-Type',contentType);
      if (session) headers.set('Cookie',session);
      if (gameSession) headers.set('Authorization',gameSession);
      const response = await fetch(target,{
        method:request.method,headers,redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(20000),
        body:request.method === 'POST' ? await request.arrayBuffer() : undefined,
      });
      if (response.status >= 300 && response.status < 400) return error(502,'Preview API authentication is unavailable.');
      const output = new Headers({'Cache-Control':'private, no-store'});
      for (const header of ['content-type','content-disposition','set-cookie','referrer-policy','x-content-type-options']) {
        const value = response.headers.get(header);
        if (value) output.set(header,value);
      }
      return new Response(response.body,{status:response.status,headers:output});
    } catch {
      return error(503,'Preview API is unavailable.');
    }
  },
};
