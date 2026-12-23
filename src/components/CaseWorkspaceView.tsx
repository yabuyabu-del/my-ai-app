import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Circle,
  Copy,
  Download,
  FileAudio,
  FileText,
  Loader2,
  Mic,
  Printer,
  RotateCcw,
  Square,
  Trash2,
  Upload,
} from "lucide-react";
import {
  CaseStage,
  DraftDocType,
  DraftDocument,
  ExtractedSuggestion,
  FactFindTemplate,
  Language,
  MortgageCase,
  MortgageTask,
  TemplateField,
} from "../types";
import {
  ADVISER_PROFILE,
  DRAFT_STATUS_LABELS,
  fieldLabel,
  STAGE_LABELS,
  STAGE_ORDER,
  templateName,
  UI_TEXT,
} from "../i18n";
import {
  computeLoanMetrics,
  computeMissingReport,
  formatFieldValue,
  formatMoney,
  isFieldEmpty,
} from "../utils/calculations";
import { exportCasePackageToWord, exportCaseToCsv, exportDocumentToWord } from "../utils/exporters";
import { SAMPLE_TRANSCRIPTS } from "../data/seedData";
import { float32ToPcm16kBase64, prepareRecordedAudio } from "../utils/audio";

export type CaseTab = "overview" | "factFind" | "transcription" | "letters";

interface CaseWorkspaceViewProps {
  cases: MortgageCase[];
  selectedCase: MortgageCase;
  templates: FactFindTemplate[];
  tasks: MortgageTask[];
  lang: Language;
  activeTab: CaseTab;
  onChangeTab: (tab: CaseTab) => void;
  onSelectCase: (caseId: string) => void;
  onBack: () => void;
  onUpdateCase: (updated: MortgageCase) => void;
  onDeleteCase: (caseId: string) => void;
  onToggleTask: (taskId: string) => void;
  onAddTask: (caseId: string, title: string, dueDate: string, priority: "high" | "medium" | "low") => void;
  onOpenPrintPreview: (singleDoc?: DraftDocument) => void;
}

export function CaseWorkspaceView({
  cases,
  selectedCase,
  templates,
  tasks,
  lang,
  activeTab,
  onChangeTab,
  onSelectCase,
  onBack,
  onUpdateCase,
  onDeleteCase,
  onToggleTask,
  onAddTask,
  onOpenPrintPreview,
}: CaseWorkspaceViewProps) {
  const t = UI_TEXT[lang];
  const template = templates.find((tpl) => tpl.id === selectedCase.templateId) ?? templates[0];
  const missing = useMemo(() => computeMissingReport(selectedCase, template), [selectedCase, template]);
  const metrics = useMemo(() => computeLoanMetrics(selectedCase, template), [selectedCase, template]);
  const caseTasks = useMemo(
    () => tasks.filter((tk) => tk.caseId === selectedCase.id),
    [tasks, selectedCase.id]
  );

  // Audio recording & transcription states
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const [audioFile, setAudioFile] = useState<{
    name: string;
    mimeType: string;
    base64: string;
    objectUrl?: string;
    hasSound?: boolean;
    durationSec?: number;
    sizeKb?: number;
    quality?: "good" | "quiet" | "silent";
  } | null>(null);
  const [transcribeLangHint, setTranscribeLangHint] = useState<"auto" | "am" | "en">("am");
  const [autoTranscribe, setAutoTranscribe] = useState(true);
  const [autoExtract, setAutoExtract] = useState(true);
  const [insertMode, setInsertMode] = useState<"append" | "replace">("append");
  const [pipelineStep, setPipelineStep] = useState<0 | 1 | 2 | 3>(0);
  const [liveStatus, setLiveStatus] = useState<"idle" | "connecting" | "streaming" | "fallback">("idle");
  const [liveFinalText, setLiveFinalText] = useState("");
  const [liveInterimText, setLiveInterimText] = useState("");
  const [previousTranscript, setPreviousTranscript] = useState<string | null>(null);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isExtracting, setIsExtracting] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<ExtractedSuggestion[]>([]);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const liveWsRef = useRef<WebSocket | null>(null);
  const scriptNodeRef = useRef<ScriptProcessorNode | null>(null);
  const streamSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const liveFinalRef = useRef<string>("");
  const liveInterimRef = useRef<string>("");
  const audioFileUrlRef = useRef<string | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const analyserRafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const latestCaseRef = useRef<MortgageCase>(selectedCase);
  const latestTemplateRef = useRef<FactFindTemplate | undefined>(template);
  const latestLangHintRef = useRef<"auto" | "am" | "en">(transcribeLangHint);
  const latestAutoRef = useRef<boolean>(autoTranscribe);
  const latestAutoExtractRef = useRef<boolean>(autoExtract);
  const latestInsertModeRef = useRef<"append" | "replace">(insertMode);

  useEffect(() => {
    latestCaseRef.current = selectedCase;
  }, [selectedCase]);

  useEffect(() => {
    latestTemplateRef.current = template;
  }, [template]);

  useEffect(() => {
    latestLangHintRef.current = transcribeLangHint;
  }, [transcribeLangHint]);

  useEffect(() => {
    latestAutoRef.current = autoTranscribe;
  }, [autoTranscribe]);

  useEffect(() => {
    latestAutoExtractRef.current = autoExtract;
  }, [autoExtract]);

  useEffect(() => {
    latestInsertModeRef.current = insertMode;
  }, [insertMode]);

  // Letter generation states
  const [genDocType, setGenDocType] = useState<DraftDocType>("recommendation");
  const [genLang, setGenLang] = useState<Language>(lang);
  const [customInstructions, setCustomInstructions] = useState("");
  const [isGeneratingLetter, setIsGeneratingLetter] = useState(false);
  const [letterError, setLetterError] = useState<string | null>(null);
  const [activeDocId, setActiveDocId] = useState<string | null>(selectedCase.documents[0]?.id ?? null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Inline quick task state
  const [quickTaskTitle, setQuickTaskTitle] = useState("");
  const [quickTaskDue, setQuickTaskDue] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 3);
    return d.toISOString().slice(0, 10);
  });

  useEffect(() => {
    setActiveDocId(selectedCase.documents[0]?.id ?? null);
    setSuggestions([]);
    setAiError(null);
    setAiNotice(null);
    setLetterError(null);
    setPreviousTranscript(null);
  }, [selectedCase.id]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (analyserRafRef.current) cancelAnimationFrame(analyserRafRef.current);
      try {
        scriptNodeRef.current?.disconnect();
        streamSourceRef.current?.disconnect();
      } catch {
        // ignore
      }
      if (liveWsRef.current) {
        try {
          liveWsRef.current.close();
        } catch {
          // ignore
        }
      }
      if (audioCtxRef.current) audioCtxRef.current.close().catch(() => {});
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        mediaRecorderRef.current.stop();
      }
      if (audioFileUrlRef.current) {
        URL.revokeObjectURL(audioFileUrlRef.current);
        audioFileUrlRef.current = null;
      }
    };
  }, []);

  const activeDoc =
    selectedCase.documents.find((d) => d.id === activeDocId) ?? selectedCase.documents[0] ?? null;

  const groupedFields = useMemo(() => {
    const groups: { section: string; fields: TemplateField[] }[] = [];
    for (const f of template?.fields ?? []) {
      let existing = groups.find((g) => g.section === f.section);
      if (!existing) {
        existing = { section: f.section, fields: [] };
        groups.push(existing);
      }
      existing.fields.push(f);
    }
    return groups;
  }, [template]);

  const updateFactField = (fieldId: string, value: string) => {
    onUpdateCase({
      ...selectedCase,
      factFind: { ...selectedCase.factFind, [fieldId]: value },
      updatedAt: new Date().toISOString(),
    });
  };

  const stopLiveStreamResources = () => {
    if (analyserRafRef.current) {
      cancelAnimationFrame(analyserRafRef.current);
      analyserRafRef.current = null;
    }
    if (scriptNodeRef.current) {
      try {
        scriptNodeRef.current.onaudioprocess = null;
        scriptNodeRef.current.disconnect();
      } catch {
        // ignore
      }
      scriptNodeRef.current = null;
    }
    if (streamSourceRef.current) {
      try {
        streamSourceRef.current.disconnect();
      } catch {
        // ignore
      }
      streamSourceRef.current = null;
    }
    if (liveWsRef.current) {
      try {
        if (liveWsRef.current.readyState === WebSocket.OPEN) {
          liveWsRef.current.send(JSON.stringify({ type: "stop" }));
        }
        liveWsRef.current.close();
      } catch {
        // ignore
      }
      liveWsRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setMicLevel(0);
    setLiveStatus("idle");
  };

  const applyTranscriptToCase = (newText: string, modeOverride?: "append" | "replace") => {
    const currentCase = latestCaseRef.current;
    const mode = modeOverride ?? latestInsertModeRef.current;
    setPreviousTranscript(currentCase.transcript);
    const nextTranscript =
      mode === "replace" || !currentCase.transcript.trim()
        ? newText.trim()
        : `${currentCase.transcript.trim()}\n\n${newText.trim()}`;
    const updated = {
      ...currentCase,
      transcript: nextTranscript,
      updatedAt: new Date().toISOString(),
    };
    onUpdateCase(updated);
    latestCaseRef.current = updated;
    return nextTranscript;
  };

  const runExtractFromText = async (transcriptText: string) => {
    const activeTpl = latestTemplateRef.current;
    if (!activeTpl || transcriptText.trim().length < 3) return;
    setIsExtracting(true);
    setPipelineStep(3);
    try {
      const resp = await fetch("/api/gemini/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transcript: transcriptText,
          currency: activeTpl.currency,
          uiLanguage: lang,
          fields: activeTpl.fields.map((f) => ({
            id: f.id,
            labelEn: f.labelEn,
            labelAm: f.labelAm,
            type: f.type,
            required: f.required,
            options: f.options,
            section: f.section,
          })),
        }),
      });
      const rawText = await resp.text();
      let data: {
        extractedFields?: Array<{
          fieldId: string;
          value: string;
          confidence: "high" | "medium" | "low";
          sourceQuote: string;
        }>;
        summary?: string;
        followUpQuestions?: string[];
        error?: string;
      } = {};
      try {
        data = JSON.parse(rawText);
      } catch {
        throw new Error(
          resp.ok ? "Invalid response from extraction service." : `Extraction error (${resp.status}).`
        );
      }
      if (!resp.ok) {
        throw new Error(data.error || "Extraction failed.");
      }

      const items: ExtractedSuggestion[] = (data.extractedFields ?? []).map((item) => ({
        fieldId: item.fieldId,
        value: String(item.value ?? ""),
        confidence:
          item.confidence === "high" || item.confidence === "medium" || item.confidence === "low"
            ? item.confidence
            : "medium",
        sourceQuote: item.sourceQuote || "",
        selected: true,
      }));
      setSuggestions(items);
      const curr = latestCaseRef.current;
      onUpdateCase({
        ...curr,
        transcript: transcriptText,
        lastTranscriptSummary: data.summary || curr.lastTranscriptSummary,
        followUpQuestions: Array.isArray(data.followUpQuestions)
          ? data.followUpQuestions
          : curr.followUpQuestions,
        updatedAt: new Date().toISOString(),
      });
      if (items.length === 0) {
        setAiNotice(t.transcription.emptyWarning);
      } else {
        setAiNotice(
          lang === "am"
            ? `${items.length} የቅጽ መረጃዎች ከውይይቱ ተለይተዋል! ከታች አረጋግጠው ወደ ቅጹ ያስገቡ።`
            : `Extracted ${items.length} fact-find field(s)! Review and apply below.`
        );
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "Failed to extract fields.");
    } finally {
      setIsExtracting(false);
      setPipelineStep(0);
    }
  };

  const runTranscribePayload = async (
    payload: {
      name: string;
      mimeType: string;
      base64: string;
    },
    options?: { mode?: "standard" | "accurate"; liveDraft?: string; forceReplace?: boolean }
  ) => {
    const mode = options?.mode ?? "standard";
    const liveDraft = options?.liveDraft?.trim() || "";
    setIsTranscribing(true);
    setPipelineStep(2);
    setAiError(null);
    setAiNotice(
      mode === "accurate"
        ? lang === "am"
          ? "ድምጹን በጥልቀት እንደገና በመስማት እና በማጥራት ላይ..."
          : "Re-transcribing audio in high-accuracy mode..."
        : lang === "am"
          ? "የመጨረሻውን የድምጽ ቅጂ በቀጥታ በመስማት ወደ ትክክለኛ አማርኛ ጽሑፍ በመቀየር ላይ..."
          : "Refining speech directly from audio into accurate text..."
    );
    try {
      const activeTpl = latestTemplateRef.current;
      const fieldHints = activeTpl
        ? activeTpl.fields.map((f) => (latestLangHintRef.current === "en" ? f.labelEn : f.labelAm))
        : [];
      const resp = await fetch("/api/gemini/transcribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          audioBase64: payload.base64,
          mimeType: payload.mimeType,
          fileName: payload.name,
          languageHint: latestLangHintRef.current,
          fieldHints,
          mode,
          liveDraft: liveDraft || undefined,
        }),
      });
      const rawText = await resp.text();
      let data: { transcript?: string; error?: string; engine?: string } = {};
      try {
        data = JSON.parse(rawText);
      } catch {
        throw new Error(
          resp.ok
            ? "Invalid server response while transcribing audio."
            : `Transcription server error (${resp.status}).`
        );
      }
      if (!resp.ok || !data.transcript) {
        throw new Error(data.error || "Transcription failed.");
      }

      const nextTranscript = applyTranscriptToCase(
        data.transcript,
        options?.forceReplace ? "replace" : undefined
      );
      setLiveFinalText("");
      setLiveInterimText("");
      liveFinalRef.current = "";
      liveInterimRef.current = "";
      setIsTranscribing(false);

      if (latestAutoExtractRef.current) {
        setAiNotice(
          lang === "am"
            ? "ድምጹ በትክክል ወደ ጽሑፍ ተቀይሯል! አሁን የቅጽ መረጃዎችን በመለየት ላይ..."
            : "Transcribed! Now extracting structured fact-find fields..."
        );
        await runExtractFromText(nextTranscript);
      } else {
        setPipelineStep(0);
        setAiNotice(
          lang === "am"
            ? "ድምጹ በተሳካ ሁኔታ ወደ ጽሑፍ ተቀይሯል! አሁን ከታች 'መረጃውን አውጥተህ ቅጹን ሙላ' የሚለውን ይጫኑ።"
            : "Audio transcribed successfully! Click 'Extract & Pre-populate Form' below."
        );
      }
    } catch (err) {
      setIsTranscribing(false);
      setPipelineStep(0);
      // Safety net: never lose what the user just spoke if live streaming captured text
      if (liveDraft) {
        const saved = applyTranscriptToCase(
          liveDraft,
          options?.forceReplace ? "replace" : undefined
        );
        setLiveFinalText("");
        setLiveInterimText("");
        liveFinalRef.current = "";
        liveInterimRef.current = "";
        setAiNotice(
          lang === "am"
            ? "የቀጥታ ጽሑፉ ተቀምጧል! የበለጠ ለማጥራት 'ድምጽ ወደ ጽሑፍ ቀይር' የሚለውን ይጫኑ።"
            : "Saved your live transcript. Click 'Transcribe Audio' anytime to refine it."
        );
        if (latestAutoExtractRef.current && saved.length >= 3) {
          await runExtractFromText(saved);
        }
        return;
      }
      setAiNotice(null);
      setAiError(err instanceof Error ? err.message : "Failed to transcribe audio.");
    }
  };

  // Start real-time microphone recording + live Gemini streaming transcription over WebSocket
  const handleStartRecording = async () => {
    setAiError(null);
    setAiNotice(null);
    setLiveFinalText("");
    setLiveInterimText("");
    liveFinalRef.current = "";
    liveInterimRef.current = "";

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("no_media_devices");
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });

      // Open real-time Gemini Live streaming WebSocket bridge
      setLiveStatus("connecting");
      let ws: WebSocket | null = null;
      try {
        const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
        const wsUrl = `${protocol}//${window.location.host}/ws/transcribe?lang=${latestLangHintRef.current}`;
        ws = new WebSocket(wsUrl);
        liveWsRef.current = ws;

        ws.onmessage = (event) => {
          try {
            const msg = JSON.parse(event.data) as {
              type?: "ready" | "interim" | "final" | "error";
              text?: string;
            };
            if (msg.type === "ready") {
              setLiveStatus("streaming");
            } else if (msg.type === "interim" && msg.text) {
              liveInterimRef.current = msg.text;
              setLiveInterimText(msg.text);
              setLiveStatus("streaming");
            } else if (msg.type === "final" && msg.text) {
              const combined = liveFinalRef.current
                ? `${liveFinalRef.current} ${msg.text.trim()}`
                : msg.text.trim();
              liveFinalRef.current = combined;
              liveInterimRef.current = "";
              setLiveFinalText(combined);
              setLiveInterimText("");
              setLiveStatus("streaming");
            } else if (msg.type === "error") {
              setLiveStatus("fallback");
            }
          } catch {
            // ignore malformed frame
          }
        };
        ws.onerror = () => {
          setLiveStatus("fallback");
        };
      } catch {
        setLiveStatus("fallback");
      }

      // Single AudioContext powering BOTH the live 16-bar meter AND real-time 16kHz PCM streaming
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          if (ctx.state === "suspended") {
            ctx.resume().catch(() => {});
          }
          const source = ctx.createMediaStreamSource(stream);
          streamSourceRef.current = source;

          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          const dataArr = new Uint8Array(analyser.frequencyBinCount);
          const tick = () => {
            analyser.getByteFrequencyData(dataArr);
            let sum = 0;
            for (let i = 0; i < dataArr.length; i++) sum += dataArr[i];
            const avg = sum / dataArr.length;
            setMicLevel(Math.min(1, avg / 55));
            analyserRafRef.current = requestAnimationFrame(tick);
          };
          tick();

          // Stream 16kHz mono Int16 PCM frames to Gemini Live WebSocket
          const processor = ctx.createScriptProcessor(4096, 1, 1);
          scriptNodeRef.current = processor;
          source.connect(processor);
          // Connect to a silent gain node so onaudioprocess fires without echoing mic to speakers
          const silentGain = ctx.createGain();
          silentGain.gain.value = 0;
          processor.connect(silentGain);
          silentGain.connect(ctx.destination);

          processor.onaudioprocess = (ev) => {
            const activeWs = liveWsRef.current;
            if (!activeWs || activeWs.readyState !== WebSocket.OPEN) return;
            const input = ev.inputBuffer.getChannelData(0);
            const pcmB64 = float32ToPcm16kBase64(input, ctx.sampleRate);
            activeWs.send(JSON.stringify({ audio: pcmB64 }));
          };
        }
      } catch {
        // Fallback to recorded-only mode if Web Audio fails
        setLiveStatus("fallback");
      }

      const preferredMime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
          ? "audio/webm"
          : MediaRecorder.isTypeSupported("audio/mp4")
            ? "audio/mp4"
            : "";
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        const capturedLiveDraft = [liveFinalRef.current, liveInterimRef.current]
          .filter(Boolean)
          .join(" ")
          .trim();

        stopLiveStreamResources();

        const rawMime = recorder.mimeType || preferredMime || "audio/webm";
        const rawBlob = new Blob(audioChunksRef.current, { type: rawMime });
        stream.getTracks().forEach((tr) => tr.stop());

        if (rawBlob.size < 200) {
          setAiError(
            lang === "am"
              ? "ምንም ድምጽ አልተቀዳም። እባክዎ ቢያንስ 2 ሰከንድ ተናግረው ያቁሙ።"
              : "No audio was captured. Please speak for at least 2 seconds before stopping."
          );
          return;
        }

        setPipelineStep(1);
        setAiNotice(
          lang === "am"
            ? "የተቀዳውን ድምጽ በማጥራት እና በማዘጋጀት ላይ..."
            : "Enhancing and normalizing recorded audio..."
        );
        const prepared = await prepareRecordedAudio(rawBlob, rawMime);
        const fileMeta = {
          name: `meeting-recording-${new Date().toISOString().slice(11, 19).replace(/:/g, "")}.${
            prepared.mimeType === "audio/wav" ? "wav" : rawMime.includes("mp4") ? "m4a" : "webm"
          }`,
          mimeType: prepared.mimeType,
          base64: prepared.base64,
          objectUrl: prepared.objectUrl,
          hasSound: prepared.hasSound,
          durationSec: prepared.durationSec,
          sizeKb: prepared.sizeKb,
          quality: prepared.quality,
        };
        if (audioFileUrlRef.current) URL.revokeObjectURL(audioFileUrlRef.current);
        audioFileUrlRef.current = prepared.objectUrl;
        setAudioFile(fileMeta);

        if (!prepared.hasSound) {
          setPipelineStep(0);
          setAiNotice(null);
          setAiError(
            lang === "am"
              ? "ማይክሮፎኑ ድምጽ አልሰማም (ዝምታ ነው የተቀዳው)። እባክዎ ማይክሮፎንዎ አለመዘጋቱን ያረጋግጡ ወይም የድምጽ ፋይል ይጫኑ።"
              : "The recording appears silent. Check your microphone input or upload an audio file instead."
          );
          return;
        }

        if (latestAutoRef.current) {
          await runTranscribePayload(fileMeta, { liveDraft: capturedLiveDraft });
        } else {
          if (capturedLiveDraft) {
            applyTranscriptToCase(capturedLiveDraft);
            setLiveFinalText("");
            setLiveInterimText("");
          }
          setPipelineStep(0);
          setAiNotice(
            lang === "am"
              ? "ድምጹ ተቀድቶ ተስተካክሏል። ወደ ጽሑፍ ለመቀየር 'ድምጽ ወደ ጽሑፍ ቀይር' የሚለውን ይጫኑ።"
              : "Recording enhanced & ready. Click 'Transcribe Audio' to convert speech to text."
          );
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setIsRecording(true);
      setRecordSeconds(0);
      timerRef.current = window.setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    } catch {
      stopLiveStreamResources();
      setAiError(
        lang === "am"
          ? "ማይክሮፎን መክፈት አልተቻለም። እባክዎ ለአሳሹ የማይክሮፎን ፈቃድ ይስጡ ወይም 'የድምጽ ፋይል ጫን' የሚለውን ይጠቀሙ።"
          : "Could not access microphone. Please grant microphone permission or upload an audio file instead."
      );
    }
  };

  const handleStopRecording = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    } else {
      stopLiveStreamResources();
    }
    setIsRecording(false);
  };

  const handleAudioUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 18 * 1024 * 1024) {
      setAiError(
        lang === "am"
          ? "የድምጽ ፋይሉ ከ18MB በላይ ነው። እባክዎ አጭር ፋይል ይጠቀሙ።"
          : "Audio file exceeds 18MB limit. Please upload a smaller clip."
      );
      return;
    }

    setAiError(null);
    setPipelineStep(1);
    setAiNotice(
      lang === "am"
        ? "የተጫነውን የድምጽ ፋይል በማጥራት እና በማዘጋጀት ላይ..."
        : "Analyzing and normalizing uploaded audio..."
    );

    const prepared = await prepareRecordedAudio(file, file.type || "");
    const fileMeta = {
      name: file.name,
      mimeType: prepared.mimeType,
      base64: prepared.base64,
      objectUrl: prepared.objectUrl,
      hasSound: prepared.hasSound,
      durationSec: prepared.durationSec,
      sizeKb: prepared.sizeKb,
      quality: prepared.quality,
    };
    if (audioFileUrlRef.current) URL.revokeObjectURL(audioFileUrlRef.current);
    audioFileUrlRef.current = prepared.objectUrl;
    setAudioFile(fileMeta);

    if (!prepared.hasSound) {
      setPipelineStep(0);
      setAiNotice(null);
      setAiError(
        lang === "am"
          ? "የተጫነው የድምጽ ፋይል ዝምታ ነው። እባክዎ ሌላ ግልጽ የድምጽ ፋይል ይምረጡ።"
          : "The uploaded audio appears silent. Please select a clearer recording."
      );
      return;
    }

    if (latestAutoRef.current) {
      await runTranscribePayload(fileMeta);
    } else {
      setPipelineStep(0);
      setAiNotice(
        lang === "am"
          ? "የድምጽ ፋይሉ ተዘጋጅቷል። ወደ ጽሑፍ ለመቀየር 'ድምጽ ወደ ጽሑፍ ቀይር' የሚለውን ይጫኑ።"
          : "Audio file ready. Click 'Transcribe Audio' to convert speech to text."
      );
    }
  };

  const handleTranscribeAudio = async (mode: "standard" | "accurate" = "standard") => {
    if (!audioFile) return;
    await runTranscribePayload(audioFile, {
      mode,
      forceReplace: mode === "accurate" && insertMode === "replace",
    });
  };

  const handleExtractFields = async () => {
    if (!template || selectedCase.transcript.trim().length < 3) return;
    setAiError(null);
    setAiNotice(
      lang === "am"
        ? "ከውይይቱ የቅጽ መረጃዎችን በመለየት ላይ..."
        : "Extracting structured fact-find fields..."
    );
    await runExtractFromText(selectedCase.transcript);
  };

  const handleUndoTranscript = () => {
    if (previousTranscript === null) return;
    const restored = {
      ...selectedCase,
      transcript: previousTranscript,
      updatedAt: new Date().toISOString(),
    };
    onUpdateCase(restored);
    latestCaseRef.current = restored;
    setPreviousTranscript(null);
    setAiNotice(
      lang === "am" ? "ያለፈው ጽሑፍ ተመልሷል።" : "Previous transcript restored."
    );
  };

  const handleClearTranscript = () => {
    if (!selectedCase.transcript.trim()) return;
    setPreviousTranscript(selectedCase.transcript);
    const cleared = {
      ...selectedCase,
      transcript: "",
      updatedAt: new Date().toISOString(),
    };
    onUpdateCase(cleared);
    latestCaseRef.current = cleared;
    setSuggestions([]);
  };

  const handleApplySuggestions = (openFactFind = false) => {
    const selected = suggestions.filter((s) => s.selected);
    if (selected.length === 0) return;
    const nextFactFind = { ...selectedCase.factFind };
    for (const item of selected) {
      nextFactFind[item.fieldId] = item.value;
    }
    onUpdateCase({
      ...selectedCase,
      factFind: nextFactFind,
      updatedAt: new Date().toISOString(),
    });
    setSuggestions([]);
    setAiNotice(
      lang === "am"
        ? `${selected.length} መረጃዎች በቅጹ ውስጥ በተሳካ ሁኔታ ተሞልተዋል።`
        : `Applied ${selected.length} extracted field(s) to the fact-find form.`
    );
    if (openFactFind) {
      onChangeTab("factFind");
    }
  };

  const handleGenerateLetter = async () => {
    if (!template) return;
    setIsGeneratingLetter(true);
    setLetterError(null);
    try {
      const factFindEntries = template.fields.map((f) => ({
        section: f.section,
        label: fieldLabel(f, genLang),
        value: selectedCase.factFind[f.id] || "",
        required: f.required,
      }));
      const missingFields = missing.missingRequired.map((f) => fieldLabel(f, genLang));

      const resp = await fetch("/api/gemini/generate-letter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          docType: genDocType,
          language: genLang,
          clientName: selectedCase.clientName,
          caseRef: selectedCase.caseRef,
          lenderName: template.lenderName,
          adviserName: genLang === "am" ? ADVISER_PROFILE.nameAm : ADVISER_PROFILE.nameEn,
          currency: template.currency,
          factFindEntries,
          missingFields,
          metrics: {
            ...metrics,
            ltvPct: metrics.ltvPct !== null ? `${metrics.ltvPct.toFixed(1)}%` : "Not calculated",
            ltiRatio: metrics.ltiRatio !== null ? `${metrics.ltiRatio.toFixed(2)}x` : "Not calculated",
            estimatedMonthlyPayment:
              metrics.estimatedMonthlyPayment !== null
                ? formatMoney(metrics.estimatedMonthlyPayment, metrics.currency)
                : "Not calculated",
          },
          transcriptExcerpt: selectedCase.transcript,
          customInstructions,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || "Failed to generate letter.");
      }

      const now = new Date().toISOString();
      const newDoc: DraftDocument = {
        id: `doc-${Date.now()}`,
        type: genDocType,
        language: genLang,
        title: data.title,
        content: data.content,
        status: "draft",
        createdAt: now,
        updatedAt: now,
      };
      onUpdateCase({
        ...selectedCase,
        documents: [newDoc, ...selectedCase.documents],
        updatedAt: now,
      });
      setActiveDocId(newDoc.id);
      setCustomInstructions("");
    } catch (err) {
      setLetterError(err instanceof Error ? err.message : "Failed to generate draft document.");
    } finally {
      setIsGeneratingLetter(false);
    }
  };

  const updateActiveDoc = (patch: Partial<DraftDocument>) => {
    if (!activeDoc) return;
    const now = new Date().toISOString();
    const docs = selectedCase.documents.map((d) =>
      d.id === activeDoc.id ? { ...d, ...patch, updatedAt: now } : d
    );
    onUpdateCase({ ...selectedCase, documents: docs, updatedAt: now });
  };

  const deleteDoc = (docId: string) => {
    const remaining = selectedCase.documents.filter((d) => d.id !== docId);
    onUpdateCase({ ...selectedCase, documents: remaining, updatedAt: new Date().toISOString() });
    setActiveDocId(remaining[0]?.id ?? null);
  };

  const handleCopy = async (doc: DraftDocument) => {
    try {
      await navigator.clipboard.writeText(doc.content);
      setCopiedId(doc.id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Clipboard blocked silently
    }
  };

  const formatTimer = (sec: number) => {
    const m = String(Math.floor(sec / 60)).padStart(2, "0");
    const s = String(sec % 60).padStart(2, "0");
    return `${m}:${s}`;
  };

  return (
    <div className="space-y-6">
      {/* Top Breadcrumb & Case Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <button
            onClick={onBack}
            className="mt-1 p-1.5 text-[#475569] hover:text-[#0F172A] hover:bg-white border border-transparent hover:border-[#E2E6ED] rounded-lg transition-colors shrink-0"
            aria-label={t.actions.back}
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-[#64748B] font-mono tabular-nums flex-wrap">
              <span>{selectedCase.caseRef}</span>
              <span aria-hidden="true">·</span>
              <select
                value={selectedCase.id}
                onChange={(e) => onSelectCase(e.target.value)}
                className="bg-transparent text-xs font-sans font-medium text-[#0F4C3A] hover:underline cursor-pointer"
                aria-label="Switch case"
              >
                {cases.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.clientName} ({c.caseRef})
                  </option>
                ))}
              </select>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-[#0F172A] truncate mt-0.5">
              {selectedCase.clientName}
            </h1>
          </div>
        </div>

        {/* Right Actions: Stage + Quick Export */}
        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={selectedCase.stage}
            onChange={(e) =>
              onUpdateCase({
                ...selectedCase,
                stage: e.target.value as CaseStage,
                updatedAt: new Date().toISOString(),
              })
            }
            aria-label={t.caseView.stageLabel}
            className="px-3 py-2 text-xs font-medium bg-white border border-[#E2E6ED] rounded-lg text-[#0F172A]"
          >
            {STAGE_ORDER.map((st) => (
              <option key={st} value={st}>
                {STAGE_LABELS[st][lang]}
              </option>
            ))}
          </select>
          <button
            onClick={() => onOpenPrintPreview()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-[#E2E6ED] hover:bg-slate-50 rounded-lg text-[#0F172A] whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            PDF
          </button>
          <button
            onClick={() => exportCasePackageToWord(selectedCase, template, lang)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-[#E2E6ED] hover:bg-slate-50 rounded-lg text-[#0F172A] whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Word
          </button>
          <button
            onClick={() => exportCaseToCsv(selectedCase, template, lang)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-[#E2E6ED] hover:bg-slate-50 rounded-lg text-[#0F172A] whitespace-nowrap"
          >
            CSV
          </button>
        </div>
      </div>

      {/* Live Calculated Loan Metrics Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-[#E2E6ED] rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-[#E2E6ED]">
        <div className="p-4">
          <div className="text-xs text-[#64748B]">{lang === "am" ? "የብድር መጠን" : "Loan Amount"}</div>
          <div className="mt-1 font-mono text-lg font-semibold text-[#0F172A] tabular-nums">
            {metrics.loanAmount > 0 ? formatMoney(metrics.loanAmount, metrics.currency) : "—"}
          </div>
          <div className="text-[11px] text-[#64748B] font-mono tabular-nums mt-0.5">
            {t.caseView.ltv}: {metrics.ltvPct !== null ? `${metrics.ltvPct.toFixed(1)}%` : "—"}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-[#64748B]">{t.caseView.totalIncome}</div>
          <div className="mt-1 font-mono text-lg font-semibold text-[#0F172A] tabular-nums">
            {metrics.totalIncome > 0 ? formatMoney(metrics.totalIncome, metrics.currency) : "—"}
          </div>
          <div className="text-[11px] text-[#64748B] font-mono tabular-nums mt-0.5">
            {t.caseView.lti}: {metrics.ltiRatio !== null ? `${metrics.ltiRatio.toFixed(2)}x` : "—"}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-[#64748B]">{t.caseView.estMonthly}</div>
          <div className="mt-1 font-mono text-lg font-semibold text-[#0F172A] tabular-nums">
            {metrics.estimatedMonthlyPayment !== null
              ? formatMoney(metrics.estimatedMonthlyPayment, metrics.currency)
              : "—"}
          </div>
          <div className="text-[11px] text-[#64748B] font-mono tabular-nums mt-0.5">
            {metrics.termYears} {lang === "am" ? "ዓመት" : "yrs"}
            {metrics.interestRate > 0 ? ` · ${metrics.interestRate}%` : ""}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-[#64748B]">{t.dashboard.colReadiness}</div>
          <div
            className={`mt-1 font-mono text-lg font-semibold tabular-nums ${
              missing.readinessPct === 100
                ? "text-emerald-700"
                : missing.readinessPct >= 60
                  ? "text-amber-700"
                  : "text-red-700"
            }`}
          >
            {missing.readinessPct}% ({missing.completedRequired}/{missing.totalRequired})
          </div>
          <div className="text-[11px] text-[#64748B] mt-0.5">
            {missing.missingRequired.length > 0
              ? `${missing.missingRequired.length} ${lang === "am" ? "ወሳኝ መረጃ ጎድሏል" : "required missing"}`
              : t.dashboard.completeLabel}
          </div>
        </div>
      </div>

      {/* Workspace Tabs */}
      <div className="border-b border-[#E2E6ED] flex items-center gap-6 overflow-x-auto">
        {(
          [
            { id: "overview", label: t.caseTabs.overview },
            {
              id: "factFind",
              label: `${t.caseTabs.factFind}${
                missing.missingRequired.length > 0 ? ` (${missing.missingRequired.length})` : ""
              }`,
            },
            { id: "transcription", label: t.caseTabs.transcription },
            {
              id: "letters",
              label: `${t.caseTabs.letters}${
                selectedCase.documents.length > 0 ? ` (${selectedCase.documents.length})` : ""
              }`,
            },
          ] as { id: CaseTab; label: string }[]
        ).map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => onChangeTab(tab.id)}
              className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? "border-[#0F4C3A] text-[#0F4C3A]"
                  : "border-transparent text-[#64748B] hover:text-[#0F172A]"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: OVERVIEW */}
      {activeTab === "overview" && (
        <div className="space-y-6">
          {/* Missing Information Banner */}
          {missing.missingRequired.length > 0 ? (
            <div className="p-5 bg-amber-50/80 border border-amber-200 rounded-xl flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm font-semibold text-amber-900">
                    {t.caseView.missingBannerTitle} ({missing.missingRequired.length})
                  </h3>
                  <p className="text-xs text-amber-800 mt-1 max-w-2xl leading-relaxed">
                    {t.caseView.missingBannerBody}
                  </p>
                  <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-xs font-medium text-amber-950">
                    {missing.missingRequired.map((f) => (
                      <span key={f.id}>• {fieldLabel(f, lang)}</span>
                    ))}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => onChangeTab("transcription")}
                  className="px-3 py-1.5 text-xs font-medium bg-white border border-amber-300 text-amber-900 rounded-lg hover:bg-amber-100/60 whitespace-nowrap"
                >
                  {t.caseTabs.transcription}
                </button>
                <button
                  onClick={() => onChangeTab("factFind")}
                  className="px-3 py-1.5 text-xs font-medium bg-amber-800 text-white rounded-lg hover:bg-amber-900 whitespace-nowrap"
                >
                  {t.caseView.jumpToFactFind}
                </button>
              </div>
            </div>
          ) : (
            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between gap-4">
              <div className="flex items-center gap-2.5 text-sm font-medium text-emerald-900">
                <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
                {t.caseView.allCompleteBanner}
              </div>
              <button
                onClick={() => onChangeTab("letters")}
                className="px-3 py-1.5 text-xs font-medium bg-[#0F4C3A] text-white rounded-lg hover:bg-[#0B3A2C] whitespace-nowrap"
              >
                {t.letters.generateBtn}
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            {/* Client & Template Details */}
            <section className="bg-white border border-[#E2E6ED] rounded-xl p-5 space-y-4">
              <h2 className="text-sm font-semibold text-[#0F172A]">{t.caseView.clientInfo}</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-[#64748B] mb-1">
                    {lang === "am" ? "ስልክ" : "Phone"}
                  </label>
                  <input
                    type="tel"
                    value={selectedCase.phone}
                    onChange={(e) => onUpdateCase({ ...selectedCase, phone: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-[#E2E6ED] rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#64748B] mb-1">
                    {lang === "am" ? "ኢሜይል" : "Email"}
                  </label>
                  <input
                    type="email"
                    value={selectedCase.email}
                    onChange={(e) => onUpdateCase({ ...selectedCase, email: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-[#E2E6ED] rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs text-[#64748B] mb-1">
                    {t.caseView.templateLabel}
                  </label>
                  <select
                    value={selectedCase.templateId}
                    onChange={(e) =>
                      onUpdateCase({
                        ...selectedCase,
                        templateId: e.target.value,
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-[#E2E6ED] rounded-lg bg-white"
                  >
                    {templates.map((tpl) => (
                      <option key={tpl.id} value={tpl.id}>
                        {templateName(tpl, lang)} ({tpl.currency})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs text-[#64748B] mb-1">
                    {t.caseView.notesLabel}
                  </label>
                  <textarea
                    rows={3}
                    value={selectedCase.notes}
                    onChange={(e) => onUpdateCase({ ...selectedCase, notes: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-[#E2E6ED] rounded-lg"
                  />
                </div>
              </div>
              <div className="pt-2 border-t border-[#E2E6ED] flex justify-end">
                <button
                  onClick={() => {
                    onDeleteCase(selectedCase.id);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 hover:underline"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {lang === "am" ? "ፋይሉን ሰርዝ" : "Delete Case"}
                </button>
              </div>
            </section>

            {/* Linked Case Tasks */}
            <section className="bg-white border border-[#E2E6ED] rounded-xl p-5 space-y-4">
              <h2 className="text-sm font-semibold text-[#0F172A]">
                {t.nav.tasks} ({caseTasks.filter((tk) => !tk.completed).length})
              </h2>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={quickTaskTitle}
                  onChange={(e) => setQuickTaskTitle(e.target.value)}
                  placeholder={t.tasks.newTaskPlaceholder}
                  className="flex-1 px-3 py-2 text-sm border border-[#E2E6ED] rounded-lg"
                />
                <input
                  type="date"
                  value={quickTaskDue}
                  onChange={(e) => setQuickTaskDue(e.target.value)}
                  className="px-2 py-2 text-xs font-mono border border-[#E2E6ED] rounded-lg hidden sm:block"
                />
                <button
                  onClick={() => {
                    if (!quickTaskTitle.trim()) return;
                    onAddTask(selectedCase.id, quickTaskTitle.trim(), quickTaskDue, "medium");
                    setQuickTaskTitle("");
                  }}
                  className="px-3.5 py-2 text-xs font-medium bg-[#0F4C3A] text-white rounded-lg hover:bg-[#0B3A2C] whitespace-nowrap"
                >
                  {t.actions.addTask}
                </button>
              </div>
              <div className="divide-y divide-[#E2E6ED]">
                {caseTasks.length === 0 ? (
                  <p className="text-xs text-[#64748B] py-4 text-center">{t.dashboard.noTasks}</p>
                ) : (
                  caseTasks.map((tk) => (
                    <div key={tk.id} className="py-2.5 flex items-start gap-2.5">
                      <button
                        onClick={() => onToggleTask(tk.id)}
                        className="mt-0.5 text-slate-400 hover:text-[#0F4C3A]"
                      >
                        {tk.completed ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        ) : (
                          <Circle className="w-4 h-4" />
                        )}
                      </button>
                      <div className="min-w-0 flex-1">
                        <div
                          className={`text-sm ${
                            tk.completed ? "line-through text-slate-400" : "text-[#0F172A]"
                          }`}
                        >
                          {lang === "am" ? tk.titleAm || tk.titleEn : tk.titleEn || tk.titleAm}
                        </div>
                        <div className="text-[11px] font-mono text-[#64748B] tabular-nums">
                          {tk.dueDate}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* TAB 2: FACT-FIND FORM */}
      {activeTab === "factFind" && template && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E2E6ED] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-sm font-semibold text-[#0F172A]">
                {templateName(template, lang)}
              </div>
              <div className="text-xs text-[#64748B] mt-0.5">
                {missing.completedAll}/{missing.totalAll}{" "}
                {lang === "am" ? "ጠቅላላ ጥያቄዎች ተሞልተዋል" : "total questions completed"} ·{" "}
                {missing.missingRequired.length}{" "}
                {lang === "am" ? "ወሳኝ መረጃ ይጎድላል" : "required fields missing"}
              </div>
            </div>
            <button
              onClick={() => onChangeTab("transcription")}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#EBF3F0] text-[#0F4C3A] hover:bg-[#dcebe5] rounded-lg whitespace-nowrap self-start sm:self-auto"
            >
              <Mic className="w-3.5 h-3.5" />
              {lang === "am" ? "በAI ከስብሰባ ድምጽ ሙላ" : "Pre-populate via AI Transcript"}
            </button>
          </div>

          {groupedFields.map((group) => (
            <section
              key={group.section}
              className="bg-white border border-[#E2E6ED] rounded-xl p-5 sm:p-6 space-y-5"
            >
              <h2 className="text-[15px] font-semibold text-[#0F172A] border-b border-[#E2E6ED] pb-2.5">
                {group.section}
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {group.fields.map((field) => {
                  const val = selectedCase.factFind[field.id] ?? "";
                  const isMissing = field.required && isFieldEmpty(val);
                  return (
                    <div
                      key={field.id}
                      className={field.type === "textarea" ? "md:col-span-2" : ""}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label className="text-[13px] font-medium text-[#0F172A]">
                          {fieldLabel(field, lang)}
                          {field.required && <span className="text-red-600 ml-1">*</span>}
                        </label>
                        {field.required && (
                          <span
                            className={`text-[11px] font-medium ${
                              isMissing ? "text-amber-700" : "text-emerald-700"
                            }`}
                          >
                            {isMissing ? t.caseView.requiredBadge : "✓"}
                          </span>
                        )}
                      </div>

                      {field.type === "select" ? (
                        <select
                          value={val}
                          onChange={(e) => updateFactField(field.id, e.target.value)}
                          className={`w-full px-3 py-2 text-sm border rounded-lg bg-white ${
                            isMissing ? "border-amber-400 bg-amber-50/30" : "border-[#E2E6ED]"
                          }`}
                        >
                          <option value="">{t.caseView.selectPlaceholder}</option>
                          {(field.options ?? []).map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      ) : field.type === "boolean" ? (
                        <div className="grid grid-cols-2 gap-2">
                          {[
                            { v: "true", label: t.caseView.yes },
                            { v: "false", label: t.caseView.no },
                          ].map((opt) => (
                            <button
                              key={opt.v}
                              type="button"
                              onClick={() => updateFactField(field.id, opt.v)}
                              className={`py-2 px-3 text-sm font-medium border rounded-lg transition-colors ${
                                val === opt.v
                                  ? "bg-[#0F4C3A] text-white border-[#0F4C3A]"
                                  : isMissing
                                    ? "border-amber-300 bg-amber-50/30 text-[#0F172A] hover:bg-amber-50"
                                    : "border-[#E2E6ED] bg-white text-[#475569] hover:bg-slate-50"
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      ) : field.type === "textarea" ? (
                        <textarea
                          rows={3}
                          value={val}
                          onChange={(e) => updateFactField(field.id, e.target.value)}
                          className={`w-full px-3 py-2 text-sm border rounded-lg ${
                            isMissing ? "border-amber-400 bg-amber-50/30" : "border-[#E2E6ED]"
                          }`}
                        />
                      ) : (
                        <input
                          type={
                            field.type === "date"
                              ? "date"
                              : field.type === "number" || field.type === "currency"
                                ? "number"
                                : "text"
                          }
                          step={field.type === "number" ? "any" : undefined}
                          value={val}
                          onChange={(e) => updateFactField(field.id, e.target.value)}
                          className={`w-full px-3 py-2 text-sm border rounded-lg ${
                            field.type === "currency" || field.type === "number" || field.type === "date"
                              ? "font-mono tabular-nums"
                              : ""
                          } ${isMissing ? "border-amber-400 bg-amber-50/30" : "border-[#E2E6ED]"}`}
                        />
                      )}

                      {isMissing && (
                        <p className="mt-1 text-[11px] text-amber-800">
                          {t.caseView.missingInline}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* TAB 3: AI MEETING TRANSCRIPTION & PRE-POPULATION */}
      {activeTab === "transcription" && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E2E6ED] rounded-xl p-5 sm:p-6 space-y-5">
            <div>
              <h2 className="text-[17px] font-semibold text-[#0F172A]">{t.transcription.title}</h2>
              <p className="text-sm text-[#475569] mt-1 leading-relaxed">{t.transcription.subtitle}</p>
            </div>

            {/* Audio Recording & File Upload Bar */}
            <div className="p-4 bg-slate-50 border border-[#E2E6ED] rounded-xl space-y-3">
              <div className="flex flex-col md:flex-row md:items-center gap-3">
                {!isRecording ? (
                  <button
                    onClick={handleStartRecording}
                    disabled={isTranscribing}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#0F4C3A] hover:bg-[#0B3A2C] disabled:opacity-60 text-white text-sm font-medium rounded-lg whitespace-nowrap"
                  >
                    <Mic className="w-4 h-4" />
                    {t.transcription.recordStart}
                  </button>
                ) : (
                  <button
                    onClick={handleStopRecording}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-red-600 hover:bg-red-700 text-white text-sm font-medium rounded-lg whitespace-nowrap"
                  >
                    <Square className="w-4 h-4" />
                    {t.transcription.recordStop} ({formatTimer(recordSeconds)})
                  </button>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="audio/*,.mp3,.wav,.m4a,.webm,.ogg,.aac"
                  onChange={handleAudioUpload}
                  className="hidden"
                />
                <button
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isTranscribing}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-white border border-[#E2E6ED] hover:bg-slate-100 disabled:opacity-60 text-[#0F172A] text-sm font-medium rounded-lg whitespace-nowrap"
                >
                  <Upload className="w-4 h-4" />
                  {t.transcription.uploadAudio}
                </button>

                <select
                  value={transcribeLangHint}
                  onChange={(e) => setTranscribeLangHint(e.target.value as "auto" | "am" | "en")}
                  className="px-3 py-2.5 text-sm bg-white border border-[#E2E6ED] rounded-lg"
                  aria-label="Audio language"
                >
                  <option value="am">አማርኛ (Amharic)</option>
                  <option value="en">English</option>
                  <option value="auto">{lang === "am" ? "ሁለቱም (Auto)" : "Auto / Mixed"}</option>
                </select>

                <label className="inline-flex items-center gap-2 text-xs text-[#475569] md:ml-auto cursor-pointer select-none whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={autoTranscribe}
                    onChange={(e) => setAutoTranscribe(e.target.checked)}
                    className="accent-[#0F4C3A]"
                  />
                  {lang === "am" ? "በራስ-ሰር ገልብጥ" : "Auto-transcribe"}
                </label>

                <label className="inline-flex items-center gap-2 text-xs text-[#475569] cursor-pointer select-none whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={autoExtract}
                    onChange={(e) => setAutoExtract(e.target.checked)}
                    className="accent-[#0F4C3A]"
                  />
                  {lang === "am" ? "ቅጹንም በራስ-ሰር ለይ" : "Auto-extract fields"}
                </label>
              </div>

              {/* Live Microphone Audio Level Meter & Real-Time Streaming Amharic Transcript */}
              {isRecording && (
                <div className="space-y-3 pt-1">
                  <div className="flex items-center gap-3 flex-wrap">
                    <span className="text-xs font-medium text-red-700 whitespace-nowrap font-mono tabular-nums">
                      {t.transcription.recording} {formatTimer(recordSeconds)}
                    </span>
                    <div className="flex items-end gap-1 h-5 flex-1 min-w-[120px] max-w-xs" aria-label="Microphone level">
                      {Array.from({ length: 16 }).map((_, idx) => {
                        const threshold = (idx + 1) / 16;
                        const lit = micLevel >= threshold * 0.7;
                        return (
                          <div
                            key={idx}
                            className={`flex-1 rounded-sm transition-all duration-75 ${
                              lit
                                ? idx > 12
                                  ? "bg-red-500"
                                  : "bg-[#0F4C3A]"
                                : "bg-slate-200"
                            }`}
                            style={{ height: `${30 + (idx % 3) * 20 + (lit ? 30 : 0)}%` }}
                          />
                        );
                      })}
                    </div>
                    <span className="text-[11px] font-medium text-[#475569] truncate">
                      {liveStatus === "streaming"
                        ? lang === "am"
                          ? "ቀጥታ ጽሑፍ ገቢር ነው"
                          : "Live streaming active"
                        : liveStatus === "connecting"
                          ? lang === "am"
                            ? "ከቀጥታ AI ጋር በመገናኘት ላይ..."
                            : "Connecting live AI..."
                          : micLevel > 0.03
                            ? lang === "am"
                              ? "ድምጽዎ እየተቀዳ ነው"
                              : "Capturing audio"
                            : lang === "am"
                              ? "ወደ ማይክሮፎኑ ይናገሩ..."
                              : "Speak into microphone..."}
                    </span>
                  </div>

                  {/* Live Gemini Streaming Output Box */}
                  <div className="p-3.5 bg-white border border-[#0F4C3A]/30 rounded-lg min-h-[68px] flex flex-col justify-center">
                    {liveFinalText || liveInterimText ? (
                      <p className="text-sm leading-relaxed text-[#0F172A]">
                        <span>{liveFinalText}</span>
                        {liveInterimText && (
                          <span className="text-[#0F4C3A]/80">
                            {liveFinalText ? " " : ""}
                            {liveInterimText}
                          </span>
                        )}
                      </p>
                    ) : (
                      <p className="text-xs text-[#64748B]">
                        {lang === "am"
                          ? "አሁን ይናገሩ — የተናገሩት ቃል በቀጥታ እዚህ እየታየ ሲያቆሙ በጥራት ይጠራል..."
                          : "Start speaking — words stream live here and refine automatically when you stop."}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* Append vs Replace Control */}
              <div className="flex items-center justify-between gap-3 flex-wrap pt-1 border-t border-[#E2E6ED]/70">
                <div className="inline-flex items-center gap-1 bg-white border border-[#E2E6ED] rounded-lg p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setInsertMode("append")}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                      insertMode === "append"
                        ? "bg-[#0F4C3A] text-white"
                        : "text-[#475569] hover:text-[#0F172A]"
                    }`}
                  >
                    {lang === "am" ? "ወደ ነባሩ ጨምር" : "Append"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setInsertMode("replace")}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                      insertMode === "replace"
                        ? "bg-[#0F4C3A] text-white"
                        : "text-[#475569] hover:text-[#0F172A]"
                    }`}
                  >
                    {lang === "am" ? "ነባሩን ተካ" : "Replace"}
                  </button>
                </div>
                <span className="text-[11px] text-[#64748B]">
                  {lang === "am"
                    ? "በቀጥታ AI ድምጽ መቀየሪያ · አማርኛ እና እንግሊዝኛ"
                    : "Real-time AI streaming + audio-grounded refinement"}
                </span>
              </div>
            </div>

            {/* 3-Step Live Processing Strip */}
            {pipelineStep > 0 && (
              <div className="grid grid-cols-3 gap-2 text-xs">
                {[
                  { step: 1, label: lang === "am" ? "1. ድምጽ ማጥራት" : "1. Enhancing audio" },
                  { step: 2, label: lang === "am" ? "2. ወደ ጽሑፍ መቀየር" : "2. Transcribing" },
                  { step: 3, label: lang === "am" ? "3. መረጃ መለየት" : "3. Extracting fields" },
                ].map((item) => {
                  const done = pipelineStep > item.step;
                  const active = pipelineStep === item.step;
                  return (
                    <div
                      key={item.step}
                      className={`px-3 py-2 rounded-lg border flex items-center gap-2 font-medium ${
                        done
                          ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                          : active
                            ? "bg-[#EBF3F0] border-[#0F4C3A]/40 text-[#0F4C3A]"
                            : "bg-slate-50 border-[#E2E6ED] text-slate-400"
                      }`}
                    >
                      {active ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      ) : done ? (
                        <Check className="w-3.5 h-3.5 shrink-0" />
                      ) : null}
                      <span className="truncate">{item.label}</span>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Immediate Status / Error Banner directly below Record Bar */}
            {aiError && (
              <div className="p-3.5 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-red-700" />
                <span>{aiError}</span>
              </div>
            )}
            {aiNotice && (
              <div
                className={`p-3.5 text-sm rounded-lg border flex items-center gap-2.5 ${
                  isTranscribing || isExtracting
                    ? "bg-[#EBF3F0] border-[#0F4C3A]/30 text-[#0F4C3A]"
                    : "bg-emerald-50 border-emerald-200 text-emerald-900"
                }`}
              >
                {isTranscribing || isExtracting ? (
                  <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
                )}
                <span>{aiNotice}</span>
              </div>
            )}

            {/* Uploaded / Recorded Audio Ready Card with Quality Readout, Deep Mode & Playback */}
            {audioFile && (
              <div className="p-4 border border-[#E2E6ED] rounded-xl space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <FileAudio className="w-5 h-5 text-[#0F4C3A] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[#0F172A] truncate">
                        {audioFile.name}
                      </div>
                      <div className="text-xs text-[#64748B] font-mono tabular-nums flex items-center gap-2 flex-wrap">
                        <span>{audioFile.mimeType || "audio"}</span>
                        {audioFile.durationSec ? (
                          <>
                            <span>·</span>
                            <span>{audioFile.durationSec.toFixed(1)}s</span>
                          </>
                        ) : null}
                        {audioFile.sizeKb ? (
                          <>
                            <span>·</span>
                            <span>{audioFile.sizeKb} KB</span>
                          </>
                        ) : null}
                        {audioFile.quality && (
                          <>
                            <span>·</span>
                            <span
                              className={
                                audioFile.quality === "good"
                                  ? "text-emerald-700 font-sans font-medium"
                                  : audioFile.quality === "quiet"
                                    ? "text-amber-700 font-sans font-medium"
                                    : "text-red-700 font-sans font-medium"
                              }
                            >
                              {audioFile.quality === "good"
                                ? lang === "am"
                                  ? "ጥሩ ድምፅ"
                                  : "Good audio"
                                : audioFile.quality === "quiet"
                                  ? lang === "am"
                                    ? "ዝቅተኛ ድምፅ (ተሻሽሏል)"
                                    : "Quiet (boosted)"
                                  : lang === "am"
                                    ? "ዝምታ"
                                    : "Silent"}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <button
                      onClick={() => handleTranscribeAudio("standard")}
                      disabled={isTranscribing || isExtracting}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0F4C3A] hover:bg-[#0B3A2C] disabled:opacity-60 text-white text-xs font-medium rounded-lg whitespace-nowrap"
                    >
                      {isTranscribing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      {isTranscribing ? t.transcription.transcribing : t.transcription.transcribeBtn}
                    </button>
                    <button
                      onClick={() => handleTranscribeAudio("accurate")}
                      disabled={isTranscribing || isExtracting}
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-[#E2E6ED] hover:bg-slate-50 disabled:opacity-60 text-[#0F172A] text-xs font-medium rounded-lg whitespace-nowrap"
                      title={
                        lang === "am"
                          ? "ጫጫታ ላለው ወይም ከባድ ድምጽ በጥልቀት እንደገና መተንተን"
                          : "Re-run with deeper model for noisy or tricky recordings"
                      }
                    >
                      {lang === "am" ? "በጥልቀት አጥራ" : "Deep Re-transcribe"}
                    </button>
                    <button
                      onClick={() => {
                        if (audioFileUrlRef.current) {
                          URL.revokeObjectURL(audioFileUrlRef.current);
                          audioFileUrlRef.current = null;
                        }
                        setAudioFile(null);
                      }}
                      className="p-2 text-slate-400 hover:text-red-600 rounded-lg"
                      aria-label={t.actions.delete}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                {audioFile.objectUrl && (
                  <audio controls src={audioFile.objectUrl} className="w-full h-9" />
                )}
              </div>
            )}

            {/* Transcript Textarea */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <label className="text-sm font-medium text-[#0F172A]">
                  {t.transcription.transcriptLabel}
                </label>
                <div className="flex items-center gap-3 flex-wrap">
                  {previousTranscript !== null && (
                    <button
                      type="button"
                      onClick={handleUndoTranscript}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#475569] hover:text-[#0F172A] whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      {lang === "am" ? "ቀድሞውን መልስ" : "Undo"}
                    </button>
                  )}
                  {selectedCase.transcript.trim() && (
                    <button
                      type="button"
                      onClick={handleClearTranscript}
                      className="text-xs font-medium text-red-700 hover:underline whitespace-nowrap"
                    >
                      {lang === "am" ? "ጽሑፉን አጽዳ" : "Clear"}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setPreviousTranscript(selectedCase.transcript);
                      onUpdateCase({
                        ...selectedCase,
                        transcript: SAMPLE_TRANSCRIPTS[lang],
                        updatedAt: new Date().toISOString(),
                      });
                    }}
                    className="text-xs font-medium text-[#0F4C3A] hover:underline whitespace-nowrap"
                  >
                    {t.transcription.loadSample}
                  </button>
                </div>
              </div>
              <textarea
                rows={7}
                value={selectedCase.transcript}
                onChange={(e) =>
                  onUpdateCase({
                    ...selectedCase,
                    transcript: e.target.value,
                    updatedAt: new Date().toISOString(),
                  })
                }
                placeholder={t.transcription.transcriptPlaceholder}
                className="w-full px-4 py-3 text-sm leading-relaxed border border-[#E2E6ED] rounded-xl"
              />
              <div className="flex items-center justify-between gap-3 pt-1 flex-wrap">
                <span className="text-xs text-[#64748B]">{t.transcription.audioHint}</span>
                <button
                  onClick={handleExtractFields}
                  disabled={isExtracting || selectedCase.transcript.trim().length < 3}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0F4C3A] hover:bg-[#0B3A2C] disabled:opacity-50 text-white text-sm font-medium rounded-lg whitespace-nowrap"
                >
                  {isExtracting && <Loader2 className="w-4 h-4 animate-spin" />}
                  {isExtracting ? t.transcription.extracting : t.transcription.extractBtn}
                </button>
              </div>
            </div>
          </div>

          {/* Review Extracted Suggestions */}
          {suggestions.length > 0 && template && (
            <section className="bg-white border border-[#0F4C3A]/30 rounded-xl overflow-hidden">
              <div className="px-5 py-4 bg-[#EBF3F0]/60 border-b border-[#E2E6ED] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h3 className="text-sm font-semibold text-[#0F172A]">
                  {t.transcription.reviewTitle} ({suggestions.filter((s) => s.selected).length}/
                  {suggestions.length})
                </h3>
                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  <button
                    onClick={() => setSuggestions([])}
                    className="px-3 py-1.5 text-xs font-medium text-[#475569] hover:bg-white rounded-lg"
                  >
                    {t.transcription.clearReview}
                  </button>
                  <button
                    onClick={() => handleApplySuggestions(false)}
                    className="px-3.5 py-1.5 text-xs font-medium bg-white border border-[#0F4C3A] text-[#0F4C3A] hover:bg-[#EBF3F0] rounded-lg whitespace-nowrap"
                  >
                    {t.transcription.applySelected}
                  </button>
                  <button
                    onClick={() => handleApplySuggestions(true)}
                    className="px-4 py-1.5 text-xs font-medium bg-[#0F4C3A] hover:bg-[#0B3A2C] text-white rounded-lg whitespace-nowrap"
                  >
                    {lang === "am" ? "አስገባና ቅጹን ክፈት" : "Apply & Open Fact-Find"}
                  </button>
                </div>
              </div>
              <div className="divide-y divide-[#E2E6ED]">
                {suggestions.map((s) => {
                  const field = template.fields.find((f) => f.id === s.fieldId);
                  if (!field) return null;
                  const existing = selectedCase.factFind[s.fieldId];
                  const confLabel =
                    s.confidence === "high"
                      ? t.transcription.confidenceHigh
                      : s.confidence === "low"
                        ? t.transcription.confidenceLow
                        : t.transcription.confidenceMedium;
                  return (
                    <label
                      key={s.fieldId}
                      className="flex items-start gap-3 px-5 py-4 hover:bg-slate-50 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={s.selected}
                        onChange={() =>
                          setSuggestions((prev) =>
                            prev.map((item) =>
                              item.fieldId === s.fieldId
                                ? { ...item, selected: !item.selected }
                                : item
                            )
                          )
                        }
                        className="mt-1 accent-[#0F4C3A]"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="text-sm font-semibold text-[#0F172A]">
                            {fieldLabel(field, lang)}
                          </span>
                          <span
                            className={`text-xs font-medium ${
                              s.confidence === "high"
                                ? "text-emerald-700"
                                : s.confidence === "low"
                                  ? "text-amber-700"
                                  : "text-sky-700"
                            }`}
                          >
                            {confLabel}
                          </span>
                        </div>
                        <div className="text-sm font-mono tabular-nums text-[#0F4C3A] font-medium">
                          {formatFieldValue(field, s.value, template.currency, lang)}
                          {existing && existing !== s.value && (
                            <span className="ml-2 text-xs text-[#64748B] font-normal">
                              ({t.transcription.currentValue}:{" "}
                              {formatFieldValue(field, existing, template.currency, lang)})
                            </span>
                          )}
                        </div>
                        {s.sourceQuote && (
                          <p className="text-xs text-[#64748B] italic">“{s.sourceQuote}”</p>
                        )}
                      </div>
                    </label>
                  );
                })}
              </div>
            </section>
          )}

          {/* Call Summary & Follow-Up Questions */}
          {(selectedCase.lastTranscriptSummary ||
            (selectedCase.followUpQuestions && selectedCase.followUpQuestions.length > 0)) && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {selectedCase.lastTranscriptSummary && (
                <section className="bg-white border border-[#E2E6ED] rounded-xl p-5">
                  <h3 className="text-sm font-semibold text-[#0F172A] mb-2">
                    {t.transcription.summaryHeading}
                  </h3>
                  <p className="text-sm text-[#475569] leading-relaxed">
                    {selectedCase.lastTranscriptSummary}
                  </p>
                </section>
              )}
              {selectedCase.followUpQuestions && selectedCase.followUpQuestions.length > 0 && (
                <section className="bg-white border border-[#E2E6ED] rounded-xl p-5">
                  <h3 className="text-sm font-semibold text-[#0F172A] mb-2">
                    {t.transcription.followUpHeading}
                  </h3>
                  <ul className="space-y-1.5 text-sm text-[#475569] list-disc list-inside">
                    {selectedCase.followUpQuestions.map((q, idx) => (
                      <li key={idx}>{q}</li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: AI DRAFT LETTERS & COMPLIANCE NOTES */}
      {activeTab === "letters" && (
        <div className="space-y-6">
          {/* Generator Card */}
          <section className="bg-white border border-[#E2E6ED] rounded-xl p-5 sm:p-6 space-y-4">
            <div>
              <h2 className="text-[17px] font-semibold text-[#0F172A]">{t.letters.title}</h2>
              <p className="text-sm text-[#475569] mt-1">{t.letters.subtitle}</p>
            </div>

            {missing.missingRequired.length > 0 && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                {t.letters.missingWarningNote}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1.5">
                  {lang === "am" ? "የሰነድ ዓይነት" : "Document Type"}
                </label>
                <div className="grid grid-cols-1 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setGenDocType("recommendation")}
                    className={`py-2 px-3 text-xs font-medium border rounded-lg text-left transition-colors ${
                      genDocType === "recommendation"
                        ? "bg-[#EBF3F0] border-[#0F4C3A] text-[#0F4C3A]"
                        : "border-[#E2E6ED] text-[#475569] hover:bg-slate-50"
                    }`}
                  >
                    {t.letters.docTypeRec}
                  </button>
                  <button
                    type="button"
                    onClick={() => setGenDocType("compliance")}
                    className={`py-2 px-3 text-xs font-medium border rounded-lg text-left transition-colors ${
                      genDocType === "compliance"
                        ? "bg-[#EBF3F0] border-[#0F4C3A] text-[#0F4C3A]"
                        : "border-[#E2E6ED] text-[#475569] hover:bg-slate-50"
                    }`}
                  >
                    {t.letters.docTypeComp}
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1.5">
                  {t.letters.genLangLabel}
                </label>
                <select
                  value={genLang}
                  onChange={(e) => setGenLang(e.target.value as Language)}
                  className="w-full px-3 py-2 text-sm border border-[#E2E6ED] rounded-lg bg-white"
                >
                  <option value="am">አማርኛ (Amharic)</option>
                  <option value="en">English</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1.5">
                  {t.letters.customInstrLabel}
                </label>
                <input
                  type="text"
                  value={customInstructions}
                  onChange={(e) => setCustomInstructions(e.target.value)}
                  placeholder={t.letters.customInstrPlaceholder}
                  className="w-full px-3 py-2 text-sm border border-[#E2E6ED] rounded-lg"
                />
              </div>
            </div>

            {letterError && (
              <div className="p-3 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg">
                {letterError}
              </div>
            )}

            <div className="flex justify-end">
              <button
                onClick={handleGenerateLetter}
                disabled={isGeneratingLetter}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0F4C3A] hover:bg-[#0B3A2C] disabled:opacity-60 text-white text-sm font-medium rounded-lg whitespace-nowrap"
              >
                {isGeneratingLetter && <Loader2 className="w-4 h-4 animate-spin" />}
                {isGeneratingLetter ? t.letters.generating : t.letters.generateBtn}
              </button>
            </div>
          </section>

          {/* Saved Drafts Master-Detail */}
          {selectedCase.documents.length === 0 ? (
            <div className="bg-white border border-[#E2E6ED] rounded-xl p-10 text-center text-sm text-[#64748B]">
              {t.letters.noDocs}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Document List */}
              <div className="lg:col-span-4 bg-white border border-[#E2E6ED] rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-[#E2E6ED] text-xs font-semibold text-[#475569]">
                  {t.letters.savedDocs} ({selectedCase.documents.length})
                </div>
                <div className="divide-y divide-[#E2E6ED]">
                  {selectedCase.documents.map((doc) => {
                    const active = activeDoc?.id === doc.id;
                    return (
                      <button
                        key={doc.id}
                        onClick={() => setActiveDocId(doc.id)}
                        className={`w-full text-left px-4 py-3.5 transition-colors ${
                          active ? "bg-[#EBF3F0]/60" : "hover:bg-slate-50"
                        }`}
                      >
                        <div className="flex items-start gap-2.5">
                          <FileText
                            className={`w-4 h-4 mt-0.5 shrink-0 ${
                              active ? "text-[#0F4C3A]" : "text-slate-400"
                            }`}
                          />
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-[#0F172A] truncate">
                              {doc.title}
                            </div>
                            <div className="mt-1 text-xs text-[#64748B] flex items-center gap-1.5 flex-wrap">
                              <span>
                                {doc.type === "recommendation"
                                  ? lang === "am"
                                    ? "ምክር"
                                    : "Recommendation"
                                  : lang === "am"
                                    ? "ሕጋዊ"
                                    : "Compliance"}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span
                                className={`font-medium ${
                                  doc.status === "approved"
                                    ? "text-emerald-700"
                                    : doc.status === "reviewed"
                                      ? "text-sky-700"
                                      : "text-amber-700"
                                }`}
                              >
                                {DRAFT_STATUS_LABELS[doc.status][lang]}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono">{doc.updatedAt.slice(0, 10)}</span>
                            </div>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Document Editor */}
              {activeDoc && (
                <div className="lg:col-span-8 bg-white border border-[#E2E6ED] rounded-xl p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E2E6ED] pb-4">
                    <input
                      type="text"
                      value={activeDoc.title}
                      onChange={(e) => updateActiveDoc({ title: e.target.value })}
                      className="text-base font-semibold text-[#0F172A] bg-transparent border-none p-0 focus:outline-none focus:ring-0 flex-1 min-w-0"
                    />
                    <div className="flex items-center gap-2 shrink-0 flex-wrap">
                      {activeDoc.status !== "approved" && (
                        <>
                          {activeDoc.status === "draft" && (
                            <button
                              onClick={() => updateActiveDoc({ status: "reviewed" })}
                              className="px-3 py-1.5 text-xs font-medium border border-sky-300 text-sky-800 bg-sky-50 hover:bg-sky-100 rounded-lg whitespace-nowrap"
                            >
                              {t.actions.markReviewed}
                            </button>
                          )}
                          <button
                            onClick={() =>
                              updateActiveDoc({
                                status: "approved",
                                approvedAt: new Date().toISOString(),
                              })
                            }
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-[#0F4C3A] text-white hover:bg-[#0B3A2C] rounded-lg whitespace-nowrap"
                          >
                            <Check className="w-3.5 h-3.5" />
                            {t.actions.approve}
                          </button>
                        </>
                      )}
                      <button
                        onClick={() => handleCopy(activeDoc)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-[#E2E6ED] text-[#475569] hover:bg-slate-50 rounded-lg whitespace-nowrap"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        {copiedId === activeDoc.id ? t.actions.copied : t.actions.copyText}
                      </button>
                      <button
                        onClick={() => onOpenPrintPreview(activeDoc)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-[#E2E6ED] text-[#475569] hover:bg-slate-50 rounded-lg whitespace-nowrap"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        PDF
                      </button>
                      <button
                        onClick={() => exportDocumentToWord(activeDoc, selectedCase, template)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-[#E2E6ED] text-[#475569] hover:bg-slate-50 rounded-lg whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Word
                      </button>
                      <button
                        onClick={() => deleteDoc(activeDoc.id)}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg"
                        aria-label={t.actions.delete}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {activeDoc.status === "approved" && (
                    <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900 flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                      {t.letters.approvedNotice}
                    </div>
                  )}

                  <textarea
                    rows={18}
                    value={activeDoc.content}
                    onChange={(e) => updateActiveDoc({ content: e.target.value })}
                    className="w-full px-4 py-3 text-[14px] leading-[1.8] border border-[#E2E6ED] rounded-xl font-sans"
                  />
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
