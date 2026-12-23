import { useEffect, useMemo, useState } from "react";
import { Menu, Plus } from "lucide-react";
import {
  DraftDocument,
  FactFindTemplate,
  Language,
  MortgageCase,
  MortgageTask,
  NavView,
} from "./types";
import { UI_TEXT } from "./i18n";
import { INITIAL_CASES, INITIAL_TASKS, INITIAL_TEMPLATES } from "./data/seedData";
import { computeMissingReport } from "./utils/calculations";
import { Sidebar } from "./components/Sidebar";
import { DashboardView } from "./components/DashboardView";
import { CaseTab, CaseWorkspaceView } from "./components/CaseWorkspaceView";
import { TemplatesView } from "./components/TemplatesView";
import { TasksView } from "./components/TasksView";
import { ExportsView } from "./components/ExportsView";
import { NewCaseModal } from "./components/NewCaseModal";
import { PrintPreviewModal } from "./components/PrintPreviewModal";

const STORAGE_KEY = "betamakari_workspace_v1";

interface StoredState {
  lang: Language;
  templates: FactFindTemplate[];
  cases: MortgageCase[];
  tasks: MortgageTask[];
}

function loadInitialState(): StoredState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredState>;
      if (
        Array.isArray(parsed.templates) &&
        parsed.templates.length > 0 &&
        Array.isArray(parsed.cases) &&
        Array.isArray(parsed.tasks)
      ) {
        return {
          lang: parsed.lang === "en" ? "en" : "am",
          templates: parsed.templates,
          cases: parsed.cases,
          tasks: parsed.tasks,
        };
      }
    }
  } catch {
    // Ignore corrupted storage and fall back to seed data
  }
  return {
    lang: "am",
    templates: INITIAL_TEMPLATES,
    cases: INITIAL_CASES,
    tasks: INITIAL_TASKS,
  };
}

export default function App() {
  const initial = useMemo(() => loadInitialState(), []);
  const [lang, setLang] = useState<Language>(initial.lang);
  const [templates, setTemplates] = useState<FactFindTemplate[]>(initial.templates);
  const [cases, setCases] = useState<MortgageCase[]>(initial.cases);
  const [tasks, setTasks] = useState<MortgageTask[]>(initial.tasks);

  const [activeView, setActiveView] = useState<NavView>("dashboard");
  const [selectedCaseId, setSelectedCaseId] = useState<string>(initial.cases[0]?.id ?? "");
  const [caseTab, setCaseTab] = useState<CaseTab>("overview");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [newCaseOpen, setNewCaseOpen] = useState(false);
  const [printTarget, setPrintTarget] = useState<{
    mortgageCase: MortgageCase;
    singleDoc?: DraftDocument;
  } | null>(null);

  // Sync HTML lang attribute
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  // Persist workspace to localStorage
  useEffect(() => {
    try {
      const payload: StoredState = { lang, templates, cases, tasks };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Storage quota full — ignore gracefully
    }
  }, [lang, templates, cases, tasks]);

  const t = UI_TEXT[lang];

  const missingCaseCount = useMemo(() => {
    return cases.filter((c) => {
      if (c.stage === "approved") return false;
      const tpl = templates.find((item) => item.id === c.templateId);
      return computeMissingReport(c, tpl).missingRequired.length > 0;
    }).length;
  }, [cases, templates]);

  const pendingTaskCount = useMemo(() => {
    return tasks.filter((tk) => !tk.completed).length;
  }, [tasks]);

  const selectedCase = cases.find((c) => c.id === selectedCaseId) ?? cases[0] ?? null;

  const handleOpenCase = (caseId: string, tab: CaseTab = "overview") => {
    setSelectedCaseId(caseId);
    setCaseTab(tab);
    setActiveView("cases");
  };

  const handleCreateCase = (newCase: MortgageCase) => {
    setCases((prev) => [newCase, ...prev]);
    setSelectedCaseId(newCase.id);
    setCaseTab("factFind");
    setActiveView("cases");
  };

  const handleUpdateCase = (updated: MortgageCase) => {
    setCases((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
  };

  const handleDeleteCase = (caseId: string) => {
    const remaining = cases.filter((c) => c.id !== caseId);
    setCases(remaining);
    setTasks((prev) => prev.filter((tk) => tk.caseId !== caseId));
    if (remaining.length > 0) {
      setSelectedCaseId(remaining[0].id);
    } else {
      setSelectedCaseId("");
      setActiveView("dashboard");
    }
  };

  const handleToggleTask = (taskId: string) => {
    setTasks((prev) =>
      prev.map((tk) => (tk.id === taskId ? { ...tk, completed: !tk.completed } : tk))
    );
  };

  const handleDeleteTask = (taskId: string) => {
    setTasks((prev) => prev.filter((tk) => tk.id !== taskId));
  };

  const handleAddTask = (
    caseId: string,
    title: string,
    dueDate: string,
    priority: "high" | "medium" | "low"
  ) => {
    const task: MortgageTask = {
      id: `task-${Date.now()}`,
      caseId,
      titleAm: title,
      titleEn: title,
      dueDate,
      priority,
      completed: false,
      createdAt: new Date().toISOString(),
    };
    setTasks((prev) => [task, ...prev]);
  };

  const handleUpdateTemplate = (updated: FactFindTemplate) => {
    setTemplates((prev) => prev.map((tpl) => (tpl.id === updated.id ? updated : tpl)));
  };

  const handleCreateTemplate = (tpl: FactFindTemplate) => {
    setTemplates((prev) => [...prev, tpl]);
  };

  const handleDeleteTemplate = (templateId: string) => {
    setTemplates((prev) => prev.filter((tpl) => tpl.id !== templateId));
  };

  const handleResetDemoData = () => {
    setTemplates(INITIAL_TEMPLATES);
    setCases(INITIAL_CASES);
    setTasks(INITIAL_TASKS);
    setSelectedCaseId(INITIAL_CASES[0]?.id ?? "");
    setActiveView("dashboard");
    localStorage.removeItem(STORAGE_KEY);
  };

  return (
    <div className="min-h-screen flex bg-[#F6F7F9] text-[#0F172A]">
      <Sidebar
        activeView={activeView}
        onSelectView={setActiveView}
        lang={lang}
        onChangeLang={setLang}
        missingCaseCount={missingCaseCount}
        pendingTaskCount={pendingTaskCount}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Mobile Top Bar (hidden on lg+ where Sidebar provides full navigation) */}
        <header className="lg:hidden sticky top-0 z-30 h-14 bg-white border-b border-[#E2E6ED] px-4 flex items-center justify-between gap-4">
          <button
            onClick={() => setMobileMenuOpen(true)}
            className="p-2 -ml-2 text-[#475569] hover:text-[#0F172A] rounded-lg"
            aria-label="Open menu"
          >
            <Menu className="w-5 h-5" />
          </button>
          <span className="font-bold text-[16px] text-[#0F172A] whitespace-nowrap">
            {t.brand}
          </span>
          <button
            onClick={() => setNewCaseOpen(true)}
            className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#0F4C3A] text-white text-xs font-medium rounded-lg whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            {t.actions.newCase}
          </button>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
          {activeView === "dashboard" && (
            <DashboardView
              cases={cases}
              templates={templates}
              tasks={tasks}
              lang={lang}
              onOpenCase={handleOpenCase}
              onNewCase={() => setNewCaseOpen(true)}
              onToggleTask={handleToggleTask}
              onViewAllTasks={() => setActiveView("tasks")}
            />
          )}

          {activeView === "cases" && selectedCase && (
            <CaseWorkspaceView
              cases={cases}
              selectedCase={selectedCase}
              templates={templates}
              tasks={tasks}
              lang={lang}
              activeTab={caseTab}
              onChangeTab={setCaseTab}
              onSelectCase={(id) => {
                setSelectedCaseId(id);
                setCaseTab("overview");
              }}
              onBack={() => setActiveView("dashboard")}
              onUpdateCase={handleUpdateCase}
              onDeleteCase={handleDeleteCase}
              onToggleTask={handleToggleTask}
              onAddTask={handleAddTask}
              onOpenPrintPreview={(singleDoc) =>
                setPrintTarget({ mortgageCase: selectedCase, singleDoc })
              }
            />
          )}

          {activeView === "cases" && !selectedCase && (
            <div className="bg-white border border-[#E2E6ED] rounded-xl p-12 text-center space-y-4">
              <p className="text-sm text-[#64748B]">{t.dashboard.noCases}</p>
              <button
                onClick={() => setNewCaseOpen(true)}
                className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#0F4C3A] text-white text-sm font-medium rounded-lg"
              >
                <Plus className="w-4 h-4" />
                {t.actions.newCase}
              </button>
            </div>
          )}

          {activeView === "templates" && (
            <TemplatesView
              templates={templates}
              cases={cases}
              lang={lang}
              onUpdateTemplate={handleUpdateTemplate}
              onCreateTemplate={handleCreateTemplate}
              onDeleteTemplate={handleDeleteTemplate}
            />
          )}

          {activeView === "tasks" && (
            <TasksView
              tasks={tasks}
              cases={cases}
              lang={lang}
              onToggleTask={handleToggleTask}
              onDeleteTask={handleDeleteTask}
              onAddTask={handleAddTask}
              onOpenCase={(id) => handleOpenCase(id, "overview")}
            />
          )}

          {activeView === "exports" && (
            <ExportsView
              cases={cases}
              templates={templates}
              tasks={tasks}
              lang={lang}
              onOpenPrintPreview={(mortgageCase, singleDoc) =>
                setPrintTarget({ mortgageCase, singleDoc })
              }
              onResetDemoData={handleResetDemoData}
            />
          )}
        </main>
      </div>

      {/* Modals */}
      <NewCaseModal
        open={newCaseOpen}
        onClose={() => setNewCaseOpen(false)}
        templates={templates}
        lang={lang}
        existingCount={cases.length}
        onCreate={handleCreateCase}
      />

      <PrintPreviewModal
        open={Boolean(printTarget)}
        onClose={() => setPrintTarget(null)}
        mortgageCase={printTarget?.mortgageCase ?? null}
        template={
          printTarget
            ? templates.find((tpl) => tpl.id === printTarget.mortgageCase.templateId)
            : undefined
        }
        singleDoc={printTarget?.singleDoc}
        lang={lang}
      />
    </div>
  );
}
