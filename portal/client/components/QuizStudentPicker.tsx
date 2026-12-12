import './quiz-picker.css';
import {useEffect, useId, useState} from 'react';
import {portal} from '../utils/portal';

export interface QuizStudent { username: string; first_name: string; last_name: string; student_number?: string | null }
export const quizInput = 'w-full rounded-lg border border-slate-300 px-3 py-2';
export const quizButton = 'rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sky-950 disabled:opacity-50';
export const studentNames = (value: string) => value.split(/[\s,،]+/).filter(Boolean);

export function QuizStudentPicker({selected, onChange, management, label = 'دانشجویان مجاز', request = portal}: {
  selected: string[]; onChange: (names: string[]) => void; management: boolean; label?: string; request?: typeof portal;
}) {
  const prefix = useId();
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState('');
  const [directory, setDirectory] = useState<QuizStudent[]>();
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function load(offset: number, term: string) {
    setBusy(true); setError('');
    try {
      const data = await request<{ students: QuizStudent[]; more: boolean }>({action:'quiz:students', management, search:term, offset});
      setDirectory(previous => offset ? [...(previous ?? []), ...data.students] : data.students);
      setMore(data.more); setApplied(term);
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }
  useEffect(() => { void load(0, ''); }, []);
  const showStudentNumber = directory?.some(person => person.student_number != null);
  return <fieldset className="quiz-picker rounded-lg border border-slate-200 p-3">
    <legend>{label} ({selected.length.toLocaleString('fa-IR')})</legend>
    <div className="quiz-picker-search">
      <label className="quiz-field">جست‌وجوی نام، نام کاربری یا شمارهٔ دانشجویی<input className={quizInput} value={search} onChange={event => setSearch(event.target.value)}
        onKeyDown={event => {if (event.key === 'Enter') {event.preventDefault(); if (!busy) void load(0, search);}}}/></label>
      <button type="button" className={quizButton} disabled={busy} onClick={() => void load(0, search)}>جست‌وجو</button>
    </div>
    {selected.length > 0 && <>
      <div className="flex flex-wrap gap-2">{selected.map(name => <button type="button" key={name} className={quizButton}
        aria-label={'حذف ' + name} onClick={() => onChange(selected.filter(item => item !== name))}><bdi>{name}</bdi> ×</button>)}</div>
      <button type="button" className={quizButton} onClick={() => onChange([])}>پاک کردن انتخاب همهٔ دانشجویان</button>
    </>}
    {error && <p role="alert" className="text-rose-700">{error}</p>}
    {directory && (directory.length ? <div className="quiz-student-list" role="region" aria-label="فهرست دانشجویان" tabIndex={0}>
      <table className="quiz-student-table"><thead><tr>
        <th scope="col">انتخاب</th><th scope="col">نام و نام خانوادگی</th><th scope="col">نام کاربری</th>
        {showStudentNumber && <th scope="col">شمارهٔ دانشجویی</th>}
      </tr></thead><tbody>{directory.map(person => {
        const checked = selected.includes(person.username);
        const id = prefix + '-' + person.username;
        return <tr key={person.username}>
          <td><input id={id} type="checkbox" className="quiz-checkbox" checked={checked} disabled={selected.length >= 100 && !checked}
            onChange={event => onChange(event.target.checked ? [...selected,person.username] : selected.filter(name => name !== person.username))}/></td>
          <th scope="row"><label htmlFor={id} dir="auto">{person.first_name} {person.last_name}</label></th>
          <td><bdi>{person.username}</bdi></td>
          {showStudentNumber && <td><bdi>{person.student_number ?? '—'}</bdi></td>}
        </tr>;
      })}</tbody></table>
    </div> : <p>دانشجوی فعالی پیدا نشد.</p>)}
    {more && <button type="button" className={quizButton} disabled={busy} onClick={() => void load(directory!.length, applied)}>نمایش موارد بیشتر</button>}
  </fieldset>;
}
