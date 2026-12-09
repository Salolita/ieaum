import { useState } from 'react';
import { QuizPanel } from './QuizPanel';
import { portal } from '../utils/portal';
import { botLogin } from '../utils/entry';

export interface Account {
  username: string;
  first_name: string;
  last_name: string;
  role: 'student' | 'teacher';
  telegramConnected: boolean;
}

export function AccountPanel({ account, onLogout, managingQuizzes = false, showQuizSamples = false }: { account: Account; onLogout: () => void; managingQuizzes?: boolean; showQuizSamples?: boolean }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const isStudent = account.role === 'student' && !managingQuizzes;

  async function logout() {
    setBusy(true);
    try {
      await portal({ action: 'logout' });
      onLogout();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return <section className={`solver-panel mx-auto max-w-3xl p-5 sm:p-8 account-panel${managingQuizzes ? ' quiz-management' : ''}`}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="service-page-title">{managingQuizzes ? 'مدیریت آزمون‌ها' : isStudent ? 'پنل دانشجو' : 'پنل مدیریت آزمون استاد'}</h1>
      <button type="button" disabled={busy} className="rounded-lg border border-slate-300 px-3 py-1" onClick={logout}>خروج</button>
    </div>
    {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-rose-700">{error}</p>}
    <div className="account-profile-details">
      <p>{account.first_name} {account.last_name} · <bdi>{account.username}</bdi></p>
      <p className="account-telegram">
        <span>وضعیت اتصال به ربات تلگرام</span>
        <strong className="account-telegram-status" data-connected={account.telegramConnected}>{account.telegramConnected ? 'متصل' : 'متصل نیست'}</strong>
        {!account.telegramConnected && <a className="underline" href={botLogin}>اتصال حساب</a>}
      </p>
      {managingQuizzes && <a className="underline" href="/panel/">بازگشت به نمایهٔ من</a>}
    </div>
    <QuizPanel role={managingQuizzes ? 'teacher' : account.role} management={managingQuizzes} showSamples={showQuizSamples} />
  </section>;
}
