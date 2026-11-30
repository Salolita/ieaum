import type { ServiceTarget } from './server/service-access-notices';

export function reportServiceAccess(target: ServiceTarget) {
  void fetch('/api/account',{
    method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify({action:'service:opened',target}),
    cache:'no-store', keepalive:true,
  }).catch(() => {});
}
