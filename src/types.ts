export type Language = "am" | "en";

export type CaseStage =
  | "lead"
  | "fact_find"
  | "awaiting_docs"
  | "recommendation"
  | "submitted"
  | "approved";

export type FieldType =
  | "text"
  | "currency"
  | "number"
  | "date"
  | "select"
  | "boolean"
  | "textarea";

export interface TemplateField {
  id: string;
  section: string;
  labelAm: string;
  labelEn: string;
  type: FieldType;
  required: boolean;
  options?: string[];
  placeholderAm?: string;
  placeholderEn?: string;
  hintAm?: string;
  hintEn?: string;
  /** Optional semantic key used for live LTV / LTI / payment calculations */
  metricKey?:
    | "annualIncome"
    | "secondaryIncome"
    | "propertyValue"
    | "depositAmount"
    | "loanAmount"
    | "termYears"
    | "interestRate"
    | "monthlyDebts";
}

export interface FactFindTemplate {
  id: string;
  nameAm: string;
  nameEn: string;
  lenderName: string;
  currency: "ETB" | "GBP" | "USD" | "EUR";
  descriptionAm: string;
  descriptionEn: string;
  fields: TemplateField[];
  updatedAt: string;
}

export interface ExtractedSuggestion {
  fieldId: string;
  value: string;
  confidence: "high" | "medium" | "low";
  sourceQuote: string;
  selected: boolean;
}

export type DraftDocType = "recommendation" | "compliance";
export type DraftStatus = "draft" | "reviewed" | "approved";

export interface DraftDocument {
  id: string;
  type: DraftDocType;
  language: Language;
  title: string;
  content: string;
  status: DraftStatus;
  createdAt: string;
  updatedAt: string;
  approvedAt?: string;
}

export interface MortgageTask {
  id: string;
  caseId: string;
  titleAm: string;
  titleEn: string;
  dueDate: string; // YYYY-MM-DD
  priority: "high" | "medium" | "low";
  completed: boolean;
  createdAt: string;
}

export interface MortgageCase {
  id: string;
  caseRef: string;
  clientName: string;
  phone: string;
  email: string;
  templateId: string;
  stage: CaseStage;
  targetClosingDate: string;
  createdAt: string;
  updatedAt: string;
  notes: string;
  factFind: Record<string, string>;
  transcript: string;
  lastTranscriptSummary?: string;
  followUpQuestions?: string[];
  documents: DraftDocument[];
}

export interface MissingFieldReport {
  missingRequired: TemplateField[];
  completedRequired: number;
  totalRequired: number;
  completedAll: number;
  totalAll: number;
  readinessPct: number;
}

export interface LoanMetrics {
  currency: string;
  totalIncome: number;
  propertyValue: number;
  depositAmount: number;
  loanAmount: number;
  termYears: number;
  interestRate: number;
  monthlyDebts: number;
  ltvPct: number | null;
  ltiRatio: number | null;
  estimatedMonthlyPayment: number | null;
}

export type NavView = "dashboard" | "cases" | "templates" | "tasks" | "exports";
