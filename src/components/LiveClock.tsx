import React, { useEffect, useState } from 'react';
import { Calendar, Clock } from 'lucide-react';
import { formatIndonesianFullDate, formatTimeHMS } from '../utils/attendanceLogic';

interface LiveClockProps {
  variant?: 'hero' | 'compact' | 'nav';
}

export function LiveClock({ variant = 'hero' }: LiveClockProps) {
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const update = () => setNow(new Date());
    update();
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, []);

  const timeText = formatTimeHMS(now);
  const dateText = formatIndonesianFullDate(now);

  if (variant === 'nav') {
    return (
      <div
        aria-label="Jam dan tanggal saat ini"
        className="hidden xl:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-100 border border-slate-200 text-slate-700 whitespace-nowrap shrink-0"
      >
        <Clock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
        <span className="text-xs font-medium text-slate-600">{dateText}</span>
        <span className="text-slate-300">|</span>
        <span className="text-xs font-extrabold font-mono-num text-slate-900 tracking-wide">
          {timeText} WIB
        </span>
      </div>
    );
  }

  if (variant === 'compact') {
    return (
      <div className="inline-flex items-center gap-2.5 bg-slate-950/25 border border-white/25 rounded-xl px-3.5 py-2 text-white">
        <Clock className="w-4 h-4 text-emerald-200 shrink-0" />
        <div className="leading-tight">
          <div className="text-sm sm:text-base font-extrabold font-mono-num tracking-wider text-white">
            {timeText} <span className="text-[11px] font-semibold text-emerald-100">WIB</span>
          </div>
          <div className="text-[11px] font-medium text-emerald-100 flex items-center gap-1">
            <Calendar className="w-3 h-3 shrink-0" />
            <span>{dateText}</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-slate-950/30 border border-white/25 rounded-xl px-4 py-2 text-white min-w-[205px]">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-100">
        <Calendar className="w-3.5 h-3.5 shrink-0" />
        <span>{dateText}</span>
      </div>
      <div className="flex items-baseline gap-1.5 mt-0.5">
        <Clock className="w-4 h-4 text-emerald-200 self-center shrink-0" />
        <span className="text-xl sm:text-2xl font-extrabold font-mono-num tracking-wider text-white">
          {timeText}
        </span>
        <span className="text-xs font-bold text-emerald-100">WIB</span>
      </div>
    </div>
  );
}
