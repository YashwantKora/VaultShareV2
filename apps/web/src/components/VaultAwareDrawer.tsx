import { useEffect, useState, type FormEvent } from "react";
import { Bot, Send, Sparkles, X } from "lucide-react";
import { api, ApiError } from "../api/client";

interface Message {
  role: "user" | "assistant";
  text: string;
  mode?: string;
}

interface VaultAwareDrawerProps {
  open: boolean;
  contextFileId?: string;
  onClose: () => void;
}

const QUICK_PROMPTS = [
  "When should I choose View-Only instead of Allow Download?",
  "How long should I keep a high-risk document link active?",
  "How does VaultShare encrypt my uploaded files?",
];

export function VaultAwareDrawer({
  open,
  contextFileId,
  onClose,
}: VaultAwareDrawerProps) {
  const [messages, setMessages] = useState<Message[]>([
    {
      role: "assistant",
      text: "Hi! I'm **VaultAware**, your security advisor. Ask me about share permissions, expiry hygiene, VaultScan findings, or digital privacy.",
    },
  ]);
  const [input, setInput] = useState("");
  const [interactionId, setInteractionId] = useState<string | undefined>(undefined);
  const [geminiConfigured, setGeminiConfigured] = useState<boolean | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!open) return;
    api
      .getAiStatus()
      .then((s) => setGeminiConfigured(s.geminiConfigured))
      .catch(() => setGeminiConfigured(null));
  }, [open]);

  if (!open) return null;

  async function sendMessage(text: string) {
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    setMessages((prev) => [...prev, { role: "user", text: trimmed }]);
    setInput("");
    setSending(true);

    try {
      const res = await api.chatVaultAware({
        message: trimmed,
        previousInteractionId: interactionId,
        fileId: contextFileId,
      });
      if (res.interactionId) {
        setInteractionId(res.interactionId);
      }
      setMessages((prev) => [
        ...prev,
        { role: "assistant", text: res.reply, mode: res.mode },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: err instanceof ApiError ? err.message : "VaultAware failed to respond.",
        },
      ]);
    } finally {
      setSending(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void sendMessage(input);
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex justify-end">
      <div className="w-full max-w-md bg-[#13131A] border-l-4 border-[#38BDF8] h-full flex flex-col">
        <div className="p-4 border-b-2 border-zinc-700 flex items-center justify-between bg-[#09090B]">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-[#38BDF8] text-[#09090B] border-2 border-[#09090B]">
              <Bot className="w-4 h-4" />
            </div>
            <div>
              <div className="font-bold text-sm flex items-center gap-2">
                VAULTAWARE AI
                <span className="text-[10px] font-mono px-1.5 py-0.5 border border-[#38BDF8] text-[#38BDF8]">
                  {geminiConfigured ? "GEMINI 3.8 FLASH" : "OFFLINE GUIDE"}
                </span>
              </div>
              <div className="text-[11px] font-mono text-zinc-400">
                {contextFileId ? "File context attached (metadata only)" : "Security Advisor"}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 bg-[#1B1B24] brutal-btn"
            aria-label="Close VaultAware"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {geminiConfigured === false && (
          <div className="px-4 py-2 bg-[#FACC15]/15 border-b-2 border-[#FACC15] text-[11px] font-mono text-[#FACC15]">
            `GEMINI_API_KEY` not configured — running built-in security playbook fallback.
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {messages.map((m, idx) => (
            <div
              key={idx}
              className={`p-3 border-2 text-sm whitespace-pre-wrap leading-relaxed ${
                m.role === "user"
                  ? "ml-8 bg-[#A3E635] text-[#09090B] border-[#09090B] font-semibold"
                  : "mr-6 bg-[#09090B] text-zinc-200 border-zinc-700"
              }`}
            >
              {m.text}
            </div>
          ))}
          {sending && (
            <div className="mr-6 p-3 border-2 border-zinc-700 bg-[#09090B] text-xs font-mono text-zinc-400">
              VaultAware is analyzing...
            </div>
          )}
        </div>

        <div className="px-4 py-2 border-t-2 border-zinc-800 flex flex-wrap gap-1.5 bg-[#09090B]">
          {QUICK_PROMPTS.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => void sendMessage(q)}
              className="text-[11px] font-mono px-2 py-1 border border-zinc-700 bg-[#1B1B24] hover:border-[#38BDF8] text-zinc-300 text-left flex items-center gap-1"
            >
              <Sparkles className="w-3 h-3 text-[#38BDF8] shrink-0" />
              <span className="truncate max-w-[260px]">{q}</span>
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="p-4 border-t-2 border-zinc-700 flex gap-2 bg-[#13131A]">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask a file security question..."
            className="flex-1 px-3 py-2 brutal-input text-sm"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="px-4 py-2 brutal-btn-lime font-bold text-xs uppercase flex items-center gap-1 disabled:opacity-50"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
