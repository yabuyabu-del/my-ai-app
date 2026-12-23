import { useState } from "react";
import {
  CheckSquare,
  Download,
  FileSpreadsheet,
  FolderKanban,
  LayoutDashboard,
  X,
} from "lucide-react";
import { Language, NavView } from "../types";
import { ADVISER_PROFILE, UI_TEXT } from "../i18n";

interface SidebarProps {
  activeView: NavView;
  onSelectView: (view: NavView) => void;
  lang: Language;
  onChangeLang: (lang: Language) => void;
  missingCaseCount: number;
  pendingTaskCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({
  activeView,
  onSelectView,
  lang,
  onChangeLang,
  missingCaseCount,
  pendingTaskCount,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const [imgError, setImgError] = useState(false);
  const t = UI_TEXT[lang];

  const items: { id: NavView; label: string; icon: typeof LayoutDashboard; count?: number }[] = [
    { id: "dashboard", label: t.nav.dashboard, icon: LayoutDashboard },
    { id: "cases", label: t.nav.cases, icon: FolderKanban, count: missingCaseCount || undefined },
    { id: "templates", label: t.nav.templates, icon: FileSpreadsheet },
    { id: "tasks", label: t.nav.tasks, icon: CheckSquare, count: pendingTaskCount || undefined },
    { id: "exports", label: t.nav.exports, icon: Download },
  ];

  const content = (
    <div className="flex h-full flex-col justify-between bg-white border-r border-[#E2E6ED]">
      <div>
        {/* Brand Header */}
        <div className="flex items-center justify-between px-5 h-16 border-b border-[#E2E6ED]">
          <button
            onClick={() => {
              onSelectView("dashboard");
              onCloseMobile();
            }}
            className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0"
          >
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#0F4C3A] text-white shrink-0">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M3 10.5L12 3.5L21 10.5V20C21 20.5523 20.5523 21 20 21H4C3.44772 21 3 20.5523 3 20V10.5Z"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinejoin="round"
                />
                <path d="M9 21V13H15V21" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
              </svg>
            </span>
            <span className="text-[17px] font-bold tracking-tight text-[#0F172A]">
              {t.brand}
            </span>
          </button>
          <button
            onClick={onCloseMobile}
            className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900 rounded-md"
            aria-label={t.actions.close}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="px-3 py-4 space-y-1" aria-label="Main navigation">
          {items.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  onSelectView(item.id);
                  onCloseMobile();
                }}
                className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-[14px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? "bg-[#EBF3F0] text-[#0F4C3A]"
                    : "text-[#475569] hover:bg-slate-50 hover:text-[#0F172A]"
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0 truncate">
                  <Icon className={`w-[18px] h-[18px] shrink-0 ${active ? "text-[#0F4C3A]" : "text-slate-400"}`} />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.count !== undefined && (
                  <span
                    className={`font-mono text-[12px] tabular-nums shrink-0 ${
                      item.id === "cases"
                        ? "text-amber-700 font-semibold"
                        : "text-slate-500"
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Footer: Language Switcher & Adviser Profile */}
      <div className="p-4 border-t border-[#E2E6ED] space-y-4">
        {/* Interactive Language Toggle */}
        <div
          className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg"
          role="group"
          aria-label="Language"
        >
          <button
            onClick={() => onChangeLang("am")}
            className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              lang === "am"
                ? "bg-white text-[#0F172A] shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            አማርኛ
          </button>
          <button
            onClick={() => onChangeLang("en")}
            className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              lang === "en"
                ? "bg-white text-[#0F172A] shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            English
          </button>
        </div>

        {/* Adviser Profile */}
        <div className="flex items-center gap-3">
          {!imgError ? (
            <img
              src={ADVISER_PROFILE.avatarPath}
              alt={lang === "am" ? ADVISER_PROFILE.nameAm : ADVISER_PROFILE.nameEn}
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="h-9 w-9 rounded-full object-cover object-top border border-[#E2E6ED] shrink-0"
            />
          ) : (
            <div className="h-9 w-9 rounded-full bg-[#EBF3F0] text-[#0F4C3A] flex items-center justify-center text-xs font-semibold shrink-0">
              DT
            </div>
          )}
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-[#0F172A] truncate">
              {lang === "am" ? ADVISER_PROFILE.nameAm : ADVISER_PROFILE.nameEn}
            </div>
            <div className="text-[12px] text-[#64748B] truncate">
              {lang === "am" ? ADVISER_PROFILE.roleAm : ADVISER_PROFILE.roleEn}
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop fixed rail */}
      <aside className="hidden lg:block w-[252px] shrink-0 h-screen sticky top-0">
        {content}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[264px] max-w-[82vw] h-full shadow-xl">
            {content}
          </aside>
        </div>
      )}
    </>
  );
}
