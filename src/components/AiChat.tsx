"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

interface Msg { role: "user" | "assistant"; content: string; }

// AI menu assistant. Classic menu always works if AI is down (fallback). (spec section 12)
export function AiChat({ sessionId, onAddCart }: { sessionId: string | null; onAddCart: (id: string) => void }) {
  void onAddCart;
  const t = useTranslations("common");
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const [down, setDown] = useState(false);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim() || pending) return;
    if (!sessionId) { setDown(true); return; }
    const userMsg = input.trim();
    setInput("");
    setMessages((m) => [...m, { role: "user", content: userMsg }]);
    setPending(true);
    try {
      const res = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId, message: userMsg, history: messages }) });
      if (!res.ok || !res.body) { setDown(true); return; }
      // read SSE
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let assistant = "";
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const events = buf.split("\n\n");
        buf = events.pop() ?? "";
        for (const ev of events) {
          const line = ev.trim();
          if (!line.startsWith("data:")) continue;
          try {
            const data = JSON.parse(line.slice(5).trim());
            if (data.type === "reply") assistant = data.text;
            if (data.type === "fallback") setDown(true);
          } catch { /* ignore */ }
        }
      }
      setMessages((m) => [...m, { role: "assistant", content: assistant || "…" }]);
    } catch { setDown(true); } finally { setPending(false); }
  }

  return (
    <div className="flex flex-col gap-3">
      {down ? <p className="rounded-md bg-accent p-3 text-sm">I&apos;m having trouble right now. You can use the classic menu and add items yourself, or call a waiter.</p> : null}
      <div className="flex max-h-[50dvh] flex-col gap-2 overflow-y-auto" aria-live="polite">
        {messages.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">Ask me anything about the menu. I can recommend and add to your cart.</p> : null}
        {messages.map((m, idx) => (
          <div key={idx} className={`rounded-lg px-3 py-2 text-sm ${m.role === "user" ? "ms-auto bg-primary text-primary-foreground" : "me-auto bg-muted"}`}>{m.content}</div>
        ))}
        {pending ? <div className="me-auto rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">{t("loading")}</div> : null}
      </div>
      <form onSubmit={send} className="flex gap-2">
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="What are you in the mood for?" className="flex-1 rounded-md border px-3 py-3" aria-label="Message" />
        <Button type="submit" disabled={pending}>Send</Button>
      </form>
      <p className="text-xs text-muted-foreground">{t("allergen_disclaimer")}</p>
    </div>
  );
}
