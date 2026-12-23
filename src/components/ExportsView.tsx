import { useState } from "react";
import { Download, FileSpreadsheet, FileText, Printer, RotateCcw } from "lucide-react";
import { DraftDocument, FactFindTemplate, Language, MortgageCase, MortgageTask } from "../types";
import { DRAFT_STATUS_LABELS, templateName, UI_TEXT } from "../i18n";
import {
  exportCasePackageToWord,
  exportCaseToCsv,
  exportDocumentToWord,
  exportPortfolioToCsv,
  exportWorkspaceJson,
} from "../utils/exporters";

interface ExportsViewProps {
  cases: MortgageCase[];
  templates: FactFindTemplate[];
  tasks: MortgageTask[];
  lang: Language;
  onOpenPrintPreview: (mortgageCase: MortgageCase, singleDoc?: DraftDocument) => void;
  onResetDemoData: () => void;
}

export function ExportsView({
  cases,
  templates,
  tasks,
  lang,
  onOpenPrintPreview,
  onResetDemoData,
}: ExportsViewProps) {
  const t = UI_TEXT[lang];
  const [selectedCaseId, setSelectedCaseId] = useState(cases[0]?.id ?? "");
  const [confirmReset, setConfirmReset] = useState(false);

  const selectedCase = cases.find((c) => c.id === selectedCaseId) ?? cases[0];
  const template = selectedCase
    ? templates.find((tpl) => tpl.id === selectedCase.templateId)
    : undefined;

  return (
    <div className="space-y-6">
      <div className="max-w-2xl">
        <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">{t.exports.title}</h1>
        <p className="mt-1 text-sm text-[#475569]">{t.exports.subtitle}</p>
      </div>

      {/* Portfolio Export */}
      <section className="bg-white border border-[#E2E6ED] rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="max-w-xl">
          <h2 className="text-base font-semibold text-[#0F172A]">{t.exports.portfolioTitle}</h2>
          <p className="text-sm text-[#475569] mt-1">{t.exports.portfolioDesc}</p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap shrink-0">
          <button
            onClick={() => exportPortfolioToCsv(cases, templates, lang)}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#0F4C3A] hover:bg-[#0B3A2C] text-white text-sm font-medium rounded-lg whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4" />
            {t.actions.downloadCsv}
          </button>
          <button
            onClick={() => exportWorkspaceJson({ cases, templates, tasks, exportedAt: new Date().toISOString() })}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-white border border-[#E2E6ED] hover:bg-slate-50 text-[#0F172A] text-sm font-medium rounded-lg whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            {t.exports.downloadJson}
          </button>
        </div>
      </section>

      {/* Single Case Export */}
      {selectedCase && (
        <section className="bg-white border border-[#E2E6ED] rounded-xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-2 flex-1 max-w-md">
              <label className="block text-sm font-semibold text-[#0F172A]">
                {t.exports.caseExportsTitle}
              </label>
              <select
                value={selectedCase.id}
                onChange={(e) => setSelectedCaseId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#E2E6ED] rounded-lg bg-white"
              >
                {cases.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.clientName} ({c.caseRef})
                  </option>
                ))}
              </select>
              {template && (
                <div className="text-xs text-[#64748B]">
                  {templateName(template, lang)} · {selectedCase.documents.length}{" "}
                  {lang === "am" ? "ረቂቅ ሰነዶች" : "draft documents"}
                </div>
              )}
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                onClick={() => onOpenPrintPreview(selectedCase)}
                className="inline-flex items-center gap-2 px-4 py-2 bg-[#0F4C3A] hover:bg-[#0B3A2C] text-white text-sm font-medium rounded-lg whitespace-nowrap"
              >
                <Printer className="w-4 h-4" />
                {t.exports.exportFullPackagePdf}
              </button>
              <button
                onClick={() => exportCasePackageToWord(selectedCase, template, lang)}
                className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-[#E2E6ED] hover:bg-slate-50 text-[#0F172A] text-sm font-medium rounded-lg whitespace-nowrap"
              >
                <FileText className="w-4 h-4" />
                {t.exports.exportFullPackageWord}
              </button>
              <button
                onClick={() => exportCaseToCsv(selectedCase, template, lang)}
                className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-[#E2E6ED] hover:bg-slate-50 text-[#0F172A] text-sm font-medium rounded-lg whitespace-nowrap"
              >
                <FileSpreadsheet className="w-4 h-4" />
                {t.exports.exportCaseCsv}
              </button>
            </div>
          </div>

          {selectedCase.documents.length > 0 && (
            <div className="border-t border-[#E2E6ED] pt-4">
              <h3 className="text-xs font-semibold text-[#64748B] mb-2">
                {t.letters.savedDocs}
              </h3>
              <div className="divide-y divide-[#E2E6ED] border border-[#E2E6ED] rounded-lg">
                {selectedCase.documents.map((doc) => (
                  <div
                    key={doc.id}
                    className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div>
                      <div className="text-sm font-medium text-[#0F172A]">{doc.title}</div>
                      <div className="text-xs text-[#64748B] mt-0.5">
                        {DRAFT_STATUS_LABELS[doc.status][lang]} · {doc.updatedAt.slice(0, 10)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => onOpenPrintPreview(selectedCase, doc)}
                        className="px-3 py-1.5 text-xs font-medium border border-[#E2E6ED] hover:bg-slate-50 rounded-md whitespace-nowrap"
                      >
                        {t.actions.previewPdf}
                      </button>
                      <button
                        onClick={() => exportDocumentToWord(doc, selectedCase, template)}
                        className="px-3 py-1.5 text-xs font-medium border border-[#E2E6ED] hover:bg-slate-50 rounded-md whitespace-nowrap"
                      >
                        {t.actions.downloadWord}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Local Storage Notice & Reset */}
      <section className="p-4 bg-slate-50 border border-[#E2E6ED] rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-xs text-[#475569]">{t.exports.localNotice}</p>
        {!confirmReset ? (
          <button
            onClick={() => setConfirmReset(true)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#475569] hover:text-red-700 whitespace-nowrap self-start sm:self-auto"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {t.actions.resetDemo}
          </button>
        ) : (
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => {
                onResetDemoData();
                setConfirmReset(false);
              }}
              className="px-3 py-1 text-xs font-medium bg-red-600 text-white rounded-md hover:bg-red-700"
            >
              {lang === "am" ? "አረጋግጥ" : "Confirm Reset"}
            </button>
            <button
              onClick={() => setConfirmReset(false)}
              className="px-3 py-1 text-xs font-medium text-[#475569] hover:bg-slate-200 rounded-md"
            >
              {t.actions.cancel}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
