import {
  DraftDocument,
  FactFindTemplate,
  Language,
  MortgageCase,
} from "../types";
import { ADVISER_PROFILE, DRAFT_STATUS_LABELS, fieldLabel, STAGE_LABELS, templateName } from "../i18n";
import { computeLoanMetrics, computeMissingReport, formatFieldValue, formatMoney } from "./calculations";

function escapeHtml(str: string): string {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeCsvCell(val: string | number): string {
  const s = String(val ?? "");
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function slug(str: string): string {
  return (str || "export")
    .toLowerCase()
    .replace(/[^a-z0-9\u1200-\u137f]+/gi, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
}

/** Portfolio CSV export with UTF-8 BOM so Excel displays Ethiopic/Amharic text accurately */
export function exportPortfolioToCsv(
  cases: MortgageCase[],
  templates: FactFindTemplate[],
  lang: Language
) {
  const headers =
    lang === "am"
      ? [
          "መለያ ቁጥር",
          "ደንበኛ",
          "ስልክ",
          "ኢሜይል",
          "አበዳሪ / አብነት",
          "ደረጃ",
          "ገንዘብ",
          "የብድር መጠን",
          "የንብረት ዋጋ",
          "LTV (%)",
          "LTI (x)",
          "ግምታዊ ወርሃዊ ክፍያ",
          "ዝግጁነት (%)",
          "የጎደሉ ወሳኝ መረጃዎች",
        ]
      : [
          "Case Ref",
          "Client Name",
          "Phone",
          "Email",
          "Lender Template",
          "Stage",
          "Currency",
          "Loan Amount",
          "Property Value",
          "LTV (%)",
          "LTI (x)",
          "Est. Monthly Payment",
          "Readiness (%)",
          "Missing Required Count",
        ];

  const rows = cases.map((c) => {
    const tpl = templates.find((t) => t.id === c.templateId);
    const metrics = computeLoanMetrics(c, tpl);
    const missing = computeMissingReport(c, tpl);
    return [
      c.caseRef,
      c.clientName,
      c.phone,
      c.email,
      tpl ? templateName(tpl, lang) : "",
      STAGE_LABELS[c.stage][lang],
      metrics.currency,
      Math.round(metrics.loanAmount),
      Math.round(metrics.propertyValue),
      metrics.ltvPct !== null ? metrics.ltvPct.toFixed(1) : "",
      metrics.ltiRatio !== null ? metrics.ltiRatio.toFixed(2) : "",
      metrics.estimatedMonthlyPayment !== null ? Math.round(metrics.estimatedMonthlyPayment) : "",
      missing.readinessPct,
      missing.missingRequired.length,
    ];
  });

  const csv = "\uFEFF" + [headers, ...rows].map((r) => r.map(escapeCsvCell).join(",")).join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  triggerDownload(blob, `betamakari-portfolio-${new Date().toISOString().slice(0, 10)}.csv`);
}

/** Single case Fact-Find CSV export */
export function exportCaseToCsv(
  mortgageCase: MortgageCase,
  template: FactFindTemplate | undefined,
  lang: Language
) {
  const headers =
    lang === "am"
      ? ["ክፍል", "ጥያቄ", "ወሳኝ ነው?", "መልስ", "ሁኔታ"]
      : ["Section", "Field", "Required", "Value", "Status"];

  const rows: (string | number)[][] = [
    ["Meta", lang === "am" ? "መለያ ቁጥር" : "Case Ref", "Yes", mortgageCase.caseRef, "Complete"],
    ["Meta", lang === "am" ? "ደንበኛ" : "Client", "Yes", mortgageCase.clientName, "Complete"],
    ["Meta", lang === "am" ? "ደረጃ" : "Stage", "Yes", STAGE_LABELS[mortgageCase.stage][lang], "Complete"],
  ];

  if (template) {
    for (const f of template.fields) {
      const val = mortgageCase.factFind[f.id] ?? "";
      const empty = !val.trim();
      rows.push([
        f.section,
        fieldLabel(f, lang),
        f.required ? (lang === "am" ? "አዎ" : "Yes") : lang === "am" ? "አይ" : "No",
        empty ? "" : formatFieldValue(f, val, template.currency, lang),
        empty && f.required
          ? lang === "am"
            ? "ጎድሏል"
            : "Missing"
          : empty
            ? lang === "am"
              ? "ባዶ"
              : "Optional/Empty"
            : lang === "am"
              ? "ተሞልቷል"
              : "Complete",
      ]);
    }
  }

  const csv = "\uFEFF" + [headers, ...rows].map((r) => r.map(escapeCsvCell).join(",")).join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  triggerDownload(blob, `${slug(mortgageCase.caseRef)}-${slug(mortgageCase.clientName)}.csv`);
}

function wrapWordDocument(title: string, bodyHtml: string): Blob {
  const html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    body { font-family: 'Noto Sans Ethiopic', 'Segoe UI', Arial, sans-serif; color: #0F172A; line-height: 1.65; font-size: 11pt; margin: 28px; }
    h1 { font-size: 18pt; color: #0F4C3A; margin: 0 0 6px 0; }
    h2 { font-size: 13pt; color: #0F172A; border-bottom: 1px solid #CBD5E1; padding-bottom: 4px; margin: 20px 0 8px 0; }
    .meta { color: #475569; font-size: 9.5pt; margin-bottom: 16px; }
    table { width: 100%; border-collapse: collapse; margin: 10px 0 18px 0; font-size: 10pt; }
    th, td { border: 1px solid #CBD5E1; padding: 6px 8px; text-align: left; vertical-align: top; }
    th { background: #F1F5F9; font-weight: 600; }
    .missing { color: #B91C1C; font-weight: 600; }
    .pre { white-space: pre-wrap; font-family: 'Noto Sans Ethiopic', 'Segoe UI', Arial, sans-serif; line-height: 1.7; }
    .kpi td { width: 25%; background: #F8FAFC; }
  </style>
</head>
<body>${bodyHtml}</body>
</html>`;
  return new Blob(["\uFEFF", html], { type: "application/msword;charset=utf-8" });
}

/** Export a single Recommendation Letter or Compliance Note as Word (.doc) */
export function exportDocumentToWord(
  doc: DraftDocument,
  mortgageCase: MortgageCase,
  template: FactFindTemplate | undefined
) {
  const firm = doc.language === "am" ? ADVISER_PROFILE.firmAm : ADVISER_PROFILE.firmEn;
  const adviser = doc.language === "am" ? ADVISER_PROFILE.nameAm : ADVISER_PROFILE.nameEn;
  const bodyHtml = `
    <h1>${escapeHtml(doc.title)}</h1>
    <div class="meta">
      ${escapeHtml(firm)} · ${escapeHtml(mortgageCase.caseRef)} · ${escapeHtml(
        template ? template.lenderName : ""
      )} · ${escapeHtml(DRAFT_STATUS_LABELS[doc.status][doc.language])} · ${escapeHtml(
        doc.updatedAt.slice(0, 10)
      )}
    </div>
    <div class="pre">${escapeHtml(doc.content)}</div>
    <hr style="margin-top:28px;border:none;border-top:1px solid #CBD5E1;" />
    <div class="meta">${escapeHtml(adviser)} — ${escapeHtml(firm)}</div>
  `;
  const blob = wrapWordDocument(doc.title, bodyHtml);
  triggerDownload(blob, `${slug(mortgageCase.caseRef)}-${doc.type}.doc`);
}

/** Export an entire case package (metrics, fact-find table, missing alerts, and drafts) as Word (.doc) */
export function exportCasePackageToWord(
  mortgageCase: MortgageCase,
  template: FactFindTemplate | undefined,
  lang: Language
) {
  const metrics = computeLoanMetrics(mortgageCase, template);
  const missing = computeMissingReport(mortgageCase, template);
  const title = `${mortgageCase.caseRef} — ${mortgageCase.clientName}`;
  const firm = lang === "am" ? ADVISER_PROFILE.firmAm : ADVISER_PROFILE.firmEn;

  const missingHtml =
    missing.missingRequired.length > 0
      ? `<ul>${missing.missingRequired
          .map((f) => `<li class="missing">${escapeHtml(fieldLabel(f, lang))} (${escapeHtml(f.section)})</li>`)
          .join("")}</ul>`
      : `<p>${lang === "am" ? "ሁሉም ወሳኝ መረጃዎች ተሟልተዋል።" : "All required fields are complete."}</p>`;

  const factRows = (template?.fields ?? [])
    .map((f) => {
      const raw = mortgageCase.factFind[f.id] ?? "";
      const isMiss = f.required && !raw.trim();
      return `<tr>
        <td>${escapeHtml(f.section)}</td>
        <td>${escapeHtml(fieldLabel(f, lang))}${f.required ? " *" : ""}</td>
        <td class="${isMiss ? "missing" : ""}">${
          isMiss
            ? lang === "am"
              ? "ጎድሏል"
              : "Missing"
            : escapeHtml(formatFieldValue(f, raw, metrics.currency, lang))
        }</td>
      </tr>`;
    })
    .join("");

  const docsHtml = mortgageCase.documents
    .map(
      (d) => `
      <h2>${escapeHtml(d.title)} (${escapeHtml(DRAFT_STATUS_LABELS[d.status][lang])})</h2>
      <div class="pre">${escapeHtml(d.content)}</div>
    `
    )
    .join("");

  const bodyHtml = `
    <h1>${escapeHtml(title)}</h1>
    <div class="meta">
      ${escapeHtml(firm)} · ${escapeHtml(STAGE_LABELS[mortgageCase.stage][lang])} · ${escapeHtml(
        template ? templateName(template, lang) : ""
      )} · ${new Date().toISOString().slice(0, 10)}
    </div>
    <table class="kpi">
      <tr>
        <td><strong>${lang === "am" ? "የብድር መጠን" : "Loan Amount"}</strong><br/>${escapeHtml(
          formatMoney(metrics.loanAmount, metrics.currency)
        )}</td>
        <td><strong>LTV</strong><br/>${metrics.ltvPct !== null ? `${metrics.ltvPct.toFixed(1)}%` : "—"}</td>
        <td><strong>LTI</strong><br/>${metrics.ltiRatio !== null ? `${metrics.ltiRatio.toFixed(2)}x` : "—"}</td>
        <td><strong>${lang === "am" ? "ወርሃዊ ክፍያ" : "Est. Monthly"}</strong><br/>${
          metrics.estimatedMonthlyPayment !== null
            ? escapeHtml(formatMoney(metrics.estimatedMonthlyPayment, metrics.currency))
            : "—"
        }</td>
      </tr>
    </table>
    <h2>${lang === "am" ? "የጎደሉ ወሳኝ መረጃዎች" : "Missing Required Information"} (${missing.missingRequired.length})</h2>
    ${missingHtml}
    <h2>${lang === "am" ? "የመረጃ መሰብሰቢያ ቅጽ" : "Fact-Find Record"} (${missing.readinessPct}%)</h2>
    <table>
      <thead><tr><th>${lang === "am" ? "ክፍል" : "Section"}</th><th>${
        lang === "am" ? "ጥያቄ" : "Question"
      }</th><th>${lang === "am" ? "መልስ" : "Value"}</th></tr></thead>
      <tbody>${factRows}</tbody>
    </table>
    ${docsHtml}
  `;

  const blob = wrapWordDocument(title, bodyHtml);
  triggerDownload(blob, `${slug(mortgageCase.caseRef)}-full-package.doc`);
}

export function exportWorkspaceJson(payload: unknown) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json;charset=utf-8",
  });
  triggerDownload(blob, `betamakari-backup-${new Date().toISOString().slice(0, 10)}.json`);
}
