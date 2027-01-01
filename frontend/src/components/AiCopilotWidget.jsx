import React, { useState, useEffect, useRef } from 'react';
import {
  Sparkles,
  X,
  Minimize2,
  Send,
  Mic,
  TrendingUp,
  AlertTriangle,
  Boxes,
  ScanLine,
  MessageSquare,
  Loader2,
  ArrowRight,
  Lock,
} from 'lucide-react';
import { aiService } from '../services/api';
import { formatCurrency } from '../utils/exportUtils';
import { useAuth } from '../context/AuthContext';
import { useToast } from './ToastProvider';

const AiCopilotWidget = ({
  isOpen,
  onToggle,
  onClose,
  initialQuery = '',
  onClearInitialQuery,
  onNavigateTab,
  onOpenOcrModal,
  onUpgradeRequired,
}) => {
  const { user } = useAuth();
  const { showToast } = useToast();

  const isUnlocked =
    user?.role === 'super_admin' ||
    user?.plan_code === 'CUSTOM' ||
    !Array.isArray(user?.enabled_features) ||
    user.enabled_features.length === 0 ||
    user.enabled_features.includes('AI_COPILOT');

  const [minimized, setMinimized] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const [insights, setInsights] = useState(null);
  const [messages, setMessages] = useState([
    {
      id: 'welcome',
      role: 'assistant',
      text: "Hi! I'm Sahajo AI Copilot. Ask me about top outstanding parties, overdue invoices, low stock alerts, cashflow forecasts, or draft a WhatsApp reminder.",
      quick_actions: [],
    },
  ]);

  const endRef = useRef(null);

  useEffect(() => {
    if (isOpen && isUnlocked && !insights) {
      aiService
        .getInsights()
        .then((res) => {
          if (res.data?.success) setInsights(res.data.insights);
        })
        .catch(() => {});
    }
  }, [isOpen, isUnlocked, insights]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isOpen]);

  const sendMessage = async (textToSend) => {
    const q = String(textToSend ?? input).trim();
    if (!q || sending) return;
    if (!isUnlocked) {
      onUpgradeRequired && onUpgradeRequired('AI_COPILOT', 'STANDARD');
      return;
    }

    setInput('');
    setMinimized(false);
    setMessages((prev) => [...prev, { id: `u_${Date.now()}`, role: 'user', text: q }]);

    try {
      setSending(true);
      const res = await aiService.chat(q);
      if (res.data?.success) {
        setMessages((prev) => [
          ...prev,
          {
            id: `a_${Date.now()}`,
            role: 'assistant',
            text: res.data.reply,
            quick_actions: res.data.quick_actions || [],
          },
        ]);
      }
    } catch (err) {
      const msg = err.response?.data?.message || 'Unable to reach Sahajo AI right now.';
      setMessages((prev) => [...prev, { id: `e_${Date.now()}`, role: 'assistant', text: msg }]);
    } finally {
      setSending(false);
    }
  };

  useEffect(() => {
    if (isOpen && initialQuery) {
      sendMessage(initialQuery);
      onClearInitialQuery && onClearInitialQuery();
    }
  }, [isOpen, initialQuery]);

  const handleVoiceInput = () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      showToast('Voice input is not supported in this browser. Please type your query.', 'info');
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = 'en-IN';
    recognition.interimResults = false;
    recognition.onstart = () => setListening(true);
    recognition.onend = () => setListening(false);
    recognition.onerror = () => setListening(false);
    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setInput(transcript);
        sendMessage(transcript);
      }
    };
    recognition.start();
  };

  // Floating Launcher Button when closed
  if (!isOpen) {
    return (
      <button
        type="button"
        onClick={onToggle}
        aria-label="Open Sahajo AI Copilot"
        className="fixed bottom-20 md:bottom-6 right-4 md:right-6 z-40 w-11 h-11 sm:w-auto sm:h-auto sm:min-h-[48px] sm:px-4 sm:py-3 rounded-2xl bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white shadow-2xl shadow-indigo-600/40 flex items-center justify-center gap-2 text-xs font-black transition transform hover:-translate-y-0.5 active:scale-95 cursor-pointer"
      >
        <Sparkles className="w-4 h-4 text-amber-300" />
        <span className="hidden sm:inline">Sahajo AI Copilot</span>
        {!isUnlocked && <Lock className="w-3.5 h-3.5 text-amber-300" />}
      </button>
    );
  }

  return (
    <div
      className={`fixed z-50 ${
        minimized
          ? 'bottom-20 md:bottom-5 right-4 md:right-5 w-72 rounded-2xl'
          : 'inset-x-0 bottom-0 h-[88dvh] max-h-[88dvh] md:inset-x-auto md:bottom-5 md:right-5 md:w-[380px] md:h-[580px] rounded-t-3xl md:rounded-3xl'
      } bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden animate-fadeIn`}
    >
      {/* Header */}
      <div className="px-4 py-3 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-indigo-500/25 border border-indigo-400/40 flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4 text-amber-300" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-black truncate">Sahajo AI Copilot</h3>
            <p className="text-[10px] text-emerald-300 font-bold flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <span>Online • Tenant-Isolated</span>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setMinimized((m) => !m)}
            className="hidden md:flex min-w-[36px] min-h-[36px] items-center justify-center rounded-xl text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
            title="Minimize"
          >
            <Minimize2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] md:min-w-[36px] md:min-h-[36px] flex items-center justify-center rounded-xl text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {!minimized && (
        <>
          {/* Body */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 custom-scrollbar bg-slate-50/70 dark:bg-slate-950/60">
            {!isUnlocked ? (
              <div className="bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700/50 rounded-2xl p-5 text-center space-y-3 my-6">
                <div className="w-11 h-11 rounded-2xl bg-amber-500/15 text-amber-500 flex items-center justify-center mx-auto">
                  <Lock className="w-5 h-5" />
                </div>
                <h4 className="text-sm font-black text-slate-900 dark:text-white">
                  Sahajo AI Copilot Locked
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Upgrade to the <strong>Standard Plan (₹5,000)</strong> to unlock AI Cashflow Forecasts, Smart Risk Alerts, and AI Bill OCR.
                </p>
                <button
                  type="button"
                  onClick={() => onUpgradeRequired && onUpgradeRequired('AI_COPILOT', 'STANDARD')}
                  className="min-h-[44px] w-full rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black cursor-pointer"
                >
                  Upgrade to Standard Plan
                </button>
              </div>
            ) : (
              <>
                {/* Today's AI Insights Card */}
                {insights && (
                  <div className="bg-white dark:bg-slate-900 border border-indigo-200/80 dark:border-indigo-800/50 rounded-2xl p-3 space-y-2 shadow-sm">
                    <p className="text-[10px] font-black uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                      Today&apos;s AI Insights
                    </p>
                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
                        <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                          <TrendingUp className="w-3 h-3 text-emerald-500" /> 7d Forecast
                        </span>
                        <span className="font-mono font-black text-emerald-600 dark:text-emerald-400 block mt-0.5">
                          {formatCurrency(insights.forecast?.expectedCollection7Days || 0)}
                        </span>
                      </div>
                      <div className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/20">
                        <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3 text-amber-500" /> Overdue Bills
                        </span>
                        <span className="font-mono font-black text-amber-600 dark:text-amber-400 block mt-0.5">
                          {insights.risk_alerts?.overdue_count || 0} At Risk
                        </span>
                      </div>
                      <div className="p-2 rounded-xl bg-rose-500/10 border border-rose-500/20">
                        <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                          <Boxes className="w-3 h-3 text-rose-500" /> Stock Alert
                        </span>
                        <span className="font-mono font-black text-rose-600 dark:text-rose-400 block mt-0.5">
                          {insights.stock_alert?.count || 0} Low Items
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => sendMessage('Which party has highest outstanding?')}
                        className="p-2 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-left hover:bg-indigo-500/20 transition cursor-pointer"
                      >
                        <span className="text-indigo-600 dark:text-indigo-400 font-bold block">Top Due Party</span>
                        <span className="text-[10px] text-slate-500 dark:text-slate-400">Tap to inspect →</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Chat Messages */}
                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-line ${
                        m.role === 'user'
                          ? 'bg-indigo-600 text-white rounded-br-sm'
                          : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 rounded-bl-sm shadow-sm'
                      }`}
                    >
                      {m.text}
                    </div>
                    {m.quick_actions?.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-1.5">
                        {m.quick_actions.map((qa, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => {
                              if (qa.tab && onNavigateTab) onNavigateTab(qa.tab);
                              else if (qa.query) sendMessage(qa.query);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-[11px] font-bold cursor-pointer"
                          >
                            <span>{qa.label}</span>
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}

                {sending && (
                  <div className="flex items-center gap-2 text-xs text-slate-500 px-1">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-500" />
                    <span>Analyzing your ERP data...</span>
                  </div>
                )}
                <div ref={endRef} />
              </>
            )}
          </div>

          {/* Quick Action Chips + Sticky Input */}
          {isUnlocked && (
            <div className="p-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2.5 shrink-0">
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => sendMessage('Forecast Cashflow')}
                  className="min-h-[34px] px-2.5 py-1 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 text-[11px] font-bold cursor-pointer"
                >
                  Forecast Cashflow
                </button>
                <button
                  type="button"
                  onClick={() => onOpenOcrModal && onOpenOcrModal()}
                  className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border border-indigo-500/25 text-[11px] font-bold cursor-pointer"
                >
                  <ScanLine className="w-3 h-3" />
                  <span>Scan Bill (OCR)</span>
                </button>
                <button
                  type="button"
                  onClick={() => sendMessage('Draft Due Reminder')}
                  className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/25 text-[11px] font-bold cursor-pointer"
                >
                  <MessageSquare className="w-3 h-3" />
                  <span>Draft Due Reminder</span>
                </button>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  sendMessage();
                }}
                className="flex items-center gap-2"
              >
                <button
                  type="button"
                  onClick={handleVoiceInput}
                  title="Voice Input"
                  className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border transition cursor-pointer shrink-0 ${
                    listening
                      ? 'bg-rose-600 text-white border-rose-500 animate-pulse'
                      : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Mic className="w-4 h-4" />
                </button>
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Ask Sahajo AI..."
                  className="flex-1 min-w-0 min-h-[44px] bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <button
                  type="submit"
                  disabled={sending || !input.trim()}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40 cursor-pointer shrink-0"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default AiCopilotWidget;
