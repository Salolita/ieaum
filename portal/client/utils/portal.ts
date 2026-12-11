import { quizBodyQuery, quizGenerationTransportMessage } from '../../quiz-questions';
export class PortalRequestError extends Error {
  constructor(message: string, public readonly field?: string, public readonly code?: string) { super(message); }
}

export async function portal<T>(body?: Record<string, unknown>): Promise<T> {
  const endpoint = /^\/(account|panel|management)\//.test(location.pathname) ? '/api/account' : '/api/portal';
  const query = quizBodyQuery(body?.action);
  const response = await fetch(endpoint + (query ? '?' + query : ''), body ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  } : undefined).catch(() => { throw new PortalRequestError('ارتباط با سامانهٔ حساب‌ها قطع شد. اتصال اینترنت را بررسی و دوباره تلاش کنید.'); });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new PortalRequestError(data?.error ?? quizGenerationTransportMessage(body?.action, response.status)
    ?? 'اتصال به سامانهٔ حساب‌ها برقرار نشد.', data?.field, data?.code);
  return data as T;
}
