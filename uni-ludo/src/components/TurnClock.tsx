import {useEffect, useState} from 'react';
import {toPersianDigits} from '../utils/storage';

export function TurnClock({deadline,label}:{deadline: number; label: string}) {
  const [now,setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()),100);
    return () => window.clearInterval(timer);
  }, [deadline]);
  const seconds = Math.min(10,Math.max(0,Math.ceil((deadline - now) / 1000)));
  return <span className="turn-clock" role="timer" aria-label={label} data-urgent={seconds <= 3}>
    {label} · {toPersianDigits(seconds)} ثانیه
  </span>;
}
