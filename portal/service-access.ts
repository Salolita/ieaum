import type { ServiceTarget } from './server/service-access-notices';

import { observeServiceTime } from './client/utils/service-time';

export function trackServiceTime(target: ServiceTarget) {
  return observeServiceTime(baseline => sendServiceAccess('service:time', target, baseline));
}

export function reportServiceAccess(target: ServiceTarget) {
  sendServiceAccess('service:opened', target);
}

function sendServiceAccess(action: 'service:opened' | 'service:time', target: ServiceTarget, baseline?: boolean) {
  void fetch('/api/account',{
    method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify({action,target,baseline}),
    cache:'no-store', keepalive:true,
  }).catch(() => {});
}
