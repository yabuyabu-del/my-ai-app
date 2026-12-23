import React, { useState } from "react";
import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from "lucide-react";
import { FactFindTemplate, FieldType, Language, MortgageCase, TemplateField } from "../types";
import { templateName, UI_TEXT } from "../i18n";

interface TemplatesViewProps {
  templates: FactFindTemplate[];
  cases: MortgageCase[];
  lang: Language;
  onUpdateTemplate: (updated: FactFindTemplate) => void;
  onCreateTemplate: (tpl: FactFindTemplate) => void;
  onDeleteTemplate: (templateId: string) => void;
}

const FIELD_TYPES: { id: FieldType; am: string; en: string }[] = [
  { id: "text", am: "ጽሑፍ", en: "Text" },
  { id: "currency", am: "ገንዘብ", en: "Currency" },
  { id: "number", am: "ቁጥር", en: "Number" },
  { id: "date", am: "ቀን", en: "Date" },
  { id: "select", am: "ምርጫ ዝርዝር", en: "Dropdown Select" },
  { id: "boolean", am: "አዎ / አይ", en: "Yes / No" },
  { id: "textarea", am: "ረጅም ጽሑፍ", en: "Long Text" },
];

export function TemplatesView({
  templates,
  cases,
  lang,
  onUpdateTemplate,
  onCreateTemplate,
  onDeleteTemplate,
}: TemplatesViewProps) {
  const t = UI_TEXT[lang];
  const [selectedId, setSelectedId] = useState(templates[0]?.id ?? "");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Add new field form
  const [newLabelAm, setNewLabelAm] = useState("");
  const [newLabelEn, setNewLabelEn] = useState("");
  const [newSection, setNewSection] = useState("ተጨማሪ መረጃ / Additional");
  const [newType, setNewType] = useState<FieldType>("text");
  const [newRequired, setNewRequired] = useState(true);
  const [newOptions, setNewOptions] = useState("");

  const active = templates.find((tpl) => tpl.id === selectedId) ?? templates[0];
  if (!active) return null;

  const usageCount = (id: string) => cases.filter((c) => c.templateId === id).length;

  const handleAddField = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLabelAm.trim() && !newLabelEn.trim()) return;
    const idSlug = (newLabelEn || newLabelAm)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "");
    const field: TemplateField = {
      id: `${idSlug || "custom"}_${Date.now().toString().slice(-4)}`,
      section: newSection.trim() || "Additional",
      labelAm: newLabelAm.trim() || newLabelEn.trim(),
      labelEn: newLabelEn.trim() || newLabelAm.trim(),
      type: newType,
      required: newRequired,
      options:
        newType === "select"
          ? newOptions
              .split(",")
              .map((o) => o.trim())
              .filter(Boolean)
          : undefined,
    };
    onUpdateTemplate({
      ...active,
      fields: [...active.fields, field],
      updatedAt: new Date().toISOString(),
    });
    setNewLabelAm("");
    setNewLabelEn("");
    setNewOptions("");
  };

  const moveField = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= active.fields.length) return;
    const copy = [...active.fields];
    const temp = copy[index];
    copy[index] = copy[target];
    copy[target] = temp;
    onUpdateTemplate({ ...active, fields: copy, updatedAt: new Date().toISOString() });
  };

  const removeField = (fieldId: string) => {
    onUpdateTemplate({
      ...active,
      fields: active.fields.filter((f) => f.id !== fieldId),
      updatedAt: new Date().toISOString(),
    });
  };

  const toggleRequired = (fieldId: string) => {
    onUpdateTemplate({
      ...active,
      fields: active.fields.map((f) =>
        f.id === fieldId ? { ...f, required: !f.required } : f
      ),
      updatedAt: new Date().toISOString(),
    });
  };

  const handleClone = () => {
    const clone: FactFindTemplate = {
      ...active,
      id: `tpl-${Date.now()}`,
      nameAm: `${active.nameAm} (ቅጂ)`,
      nameEn: `${active.nameEn} (Copy)`,
      fields: active.fields.map((f) => ({ ...f })),
      updatedAt: new Date().toISOString(),
    };
    onCreateTemplate(clone);
    setSelectedId(clone.id);
  };

  const handleCreateNew = () => {
    const tpl: FactFindTemplate = {
      id: `tpl-${Date.now()}`,
      nameAm: "አዲስ የባንክ ቅጽ",
      nameEn: "New Lender Template",
      lenderName: "Custom Lender",
      currency: "ETB",
      descriptionAm: "ለአዲስ የብድር ድርጅት የተዘጋጀ ተለዋዋጭ ቅጽ",
      descriptionEn: "Custom fact-find template tailored to lender requirements.",
      updatedAt: new Date().toISOString(),
      fields: [
        {
          id: "annual_income",
          section: "ገቢ / Income",
          labelAm: "ዓመታዊ ገቢ",
          labelEn: "Annual Income",
          type: "currency",
          required: true,
          metricKey: "annualIncome",
        },
        {
          id: "property_value",
          section: "ንብረት / Property",
          labelAm: "የንብረቱ ዋጋ",
          labelEn: "Property Value",
          type: "currency",
          required: true,
          metricKey: "propertyValue",
        },
        {
          id: "loan_amount",
          section: "ንብረት / Property",
          labelAm: "የብድር መጠን",
          labelEn: "Loan Amount",
          type: "currency",
          required: true,
          metricKey: "loanAmount",
        },
      ],
    };
    onCreateTemplate(tpl);
    setSelectedId(tpl.id);
  };

  const handleDelete = () => {
    if (usageCount(active.id) > 0) {
      setErrorMsg(t.templates.cantDeleteInUse);
      return;
    }
    if (templates.length <= 1) return;
    setErrorMsg(null);
    const next = templates.find((tpl) => tpl.id !== active.id);
    onDeleteTemplate(active.id);
    if (next) setSelectedId(next.id);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">
            {t.templates.title}
          </h1>
          <p className="mt-1 text-sm text-[#475569]">{t.templates.subtitle}</p>
        </div>
        <button
          onClick={handleCreateNew}
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#0F4C3A] hover:bg-[#0B3A2C] text-white text-sm font-medium rounded-lg whitespace-nowrap self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          {t.actions.newTemplate}
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Template List */}
        <div className="lg:col-span-4 bg-white border border-[#E2E6ED] rounded-xl overflow-hidden">
          <div className="divide-y divide-[#E2E6ED]">
            {templates.map((tpl) => {
              const selected = tpl.id === active.id;
              const reqCount = tpl.fields.filter((f) => f.required).length;
              return (
                <button
                  key={tpl.id}
                  onClick={() => {
                    setSelectedId(tpl.id);
                    setErrorMsg(null);
                  }}
                  className={`w-full text-left px-4 py-4 transition-colors ${
                    selected ? "bg-[#EBF3F0]/70" : "hover:bg-slate-50"
                  }`}
                >
                  <div className={`text-sm font-semibold ${selected ? "text-[#0F4C3A]" : "text-[#0F172A]"}`}>
                    {templateName(tpl, lang)}
                  </div>
                  <div className="mt-1 text-xs text-[#64748B] flex items-center gap-2 flex-wrap font-mono tabular-nums">
                    <span>{tpl.currency}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {reqCount}/{tpl.fields.length} {lang === "am" ? "ወሳኝ" : "req"}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {usageCount(tpl.id)} {lang === "am" ? "ፋይሎች" : "cases"}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Template Editor */}
        <div className="lg:col-span-8 space-y-6">
          <section className="bg-white border border-[#E2E6ED] rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-3 flex-wrap border-b border-[#E2E6ED] pb-3">
              <h2 className="text-base font-semibold text-[#0F172A]">
                {templateName(active, lang)}
              </h2>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleClone}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#E2E6ED] hover:bg-slate-50 rounded-lg text-[#0F172A] whitespace-nowrap"
                >
                  <Copy className="w-3.5 h-3.5" />
                  {t.actions.cloneTemplate}
                </button>
                <button
                  onClick={handleDelete}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-red-200 hover:bg-red-50 rounded-lg text-red-700 whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {t.actions.delete}
                </button>
              </div>
            </div>

            {errorMsg && (
              <div className="p-3 text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg">
                {errorMsg}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-[#64748B] mb-1">
                  {lang === "am" ? "የአብነት ስም (አማርኛ)" : "Template Name (Amharic)"}
                </label>
                <input
                  type="text"
                  value={active.nameAm}
                  onChange={(e) => onUpdateTemplate({ ...active, nameAm: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-[#E2E6ED] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-[#64748B] mb-1">
                  {lang === "am" ? "የአብነት ስም (እንግሊዝኛ)" : "Template Name (English)"}
                </label>
                <input
                  type="text"
                  value={active.nameEn}
                  onChange={(e) => onUpdateTemplate({ ...active, nameEn: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-[#E2E6ED] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-[#64748B] mb-1">
                  {t.templates.lenderLabel}
                </label>
                <input
                  type="text"
                  value={active.lenderName}
                  onChange={(e) => onUpdateTemplate({ ...active, lenderName: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-[#E2E6ED] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-[#64748B] mb-1">
                  {t.templates.currencyLabel}
                </label>
                <select
                  value={active.currency}
                  onChange={(e) =>
                    onUpdateTemplate({
                      ...active,
                      currency: e.target.value as FactFindTemplate["currency"],
                    })
                  }
                  className="w-full px-3 py-2 text-sm border border-[#E2E6ED] rounded-lg bg-white font-mono"
                >
                  <option value="ETB">ETB — Ethiopian Birr</option>
                  <option value="GBP">GBP — British Pound</option>
                  <option value="USD">USD — US Dollar</option>
                  <option value="EUR">EUR — Euro</option>
                </select>
              </div>
            </div>
          </section>

          {/* Fields List */}
          <section className="bg-white border border-[#E2E6ED] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E2E6ED] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#0F172A]">
                {t.templates.fieldsHeading} ({active.fields.length})
              </h3>
            </div>
            <div className="divide-y divide-[#E2E6ED]">
              {active.fields.map((f, idx) => (
                <div
                  key={f.id}
                  className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50/60"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[#0F172A]">
                      {lang === "am" ? f.labelAm : f.labelEn}
                      {f.required && <span className="text-red-600 ml-1">*</span>}
                    </div>
                    <div className="text-xs text-[#64748B] flex items-center gap-2 flex-wrap mt-0.5">
                      <span>{f.section}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{f.type}</span>
                      {f.options && f.options.length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{f.options.length} opts</span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => toggleRequired(f.id)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                        f.required
                          ? "border-amber-300 bg-amber-50 text-amber-800"
                          : "border-[#E2E6ED] text-[#64748B] hover:bg-slate-100"
                      }`}
                    >
                      {f.required
                        ? lang === "am"
                          ? "ወሳኝ"
                          : "Required"
                        : lang === "am"
                          ? "አማራጭ"
                          : "Optional"}
                    </button>
                    <button
                      onClick={() => moveField(idx, -1)}
                      disabled={idx === 0}
                      className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30"
                      aria-label="Move up"
                    >
                      <ArrowUp className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => moveField(idx, 1)}
                      disabled={idx === active.fields.length - 1}
                      className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30"
                      aria-label="Move down"
                    >
                      <ArrowDown className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => removeField(f.id)}
                      className="p-1 text-slate-400 hover:text-red-600"
                      aria-label={t.actions.delete}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Add New Question Form */}
          <form
            onSubmit={handleAddField}
            className="bg-white border border-[#E2E6ED] rounded-xl p-5 space-y-4"
          >
            <h3 className="text-sm font-semibold text-[#0F172A]">{t.templates.addFieldTitle}</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-[#64748B] mb-1">{t.templates.labelAm}</label>
                <input
                  type="text"
                  value={newLabelAm}
                  onChange={(e) => setNewLabelAm(e.target.value)}
                  placeholder="ምሳሌ፦ የባንክ መግለጫ ቀርቧል?"
                  className="w-full px-3 py-2 text-sm border border-[#E2E6ED] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-[#64748B] mb-1">{t.templates.labelEn}</label>
                <input
                  type="text"
                  value={newLabelEn}
                  onChange={(e) => setNewLabelEn(e.target.value)}
                  placeholder="e.g., 6-Month Bank Statement Provided?"
                  className="w-full px-3 py-2 text-sm border border-[#E2E6ED] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-[#64748B] mb-1">{t.templates.section}</label>
                <input
                  type="text"
                  value={newSection}
                  onChange={(e) => setNewSection(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E2E6ED] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-[#64748B] mb-1">{t.templates.type}</label>
                <select
                  value={newType}
                  onChange={(e) => setNewType(e.target.value as FieldType)}
                  className="w-full px-3 py-2 text-sm border border-[#E2E6ED] rounded-lg bg-white"
                >
                  {FIELD_TYPES.map((ft) => (
                    <option key={ft.id} value={ft.id}>
                      {lang === "am" ? ft.am : ft.en}
                    </option>
                  ))}
                </select>
              </div>
              {newType === "select" && (
                <div className="sm:col-span-2">
                  <label className="block text-xs text-[#64748B] mb-1">
                    {t.templates.optionsLabel}
                  </label>
                  <input
                    type="text"
                    value={newOptions}
                    onChange={(e) => setNewOptions(e.target.value)}
                    placeholder="Option 1, Option 2, Option 3"
                    className="w-full px-3 py-2 text-sm border border-[#E2E6ED] rounded-lg"
                  />
                </div>
              )}
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-sm text-[#0F172A] cursor-pointer">
                <input
                  type="checkbox"
                  checked={newRequired}
                  onChange={(e) => setNewRequired(e.target.checked)}
                  className="accent-[#0F4C3A]"
                />
                {t.templates.required}
              </label>
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#0F4C3A] hover:bg-[#0B3A2C] text-white text-sm font-medium rounded-lg whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                {t.actions.addField}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
