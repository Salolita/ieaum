import { quizBodyQuery, quizGenerationTransportMessage } from '../../portal/quiz-questions';
import type { AdminAccess } from '../../portal/admin-permissions';
import { controlCenterEndpoint } from '../../portal/control-center';

let session: AbortController | undefined;

export function clearSession() {
  session?.abort();
  session = undefined;
}

export function openSession() {
  clearSession();
  session = new AbortController();
}

export class ControlCenterError extends Error {
  constructor(message: string, public readonly status: number, public readonly field?: string, public readonly code?: string) {
    super(message);
  }
}

export async function checkAccess(signal: AbortSignal) {
  const response = await fetch(controlCenterEndpoint,{signal,credentials:'same-origin',cache:'no-store'});
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.authorized !== true) throw new ControlCenterError(result?.error ?? 'بررسی دسترسی انجام نشد.',response.status);
  return result as AdminAccess;
}

async function request(data: Record<string, unknown>, signal?: AbortSignal) {
  if (!session) throw new ControlCenterError('نشست مدیریت در دسترس نیست.',401);
  const root = session.signal;
  const query = quizBodyQuery(data.action);
  const response = await fetch(controlCenterEndpoint + (query ? '&' + query : ''),{
    method:'POST', credentials:'same-origin', cache:'no-store',
    headers:{'Content-Type':'application/json'}, body:JSON.stringify(data),
    signal:signal ? AbortSignal.any([signal,root]) : root,
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    if (!root.aborted && (response.status === 401 || error?.code === 'control-center-access')) {
      window.dispatchEvent(new Event('control-center:check'));
    }
    throw new ControlCenterError(error?.error ?? quizGenerationTransportMessage(data.action, response.status)
      ?? 'دریافت اطلاعات انجام نشد.',response.status,error?.field,error?.code);
  }
  return response;
}

export async function api<T>(data?: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  return (await request(data ?? {},signal)).json() as Promise<T>;
}

export async function downloadCsv(data: Record<string, unknown>, filename: string) {
  const activeSession = session;
  const response = await request(data);
  if (!response.headers.get('Content-Type')?.startsWith('text/csv')) throw new Error('فایل CSV دریافت نشد.');
  const blob = await response.blob();
  if (!activeSession || activeSession !== session || activeSession.signal.aborted) return;
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),1000);
  window.dispatchEvent(new CustomEvent('control-center:export',{detail:{filename,createdAt:new Date().toISOString()}}));
}

export function errorMessage(failure: unknown) {
  return failure instanceof TypeError ? 'ارتباط با سامانه برقرار نشد.'
    : failure instanceof Error ? failure.message : 'عملیات انجام نشد.';
}
