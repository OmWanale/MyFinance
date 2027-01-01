import { useEffect, useState } from "react";
import { API_ROUTES, CSRF_HEADER_NAME } from "@my-finance/shared";
import { AlertCircle, Bot, Loader2, Send, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/use-auth.js";
import { requestJson } from "@/lib/api-client.js";
import { isBrowserOffline, isNetworkError } from "@/lib/local-db/index.js";

const OFFLINE_AI_MESSAGE =
  "The AI Assistant requires an internet connection to query verified server calculations. All your other financial pages continue working offline.";

const SUGGESTED_QUESTIONS = [
  "How much did I spend this month?",
  "Where am I spending the most?",
  "Which budgets are close to their limits?",
  "What is my current net worth?",
  "How are my savings goals progressing?",
  "What are my upcoming recurring payments?"
];

export function AssistantPage() {
  const { getCsrfToken } = useAuth();
  const [status, setStatus] = useState({ configured: false, provider: null });
  const [messages, setMessages] = useState([]);
  const [conversationId, setConversationId] = useState(null);
  const [question, setQuestion] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState(() =>
    isBrowserOffline() ? OFFLINE_AI_MESSAGE : ""
  );

  useEffect(() => {
    if (isBrowserOffline()) {
      return undefined;
    }
    const c = new AbortController();
    Promise.all([
      requestJson(API_ROUTES.AI_STATUS, { method: "GET", signal: c.signal }),
      requestJson(API_ROUTES.AI_CONVERSATIONS, { method: "GET", signal: c.signal })
    ])
      .then(([st, convs]) => {
        if (c.signal.aborted) return;
        setStatus(st);
        const latest = convs.items?.[0];
        if (latest) {
          setConversationId(latest.id);
          setMessages(latest.messages ?? []);
        }
      })
      .catch((err) => {
        if (!c.signal.aborted && isNetworkError(err)) {
          setError(OFFLINE_AI_MESSAGE);
        }
      });
    return () => c.abort();
  }, []);

  const ask = async (text) => {
    const q = (text ?? question).trim();
    if (q.length < 2) return;
    if (isBrowserOffline()) {
      setError(OFFLINE_AI_MESSAGE);
      return;
    }
    setError("");
    setQuestion("");
    setIsSending(true);
    setMessages((prev) => [...prev, { id: `tmp-${Date.now()}`, role: "user", content: q, isAiGenerated: false }]);
    try {
      const token = await getCsrfToken();
      const data = await requestJson(API_ROUTES.AI_ASK, {
        method: "POST",
        headers: { [CSRF_HEADER_NAME]: token },
        body: JSON.stringify({ question: q, ...(conversationId ? { conversationId } : {}) })
      });
      setConversationId(data.conversationId);
      setStatus(data.aiProvider);
      if (data.aiError) {
        setError(data.aiError);
      }
      setMessages((prev) => [...prev, data.message]);
    } catch (err) {
      if (isNetworkError(err)) {
        setError(OFFLINE_AI_MESSAGE);
      } else {
        setError(err instanceof Error ? err.message : "Assistant request failed.");
      }
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">AI Personal Finance Assistant</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Answers questions strictly from your verified PostgreSQL financial records. Never executes transactions automatically.
          </p>
        </div>
        <Badge variant={status.configured ? "success" : "secondary"}>
          <Sparkles className="h-3 w-3" aria-hidden="true" />
          {status.configured ? `AI Connected (${status.provider})` : "Verified Facts Mode (No AI Key)"}
        </Badge>
      </div>

      {!status.configured && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
          External AI credentials (<code>AI_PROVIDER</code> / <code>GEMINI_API_KEY</code>) are not configured on the backend server. The assistant honestly reports <strong>Verified Server Calculations</strong> from your live database rather than pretending an LLM responded.
        </div>
      )}

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-200">
          <AlertCircle className="h-4 w-4 shrink-0" /> <span>{error}</span>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {SUGGESTED_QUESTIONS.map((q) => (
          <Button key={q} variant="outline" size="sm" onClick={() => ask(q)} disabled={isSending}>
            {q}
          </Button>
        ))}
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2"><Bot className="h-4 w-4 text-primary" /> Conversation</CardTitle>
          <CardDescription>Factual numbers are always clearly distinguished from AI-generated explanations.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="max-h-96 space-y-3 overflow-y-auto rounded-lg border border-border bg-muted/20 p-4">
            {messages.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">Ask a question above or type your own below.</p>
            ) : (
              messages.map((m) => (
                <div key={m.id} className={m.role === "user" ? "ml-auto max-w-xl rounded-lg bg-primary px-3.5 py-2.5 text-sm text-primary-foreground" : "mr-auto max-w-2xl rounded-lg border border-border bg-card px-3.5 py-2.5 text-sm text-foreground"}>
                  <p className="whitespace-pre-wrap">{m.content}</p>
                  {m.role === "assistant" && (
                    <p className="mt-1.5 text-[10px] text-muted-foreground">
                      {m.isAiGenerated ? "AI-generated explanation (grounded in server facts)" : "Factual calculation from PostgreSQL"}
                    </p>
                  )}
                </div>
              ))
            )}
            {isSending && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking verified records...
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void ask();
            }}
            className="flex gap-2"
          >
            <Input
              placeholder="Ask about your spending, budgets, goals, debt, or net worth..."
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              disabled={isSending}
            />
            <Button type="submit" disabled={isSending || question.trim().length < 2}>
              <Send className="h-4 w-4" aria-hidden="true" /> Ask
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
