import React, { useState } from "react";
import { X } from "lucide-react";
import { FactFindTemplate, Language, MortgageCase } from "../types";
import { templateName, UI_TEXT } from "../i18n";

interface NewCaseModalProps {
  open: boolean;
  onClose: () => void;
  templates: FactFindTemplate[];
  lang: Language;
  existingCount: number;
  onCreate: (newCase: MortgageCase) => void;
}

export function NewCaseModal({
  open,
  onClose,
  templates,
  lang,
  existingCount,
  onCreate,
}: NewCaseModalProps) {
  const t = UI_TEXT[lang];
  const [clientName, setClientName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? "");
  const [targetDate, setTargetDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return d.toISOString().slice(0, 10);
  });
  const [notes, setNotes] = useState("");

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientName.trim()) return;
    const now = new Date().toISOString();
    const num = 101 + existingCount + Math.floor(Math.random() * 10);
    const created: MortgageCase = {
      id: `case-${Date.now()}`,
      caseRef: `BM-${new Date().getFullYear()}-${num}`,
      clientName: clientName.trim(),
      phone: phone.trim(),
      email: email.trim(),
      templateId: templateId || templates[0]?.id || "",
      stage: "lead",
      targetClosingDate: targetDate,
      createdAt: now,
      updatedAt: now,
      notes: notes.trim(),
      factFind: {},
      transcript: "",
      documents: [],
    };
    onCreate(created);
    setClientName("");
    setPhone("");
    setEmail("");
    setNotes("");
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
      <div className="w-full max-w-lg bg-white border border-[#E2E6ED] rounded-xl shadow-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E2E6ED] flex items-center justify-between">
          <h2 className="text-lg font-semibold text-[#0F172A]">
            {lang === "am" ? "አዲስ የብድር ፋይል መክፈቻ" : "Create New Mortgage Case"}
          </h2>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
            aria-label={t.actions.close}
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label className="block text-sm font-medium text-[#0F172A] mb-1">
              {lang === "am" ? "የደንበኛ ሙሉ ስም *" : "Client Full Name *"}
            </label>
            <input
              type="text"
              required
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              placeholder={lang === "am" ? "ምሳሌ፦ ዳዊት መኮንን" : "e.g., Dawit Mekonnen"}
              className="w-full px-3 py-2 text-sm border border-[#E2E6ED] rounded-lg"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-[#0F172A] mb-1">
                {lang === "am" ? "ስልክ ቁጥር" : "Phone Number"}
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+251 911 ..."
                className="w-full px-3 py-2 text-sm border border-[#E2E6ED] rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-[#0F172A] mb-1">
                {lang === "am" ? "ኢሜይል" : "Email"}
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="client@example.com"
                className="w-full px-3 py-2 text-sm border border-[#E2E6ED] rounded-lg"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-[#0F172A] mb-1">
                {t.caseView.templateLabel}
              </label>
              <select
                value={templateId}
                onChange={(e) => setTemplateId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#E2E6ED] rounded-lg bg-white"
              >
                {templates.map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    {templateName(tpl, lang)} ({tpl.currency})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-[#0F172A] mb-1">
                {lang === "am" ? "የታቀደው የማጠናቀቂያ ቀን" : "Target Closing Date"}
              </label>
              <input
                type="date"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#E2E6ED] rounded-lg font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-[#0F172A] mb-1">
              {t.caseView.notesLabel}
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-[#E2E6ED] rounded-lg resize-none"
            />
          </div>
          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-[#475569] hover:bg-slate-100 rounded-lg"
            >
              {t.actions.cancel}
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-sm font-medium text-white bg-[#0F4C3A] hover:bg-[#0B3A2C] rounded-lg"
            >
              {t.actions.newCase}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
