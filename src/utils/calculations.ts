import { FactFindTemplate, LoanMetrics, MissingFieldReport, MortgageCase, TemplateField } from "../types";

export function parseNumeric(raw: string | undefined): number {
  if (!raw) return 0;
  const cleaned = String(raw).replace(/[^0-9.-]/g, "");
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}

export function isFieldEmpty(value: string | undefined): boolean {
  if (value === undefined || value === null) return true;
  const trimmed = String(value).trim();
  return trimmed === "";
}

export function computeMissingReport(
  mortgageCase: MortgageCase,
  template: FactFindTemplate | undefined
): MissingFieldReport {
  if (!template) {
    return {
      missingRequired: [],
      completedRequired: 0,
      totalRequired: 0,
      completedAll: 0,
      totalAll: 0,
      readinessPct: 0,
    };
  }

  const requiredFields = template.fields.filter((f) => f.required);
  const missingRequired: TemplateField[] = requiredFields.filter((f) =>
    isFieldEmpty(mortgageCase.factFind[f.id])
  );
  const completedRequired = requiredFields.length - missingRequired.length;
  const completedAll = template.fields.filter(
    (f) => !isFieldEmpty(mortgageCase.factFind[f.id])
  ).length;
  const readinessPct =
    requiredFields.length > 0
      ? Math.round((completedRequired / requiredFields.length) * 100)
      : template.fields.length > 0
        ? Math.round((completedAll / template.fields.length) * 100)
        : 100;

  return {
    missingRequired,
    completedRequired,
    totalRequired: requiredFields.length,
    completedAll,
    totalAll: template.fields.length,
    readinessPct,
  };
}

export function computeLoanMetrics(
  mortgageCase: MortgageCase,
  template: FactFindTemplate | undefined
): LoanMetrics {
  const currency = template?.currency ?? "ETB";
  const byMetric: Record<string, number> = {};

  if (template) {
    for (const f of template.fields) {
      if (f.metricKey) {
        byMetric[f.metricKey] = parseNumeric(mortgageCase.factFind[f.id]);
      }
    }
  }

  const totalIncome = (byMetric.annualIncome || 0) + (byMetric.secondaryIncome || 0);
  const propertyValue = byMetric.propertyValue || 0;
  const depositAmount = byMetric.depositAmount || 0;
  const loanAmount =
    byMetric.loanAmount > 0
      ? byMetric.loanAmount
      : propertyValue > 0 && depositAmount >= 0
        ? Math.max(0, propertyValue - depositAmount)
        : 0;
  const termYears = byMetric.termYears > 0 ? byMetric.termYears : 20;
  const interestRate = byMetric.interestRate > 0 ? byMetric.interestRate : 0;
  const monthlyDebts = byMetric.monthlyDebts || 0;

  const ltvPct = propertyValue > 0 && loanAmount > 0 ? (loanAmount / propertyValue) * 100 : null;
  const ltiRatio = totalIncome > 0 && loanAmount > 0 ? loanAmount / totalIncome : null;

  let estimatedMonthlyPayment: number | null = null;
  if (loanAmount > 0 && termYears > 0) {
    const n = termYears * 12;
    if (interestRate > 0) {
      const r = interestRate / 100 / 12;
      estimatedMonthlyPayment = (loanAmount * (r * Math.pow(1 + r, n))) / (Math.pow(1 + r, n) - 1);
    } else {
      estimatedMonthlyPayment = loanAmount / n;
    }
  }

  return {
    currency,
    totalIncome,
    propertyValue,
    depositAmount,
    loanAmount,
    termYears,
    interestRate,
    monthlyDebts,
    ltvPct,
    ltiRatio,
    estimatedMonthlyPayment,
  };
}

export function formatMoney(amount: number, currency: string = "ETB"): string {
  if (!Number.isFinite(amount)) return "—";
  const symbol =
    currency === "GBP" ? "£" : currency === "USD" ? "$" : currency === "EUR" ? "€" : "ETB ";
  const formatted = new Intl.NumberFormat("en-US", {
    maximumFractionDigits: 0,
  }).format(Math.round(amount));
  return `${symbol}${formatted}`;
}

export function formatFieldValue(
  field: TemplateField,
  raw: string | undefined,
  currency: string,
  lang: "am" | "en"
): string {
  if (isFieldEmpty(raw)) return "—";
  if (field.type === "boolean") {
    return raw === "true" ? (lang === "am" ? "አዎ" : "Yes") : lang === "am" ? "አይ" : "No";
  }
  if (field.type === "currency") {
    const num = parseNumeric(raw);
    return num > 0 ? formatMoney(num, currency) : String(raw);
  }
  return String(raw);
}

export function isOverdueDate(dueDate: string): boolean {
  if (!dueDate) return false;
  const today = new Date().toISOString().slice(0, 10);
  return dueDate < today;
}
