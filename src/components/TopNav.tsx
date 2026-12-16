import React from 'react';
import {
  CalendarClock,
  FileSpreadsheet,
  LayoutDashboard,
  Lock,
  LogOut,
  ScanFace,
  ShieldCheck,
} from 'lucide-react';
import { AuthUser, NavTab } from '../types';
import { LiveClock } from './LiveClock';

interface TopNavProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  isAdmin: boolean;
  currentUser?: AuthUser | null;
  onOpenAdminLogin: () => void;
  onLogoutAdmin: () => void;
  schoolName: string;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'scanner', label: 'Scan Wajah', icon: ScanFace },
  { id: 'dashboard', label: 'Dasbor Rekap', icon: LayoutDashboard },
  { id: 'schedule', label: 'Jadwal KBM', icon: CalendarClock },
  { id: 'master', label: 'Data & Excel', icon: FileSpreadsheet },
  { id: 'admin', label: 'Panel Admin', icon: ShieldCheck },
];

export function TopNav({
  activeTab,
  onSelectTab,
  isAdmin,
  currentUser,
  onOpenAdminLogin,
  onLogoutAdmin,
  schoolName,
}: TopNavProps) {
  const loggedIn = Boolean(currentUser || isAdmin);
  return (
    <>
      {/* Desktop & Tablet Top Bar (Strict 3-Zone Contract) */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200 shadow-sm">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line brand wordmark */}
          <button
            type="button"
            onClick={() => onSelectTab('scanner')}
            className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-600 rounded-lg"
          >
            <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-500 to-sky-600 text-white flex items-center justify-center shadow-[0_3px_0_0_#047857] shrink-0">
              <ScanFace className="w-5 h-5" />
            </span>
            <span className="font-display font-bold text-base sm:text-lg tracking-tight text-slate-900 whitespace-nowrap shrink-0">
              {schoolName}
            </span>
          </button>

          {/* Zone 2: Clean single-line navigation links */}
          <nav
            aria-label="Navigasi Utama"
            className="hidden lg:flex items-center gap-6 text-sm font-semibold"
          >
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  className={`relative py-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-emerald-600 rounded ${
                    active
                      ? 'text-emerald-700'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span className="absolute left-0 right-0 -bottom-[1px] h-[3px] rounded-t-full bg-gradient-to-r from-emerald-500 to-sky-500" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Live Clock + Primary Action */}
          <div className="flex items-center gap-3 shrink-0">
            <LiveClock variant="nav" />
            {loggedIn ? (
              <button
                type="button"
                onClick={onLogoutAdmin}
                className="btn-3d-amber px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>
                  {currentUser
                    ? `Keluar (${currentUser.role === 'ADMIN' ? 'Admin' : 'Guru'})`
                    : 'Keluar Admin'}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenAdminLogin}
                className="btn-3d-emerald px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Login Sistem</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile / Tablet Bottom Ergonomic Navigation Bar (<= 15% viewport height) */}
      <nav
        aria-label="Navigasi Bawah"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 px-2 py-1.5 shadow-[0_-4px_16px_rgba(15,23,42,0.08)]"
      >
        <div className="grid grid-cols-5 gap-1 max-w-xl mx-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`flex flex-col items-center justify-center py-1.5 px-1 rounded-xl text-[11px] font-semibold transition-colors min-h-[44px] cursor-pointer ${
                  active
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Icon className="w-4 h-4 mb-0.5 shrink-0" />
                <span className="truncate max-w-full">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
