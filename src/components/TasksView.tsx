import React, { useMemo, useState } from "react";
import { CheckCircle2, Circle, Plus, Trash2 } from "lucide-react";
import { Language, MortgageCase, MortgageTask } from "../types";
import { UI_TEXT } from "../i18n";
import { isOverdueDate } from "../utils/calculations";

interface TasksViewProps {
  tasks: MortgageTask[];
  cases: MortgageCase[];
  lang: Language;
  onToggleTask: (taskId: string) => void;
  onDeleteTask: (taskId: string) => void;
  onAddTask: (caseId: string, title: string, dueDate: string, priority: "high" | "medium" | "low") => void;
  onOpenCase: (caseId: string) => void;
}

export function TasksView({
  tasks,
  cases,
  lang,
  onToggleTask,
  onDeleteTask,
  onAddTask,
  onOpenCase,
}: TasksViewProps) {
  const t = UI_TEXT[lang];
  const [filter, setFilter] = useState<"all" | "pending" | "overdue" | "completed">("pending");
  const [title, setTitle] = useState("");
  const [caseId, setCaseId] = useState(cases[0]?.id ?? "");
  const [dueDate, setDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 2);
    return d.toISOString().slice(0, 10);
  });
  const [priority, setPriority] = useState<"high" | "medium" | "low">("medium");

  const filtered = useMemo(() => {
    return [...tasks]
      .filter((tk) => {
        if (filter === "pending") return !tk.completed;
        if (filter === "completed") return tk.completed;
        if (filter === "overdue") return !tk.completed && isOverdueDate(tk.dueDate);
        return true;
      })
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }, [tasks, filter]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onAddTask(caseId || cases[0]?.id || "", title.trim(), dueDate, priority);
    setTitle("");
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">{t.tasks.title}</h1>
        <p className="mt-1 text-sm text-[#475569]">{t.tasks.subtitle}</p>
      </div>

      {/* Add Task Form */}
      <form
        onSubmit={handleSubmit}
        className="bg-white border border-[#E2E6ED] rounded-xl p-4 grid grid-cols-1 md:grid-cols-12 gap-3"
      >
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={t.tasks.newTaskPlaceholder}
          className="md:col-span-5 px-3 py-2 text-sm border border-[#E2E6ED] rounded-lg"
        />
        <select
          value={caseId}
          onChange={(e) => setCaseId(e.target.value)}
          className="md:col-span-3 px-3 py-2 text-sm border border-[#E2E6ED] rounded-lg bg-white"
        >
          {cases.map((c) => (
            <option key={c.id} value={c.id}>
              {c.clientName}
            </option>
          ))}
        </select>
        <input
          type="date"
          value={dueDate}
          onChange={(e) => setDueDate(e.target.value)}
          className="md:col-span-2 px-3 py-2 text-sm font-mono border border-[#E2E6ED] rounded-lg"
        />
        <select
          value={priority}
          onChange={(e) => setPriority(e.target.value as "high" | "medium" | "low")}
          className="md:col-span-1 px-2 py-2 text-xs border border-[#E2E6ED] rounded-lg bg-white"
        >
          <option value="high">{t.tasks.high}</option>
          <option value="medium">{t.tasks.medium}</option>
          <option value="low">{t.tasks.low}</option>
        </select>
        <button
          type="submit"
          className="md:col-span-1 inline-flex items-center justify-center gap-1 px-3 py-2 bg-[#0F4C3A] hover:bg-[#0B3A2C] text-white text-xs font-medium rounded-lg whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          {lang === "am" ? "ጨምር" : "Add"}
        </button>
      </form>

      {/* Filter Tabs & Task List */}
      <div className="bg-white border border-[#E2E6ED] rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E2E6ED] flex items-center gap-1 overflow-x-auto">
          {(
            [
              { id: "pending", label: t.tasks.filterPending },
              { id: "overdue", label: t.tasks.filterOverdue },
              { id: "completed", label: t.tasks.filterCompleted },
              { id: "all", label: t.tasks.filterAll },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              onClick={() => setFilter(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                filter === item.id
                  ? "bg-[#0F4C3A] text-white"
                  : "text-[#475569] hover:bg-slate-100"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="divide-y divide-[#E2E6ED]">
          {filtered.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#64748B]">{t.dashboard.noTasks}</div>
          ) : (
            filtered.map((tk) => {
              const linked = cases.find((c) => c.id === tk.caseId);
              const overdue = !tk.completed && isOverdueDate(tk.dueDate);
              return (
                <div
                  key={tk.id}
                  className="px-5 py-4 flex items-center justify-between gap-4 hover:bg-slate-50/70"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <button
                      onClick={() => onToggleTask(tk.id)}
                      className="mt-0.5 text-slate-400 hover:text-[#0F4C3A] shrink-0"
                    >
                      {tk.completed ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                      ) : (
                        <Circle className="w-5 h-5" />
                      )}
                    </button>
                    <div className="min-w-0">
                      <div
                        className={`text-sm font-medium ${
                          tk.completed ? "line-through text-slate-400" : "text-[#0F172A]"
                        }`}
                      >
                        {lang === "am" ? tk.titleAm || tk.titleEn : tk.titleEn || tk.titleAm}
                      </div>
                      <div className="mt-1 text-xs text-[#64748B] flex items-center gap-2 flex-wrap">
                        {linked && (
                          <button
                            onClick={() => onOpenCase(linked.id)}
                            className="text-[#0F4C3A] hover:underline font-medium"
                          >
                            {linked.clientName}
                          </button>
                        )}
                        <span aria-hidden="true">·</span>
                        <span
                          className={`font-mono tabular-nums ${
                            overdue ? "text-red-700 font-semibold" : ""
                          }`}
                        >
                          {tk.dueDate}
                          {overdue ? ` (${t.tasks.overdue})` : ""}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            tk.priority === "high"
                              ? "text-red-700 font-medium"
                              : tk.priority === "medium"
                                ? "text-amber-700"
                                : "text-slate-500"
                          }
                        >
                          {t.tasks[tk.priority]}
                        </span>
                      </div>
                    </div>
                  </div>
                  <button
                    onClick={() => onDeleteTask(tk.id)}
                    className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg shrink-0"
                    aria-label={t.actions.delete}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
