import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Circle,
  Mic,
  Plus,
  Search,
} from "lucide-react";
import {
  CaseStage,
  FactFindTemplate,
  Language,
  MortgageCase,
  MortgageTask,
} from "../types";
import { fieldLabel, STAGE_LABELS, STAGE_ORDER, templateName, UI_TEXT } from "../i18n";
import {
  computeLoanMetrics,
  computeMissingReport,
  formatMoney,
  isOverdueDate,
} from "../utils/calculations";

interface DashboardViewProps {
  cases: MortgageCase[];
  templates: FactFindTemplate[];
  tasks: MortgageTask[];
  lang: Language;
  onOpenCase: (caseId: string, initialTab?: "overview" | "factFind" | "transcription" | "letters") => void;
  onNewCase: () => void;
  onToggleTask: (taskId: string) => void;
  onViewAllTasks: () => void;
}

export function DashboardView({
  cases,
  templates,
  tasks,
  lang,
  onOpenCase,
  onNewCase,
  onToggleTask,
  onViewAllTasks,
}: DashboardViewProps) {
  const t = UI_TEXT[lang];
  const [stageFilter, setStageFilter] = useState<CaseStage | "all">("all");
  const [search, setSearch] = useState("");

  const enriched = useMemo(() => {
    return cases.map((c) => {
      const template = templates.find((tpl) => tpl.id === c.templateId);
      const metrics = computeLoanMetrics(c, template);
      const missing = computeMissingReport(c, template);
      return { c, template, metrics, missing };
    });
  }, [cases, templates]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enriched.filter(({ c, template }) => {
      if (stageFilter !== "all" && c.stage !== stageFilter) return false;
      if (!q) return true;
      return (
        c.clientName.toLowerCase().includes(q) ||
        c.caseRef.toLowerCase().includes(q) ||
        (template?.lenderName.toLowerCase().includes(q) ?? false) ||
        (template?.nameAm.toLowerCase().includes(q) ?? false) ||
        (template?.nameEn.toLowerCase().includes(q) ?? false)
      );
    });
  }, [enriched, stageFilter, search]);

  const totalEtbLoan = useMemo(() => {
    return enriched
      .filter((e) => e.metrics.currency === "ETB")
      .reduce((acc, e) => acc + e.metrics.loanAmount, 0);
  }, [enriched]);

  const missingAlerts = useMemo(() => {
    return enriched
      .filter((e) => e.missing.missingRequired.length > 0 && e.c.stage !== "approved")
      .sort((a, b) => b.missing.missingRequired.length - a.missing.missingRequired.length);
  }, [enriched]);

  const pendingTasks = useMemo(() => {
    return tasks
      .filter((task) => !task.completed)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
      .slice(0, 5);
  }, [tasks]);

  const totalPendingTasks = tasks.filter((task) => !task.completed).length;

  return (
    <div className="space-y-8">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-[#0F172A]">
            {t.dashboard.title}
          </h1>
          <p className="mt-1.5 text-[14px] text-[#475569] leading-relaxed">
            {t.dashboard.subtitle}
          </p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap self-start sm:self-auto">
          {cases[0] && (
            <button
              onClick={() => onOpenCase(cases[0].id, "transcription")}
              className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 bg-white border border-[#E2E6ED] hover:bg-slate-50 text-[#0F172A] text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Mic className="w-4 h-4 text-[#0F4C3A]" />
              {lang === "am" ? "የስብሰባ ድምጽ ቀይር" : "Voice Transcribe"}
            </button>
          )}
          <button
            onClick={onNewCase}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#0F4C3A] hover:bg-[#0B3A2C] text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            {t.actions.newCase}
          </button>
        </div>
      </div>

      {/* KPI Strip — Flat single elevation divided with hairlines */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-[#E2E6ED] rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-[#E2E6ED]">
        <div className="p-5">
          <div className="text-[13px] text-[#64748B] font-medium">{t.dashboard.kpiActiveCases}</div>
          <div className="mt-2 font-mono text-[28px] font-semibold tracking-tight text-[#0F172A] tabular-nums">
            {cases.length}
          </div>
          <div className="mt-1 text-xs text-[#64748B]">
            {cases.filter((c) => c.stage === "submitted" || c.stage === "approved").length}{" "}
            {lang === "am" ? "ለባንክ የቀረቡ / የጸደቁ" : "submitted / approved"}
          </div>
        </div>
        <div className="p-5">
          <div className="text-[13px] text-[#64748B] font-medium">{t.dashboard.kpiLoanVolume}</div>
          <div className="mt-2 font-mono text-[24px] sm:text-[26px] font-semibold tracking-tight text-[#0F172A] tabular-nums truncate">
            {formatMoney(totalEtbLoan, "ETB")}
          </div>
          <div className="mt-1 text-xs text-[#64748B]">
            {lang === "am" ? "ETB ፖርትፎሊዮ" : "ETB portfolio total"}
          </div>
        </div>
        <div className="p-5">
          <div className="text-[13px] text-[#64748B] font-medium">{t.dashboard.kpiMissingAlerts}</div>
          <div className="mt-2 font-mono text-[28px] font-semibold tracking-tight text-amber-700 tabular-nums">
            {missingAlerts.length}
          </div>
          <div className="mt-1 text-xs text-[#64748B]">
            {missingAlerts.reduce((s, e) => s + e.missing.missingRequired.length, 0)}{" "}
            {lang === "am" ? "የጎደሉ ወሳኝ ጥያቄዎች" : "missing required fields"}
          </div>
        </div>
        <div className="p-5">
          <div className="text-[13px] text-[#64748B] font-medium">{t.dashboard.kpiPendingTasks}</div>
          <div className="mt-2 font-mono text-[28px] font-semibold tracking-tight text-[#0F172A] tabular-nums">
            {totalPendingTasks}
          </div>
          <div className="mt-1 text-xs text-red-700 font-medium">
            {tasks.filter((tk) => !tk.completed && isOverdueDate(tk.dueDate)).length}{" "}
            {lang === "am" ? "ጊዜያቸው ያለፈ" : "overdue"}
          </div>
        </div>
      </div>

      {/* Cases Table Section */}
      <section className="bg-white border border-[#E2E6ED] rounded-xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-[#E2E6ED] space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <h2 className="text-[16px] font-semibold text-[#0F172A]">
              {t.dashboard.casesHeading}
            </h2>
            <div className="relative w-full md:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t.dashboard.searchPlaceholder}
                className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-[#E2E6ED] rounded-lg focus:bg-white transition-colors"
              />
            </div>
          </div>

          {/* Interactive Stage Filter Tabs */}
          <div className="flex items-center gap-1 overflow-x-auto pb-1">
            <button
              onClick={() => setStageFilter("all")}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                stageFilter === "all"
                  ? "bg-[#0F4C3A] text-white"
                  : "text-[#475569] hover:bg-slate-100"
              }`}
            >
              {t.dashboard.allStages} ({cases.length})
            </button>
            {STAGE_ORDER.map((stage) => {
              const count = cases.filter((c) => c.stage === stage).length;
              return (
                <button
                  key={stage}
                  onClick={() => setStageFilter(stage)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    stageFilter === stage
                      ? "bg-[#0F4C3A] text-white"
                      : "text-[#475569] hover:bg-slate-100"
                  }`}
                >
                  {STAGE_LABELS[stage][lang]} ({count})
                </button>
              );
            })}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E2E6ED] bg-slate-50/70 text-[12px] font-medium text-[#64748B]">
                <th className="py-3 px-4 sm:px-5 whitespace-nowrap">{t.dashboard.colClient}</th>
                <th className="py-3 px-4 whitespace-nowrap">{t.dashboard.colLender}</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">{t.dashboard.colLoan}</th>
                <th className="py-3 px-4 whitespace-nowrap">{t.dashboard.colStage}</th>
                <th className="py-3 px-4 whitespace-nowrap">{t.dashboard.colReadiness}</th>
                <th className="py-3 px-4 sm:px-5 text-right whitespace-nowrap">{t.dashboard.colAction}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E6ED] text-[14px]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 px-6 text-center text-[#64748B]">
                    {t.dashboard.noCases}
                  </td>
                </tr>
              ) : (
                filtered.map(({ c, template, metrics, missing }) => (
                  <tr
                    key={c.id}
                    onClick={() => onOpenCase(c.id, "overview")}
                    className="hover:bg-slate-50/80 transition-colors cursor-pointer group"
                  >
                    <td className="py-3.5 px-4 sm:px-5">
                      <div className="font-semibold text-[#0F172A] group-hover:text-[#0F4C3A] transition-colors">
                        {c.clientName}
                      </div>
                      <div className="text-xs text-[#64748B] font-mono tabular-nums mt-0.5">
                        {c.caseRef} · {c.targetClosingDate}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-[13px] text-[#475569]">
                      <div className="max-w-[220px] truncate">
                        {template ? templateName(template, lang) : "—"}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-[13px] font-medium text-[#0F172A] tabular-nums whitespace-nowrap">
                      {metrics.loanAmount > 0 ? formatMoney(metrics.loanAmount, metrics.currency) : "—"}
                      {metrics.ltvPct !== null && (
                        <div className="text-[11px] text-[#64748B] font-normal">
                          LTV {metrics.ltvPct.toFixed(0)}%
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span className="text-[13px] font-medium text-[#334155]">
                        {STAGE_LABELS[c.stage][lang]}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 min-w-[160px]">
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="font-mono tabular-nums font-medium text-[#0F172A]">
                          {missing.readinessPct}%
                        </span>
                        {missing.missingRequired.length > 0 ? (
                          <span className="text-amber-700 font-medium">
                            {missing.missingRequired.length} {lang === "am" ? "ጎድሏል" : "missing"}
                          </span>
                        ) : (
                          <span className="text-emerald-700 font-medium">
                            {t.dashboard.completeLabel}
                          </span>
                        )}
                      </div>
                      <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full transition-all ${
                            missing.readinessPct === 100
                              ? "bg-emerald-600"
                              : missing.readinessPct >= 60
                                ? "bg-amber-500"
                                : "bg-red-500"
                          }`}
                          style={{ width: `${missing.readinessPct}%` }}
                        />
                      </div>
                    </td>
                    <td className="py-3.5 px-4 sm:px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-3">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenCase(c.id, "transcription");
                          }}
                          className="p-1.5 text-[#64748B] hover:text-[#0F4C3A] hover:bg-[#EBF3F0] rounded-md transition-colors"
                          title={lang === "am" ? "ድምጽ ወደ ጽሑፍ" : "Voice Transcribe"}
                          aria-label={lang === "am" ? "ድምጽ ወደ ጽሑፍ" : "Voice Transcribe"}
                        >
                          <Mic className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenCase(c.id, "overview");
                          }}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#0F4C3A] hover:underline whitespace-nowrap"
                        >
                          {t.actions.openCase}
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Bottom 2-Column Split: Missing Information Alerts + Pending Tasks */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        {/* Missing Information Detection Summary */}
        <section className="bg-white border border-[#E2E6ED] rounded-xl flex flex-col">
          <div className="px-5 py-4 border-b border-[#E2E6ED] flex items-center justify-between">
            <h2 className="text-[15px] font-semibold text-[#0F172A] flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              {t.dashboard.missingPanelHeading}
            </h2>
            <span className="text-xs font-mono tabular-nums text-[#64748B]">
              {missingAlerts.length}
            </span>
          </div>
          <div className="divide-y divide-[#E2E6ED] flex-1">
            {missingAlerts.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#64748B]">
                {t.dashboard.noMissing}
              </div>
            ) : (
              missingAlerts.slice(0, 5).map(({ c, missing }) => (
                <div
                  key={c.id}
                  className="px-5 py-4 flex items-start justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#0F172A] truncate">
                      {c.clientName}
                    </div>
                    <div className="text-xs text-amber-800 mt-1">
                      {missing.missingRequired.length} {t.dashboard.missingCountSuffix}:{" "}
                      {missing.missingRequired
                        .slice(0, 3)
                        .map((f) => fieldLabel(f, lang))
                        .join(", ")}
                      {missing.missingRequired.length > 3 ? "…" : ""}
                    </div>
                  </div>
                  <button
                    onClick={() => onOpenCase(c.id, "factFind")}
                    className="text-xs font-medium text-[#0F4C3A] hover:underline whitespace-nowrap shrink-0 mt-0.5"
                  >
                    {t.caseView.jumpToFactFind}
                  </button>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Pending Tasks Queue */}
        <section className="bg-white border border-[#E2E6ED] rounded-xl flex flex-col">
          <div className="px-5 py-4 border-b border-[#E2E6ED] flex items-center justify-between">
            <h2 className="text-[15px] font-semibold text-[#0F172A]">
              {t.dashboard.tasksPanelHeading}
            </h2>
            <button
              onClick={onViewAllTasks}
              className="text-xs font-medium text-[#0F4C3A] hover:underline whitespace-nowrap"
            >
              {t.dashboard.viewAllTasks}
            </button>
          </div>
          <div className="divide-y divide-[#E2E6ED] flex-1">
            {pendingTasks.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#64748B]">
                {t.dashboard.noTasks}
              </div>
            ) : (
              pendingTasks.map((task) => {
                const linkedCase = cases.find((c) => c.id === task.caseId);
                const overdue = isOverdueDate(task.dueDate);
                return (
                  <div
                    key={task.id}
                    className="px-5 py-3.5 flex items-start gap-3 hover:bg-slate-50/70 transition-colors"
                  >
                    <button
                      onClick={() => onToggleTask(task.id)}
                      className="mt-0.5 text-slate-400 hover:text-[#0F4C3A] shrink-0"
                      aria-label={lang === "am" ? "ተግባሩን አጠናቅቅ" : "Complete task"}
                    >
                      {task.completed ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      ) : (
                        <Circle className="w-4 h-4" />
                      )}
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm text-[#0F172A] font-medium leading-snug">
                        {lang === "am" ? task.titleAm || task.titleEn : task.titleEn || task.titleAm}
                      </div>
                      <div className="mt-1 text-xs text-[#64748B] flex items-center gap-2 flex-wrap">
                        <span>{linkedCase?.clientName ?? "—"}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`font-mono tabular-nums ${
                            overdue ? "text-red-700 font-semibold" : ""
                          }`}
                        >
                          {task.dueDate}
                          {overdue ? ` (${t.tasks.overdue})` : ""}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
