import { Printer, X } from "lucide-react";
import { DraftDocument, FactFindTemplate, Language, MortgageCase } from "../types";
import { ADVISER_PROFILE, DRAFT_STATUS_LABELS, fieldLabel, STAGE_LABELS, templateName, UI_TEXT } from "../i18n";
import { computeLoanMetrics, computeMissingReport, formatFieldValue, formatMoney } from "../utils/calculations";

interface PrintPreviewModalProps {
  open: boolean;
  onClose: () => void;
  mortgageCase: MortgageCase | null;
  template: FactFindTemplate | undefined;
  singleDoc?: DraftDocument | null;
  lang: Language;
}

export function PrintPreviewModal({
  open,
  onClose,
  mortgageCase,
  template,
  singleDoc,
  lang,
}: PrintPreviewModalProps) {
  if (!open || !mortgageCase) return null;

  const t = UI_TEXT[lang];
  const metrics = computeLoanMetrics(mortgageCase, template);
  const missing = computeMissingReport(mortgageCase, template);
  const firm = lang === "am" ? ADVISER_PROFILE.firmAm : ADVISER_PROFILE.firmEn;
  const adviser = lang === "am" ? ADVISER_PROFILE.nameAm : ADVISER_PROFILE.nameEn;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex flex-col">
      {/* Toolbar (hidden in print) */}
      <div className="bg-white border-b border-[#E2E6ED] px-6 py-3 flex items-center justify-between gap-4 print:hidden">
        <div className="font-semibold text-[#0F172A] truncate">
          {singleDoc ? singleDoc.title : `${mortgageCase.caseRef} — ${mortgageCase.clientName}`}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-[#0F4C3A] hover:bg-[#0B3A2C] text-white rounded-lg whitespace-nowrap"
          >
            <Printer className="w-4 h-4" />
            {t.actions.printPdf}
          </button>
          <button
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100"
            aria-label={t.actions.close}
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Scrollable A4 Paper Preview */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-8">
        <div
          id="printable-report"
          className="max-w-[820px] mx-auto bg-white border border-[#E2E6ED] shadow-lg p-8 sm:p-12 text-[#0F172A] space-y-6"
        >
          {/* Letterhead */}
          <div className="border-b border-[#0F4C3A] pb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div>
              <div className="text-xl font-bold text-[#0F4C3A]">{firm}</div>
              <div className="text-xs text-[#64748B] mt-0.5">
                {adviser} · {lang === "am" ? ADVISER_PROFILE.roleAm : ADVISER_PROFILE.roleEn}
              </div>
            </div>
            <div className="text-xs text-[#475569] font-mono tabular-nums text-left sm:text-right">
              <div>{mortgageCase.caseRef}</div>
              <div>{new Date().toISOString().slice(0, 10)}</div>
            </div>
          </div>

          {singleDoc ? (
            <div className="space-y-4">
              <div>
                <h1 className="text-xl font-bold text-[#0F172A]">{singleDoc.title}</h1>
                <div className="text-xs text-[#64748B] mt-1">
                  {mortgageCase.clientName} · {template?.lenderName ?? "—"} ·{" "}
                  {DRAFT_STATUS_LABELS[singleDoc.status][singleDoc.language]}
                </div>
              </div>
              <div className="whitespace-pre-wrap text-[14px] leading-[1.8] text-[#1E293B]">
                {singleDoc.content}
              </div>
            </div>
          ) : (
            <>
              <div>
                <h1 className="text-xl font-bold text-[#0F172A]">{mortgageCase.clientName}</h1>
                <div className="text-xs text-[#64748B] mt-1">
                  {template ? templateName(template, lang) : "—"} · {STAGE_LABELS[mortgageCase.stage][lang]} ·{" "}
                  {mortgageCase.phone} · {mortgageCase.email}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 border border-[#CBD5E1] divide-y sm:divide-y-0 sm:divide-x divide-[#CBD5E1]">
                <div className="p-3">
                  <div className="text-[11px] text-[#64748B]">{lang === "am" ? "የብድር መጠን" : "Loan Amount"}</div>
                  <div className="font-mono text-sm font-semibold tabular-nums mt-0.5">
                    {formatMoney(metrics.loanAmount, metrics.currency)}
                  </div>
                </div>
                <div className="p-3">
                  <div className="text-[11px] text-[#64748B]">LTV</div>
                  <div className="font-mono text-sm font-semibold tabular-nums mt-0.5">
                    {metrics.ltvPct !== null ? `${metrics.ltvPct.toFixed(1)}%` : "—"}
                  </div>
                </div>
                <div className="p-3">
                  <div className="text-[11px] text-[#64748B]">LTI</div>
                  <div className="font-mono text-sm font-semibold tabular-nums mt-0.5">
                    {metrics.ltiRatio !== null ? `${metrics.ltiRatio.toFixed(2)}x` : "—"}
                  </div>
                </div>
                <div className="p-3">
                  <div className="text-[11px] text-[#64748B]">{lang === "am" ? "ወርሃዊ ክፍያ" : "Est. Monthly"}</div>
                  <div className="font-mono text-sm font-semibold tabular-nums mt-0.5">
                    {metrics.estimatedMonthlyPayment !== null
                      ? formatMoney(metrics.estimatedMonthlyPayment, metrics.currency)
                      : "—"}
                  </div>
                </div>
              </div>

              {missing.missingRequired.length > 0 && (
                <div className="p-4 border border-amber-300 bg-amber-50/70 rounded-lg text-sm">
                  <div className="font-semibold text-amber-900">
                    {t.caseView.missingBannerTitle} ({missing.missingRequired.length})
                  </div>
                  <ul className="mt-1.5 list-disc list-inside text-xs text-amber-800 space-y-0.5">
                    {missing.missingRequired.map((f) => (
                      <li key={f.id}>
                        {fieldLabel(f, lang)} ({f.section})
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div>
                <h2 className="text-sm font-bold text-[#0F172A] mb-2 border-b border-[#E2E6ED] pb-1">
                  {t.caseTabs.factFind} ({missing.readinessPct}%)
                </h2>
                <table className="w-full text-xs border-collapse border border-[#CBD5E1]">
                  <thead>
                    <tr className="bg-slate-50">
                      <th className="border border-[#CBD5E1] p-2 text-left">{lang === "am" ? "ክፍል" : "Section"}</th>
                      <th className="border border-[#CBD5E1] p-2 text-left">{lang === "am" ? "ጥያቄ" : "Field"}</th>
                      <th className="border border-[#CBD5E1] p-2 text-left">{lang === "am" ? "መልስ" : "Value"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(template?.fields ?? []).map((f) => {
                      const raw = mortgageCase.factFind[f.id] ?? "";
                      const isMiss = f.required && !raw.trim();
                      return (
                        <tr key={f.id}>
                          <td className="border border-[#CBD5E1] p-2 text-[#475569]">{f.section}</td>
                          <td className="border border-[#CBD5E1] p-2 font-medium">
                            {fieldLabel(f, lang)}
                            {f.required ? " *" : ""}
                          </td>
                          <td
                            className={`border border-[#CBD5E1] p-2 font-mono tabular-nums ${
                              isMiss ? "text-red-700 font-semibold" : ""
                            }`}
                          >
                            {isMiss
                              ? lang === "am"
                                ? "ጎድሏል"
                                : "Missing"
                              : formatFieldValue(f, raw, metrics.currency, lang)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {mortgageCase.documents.map((doc) => (
                <div key={doc.id} className="pt-4 border-t border-[#E2E6ED] space-y-2">
                  <h2 className="text-sm font-bold text-[#0F172A]">
                    {doc.title} · {DRAFT_STATUS_LABELS[doc.status][lang]}
                  </h2>
                  <div className="whitespace-pre-wrap text-[13px] leading-[1.75] text-[#1E293B]">
                    {doc.content}
                  </div>
                </div>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
