"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations, useLocale } from "next-intl";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { AiChat } from "@/components/AiChat";

interface MenuItem { id: string; category_id: string; name: string; description?: string | null; price: number; allergens: string[]; tags: string[]; available: boolean; photo_url?: string | null; kind?: string; }
interface Category { id: string; name: string; sort_order: number; }
interface CartLine { item_id: string; quantity: number; notes?: string | null; }

const DIETARY_FILTERS = ["vegetarian", "vegan", "halal"] as const;

export function MenuClient() {
  const t = useTranslations("menu");
  const tc = useTranslations("common");
  const tg = useTranslations("gift");
  const locale = useLocale();
  const router = useRouter();
  const search = useSearchParams();
  const slug = search.get("slug") ?? "";

  const [aiOpen, setAiOpen] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [currency, setCurrency] = useState("USD");
  const [restaurantName, setRestaurantName] = useState("");
  const [activeCat, setActiveCat] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [dietFilter, setDietFilter] = useState<string | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [orderNotes, setOrderNotes] = useState("");
  const [claimLater, setClaimLater] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [waiterStatus, setWaiterStatus] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [tableNumber, setTableNumber] = useState<string>("");

  const session = useMemo(() => { try { return JSON.parse(sessionStorage.getItem("tg_session") ?? "null"); } catch { return null; } }, []);

  useEffect(() => {
    setClaimLater(sessionStorage.getItem("tg_claim_later") === "1");
    setSessionId(session?.sessionId ?? null);
    setTableNumber(String(session?.tableNumber ?? ""));
  }, [session]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/menu?locale=${locale}&slug=${encodeURIComponent(slug || session?.slug || "")}`);
        const data = await res.json();
        if (cancelled) return;
        setCategories(data.categories ?? []);
        setItems(data.items ?? []);
        setCurrency(data.restaurant?.currency ?? "USD");
        setRestaurantName(data.restaurant?.name ?? "");
      } catch { if (!cancelled) setError(tc("error")); } finally { if (!cancelled) setLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [locale, slug, session, tc]);

  const visible = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((i) => {
      if (activeCat !== "all" && i.category_id !== activeCat) return false;
      if (dietFilter && !i.tags.includes(dietFilter)) return false;
      if (q && !i.name.toLowerCase().includes(q) && !(i.description ?? "").toLowerCase().includes(q)) return false;
      return true;
    });
  }, [items, activeCat, dietFilter, searchQuery]);

  const cartCount = cart.reduce((n, l) => n + l.quantity, 0);
  const priceMap = useMemo(() => new Map(items.map((i) => [i.id, i.price])), [items]);
  const subtotal = cart.reduce((s, l) => s + (priceMap.get(l.item_id) ?? 0) * l.quantity, 0);

  function add(itemId: string) {
    setCart((c) => {
      const ex = c.find((l) => l.item_id === itemId);
      if (ex) return c.map((l) => l.item_id === itemId ? { ...l, quantity: l.quantity + 1 } : l);
      return [...c, { item_id: itemId, quantity: 1 }];
    });
  }
  function dec(itemId: string) {
    setCart((c) => c.flatMap((l) => l.item_id === itemId ? (l.quantity > 1 ? [{ ...l, quantity: l.quantity - 1 }] : []) : [l]));
  }
  function setLineNote(itemId: string, notes: string) {
    setCart((c) => c.map((l) => l.item_id === itemId ? { ...l, notes } : l));
  }

  async function callWaiter(kind: "waiter" | "bill") {
    if (!sessionId) return;
    const url = kind === "bill" ? "/api/bill/request" : "/api/waiters/call";
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId }),
    });
    if (res.ok) setWaiterStatus(kind === "bill" ? "Bill requested — waiter on the way." : "Waiter notified.");
  }

  async function submitOrder() {
    if (!sessionId || cart.length === 0 || submitting) return;
    setSubmitting(true);
    setError(null);
    const idem = `${sessionId}:${cart.map((l) => `${l.item_id}x${l.quantity}`).join(",")}:${orderNotes.slice(0, 20)}`;
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": idem },
        body: JSON.stringify({ sessionId, lines: cart, notes: orderNotes || undefined, idempotencyKey: idem }),
      });
      const data = await res.json();
      if (res.ok && data.orderId) {
        setCart([]);
        router.push(`/order/${data.orderId}`);
      } else {
        setError(data.error ?? tc("error"));
      }
    } finally {
      setSubmitting(false);
    }
  }

  const fmt = (minor: number) => new Intl.NumberFormat(locale === "ar" ? "ar-u-nu-latn" : locale, { style: "currency", currency, numberingSystem: "latn" }).format(minor / 100);

  return (
    <AppShell>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-3 py-2 text-xs">
        <span className="font-semibold">
          {restaurantName || "Menu"}{tableNumber ? ` · Table ${tableNumber}` : ""}
        </span>
        <div className="flex gap-1.5">
          {sessionId ? (
            <>
              <button type="button" onClick={() => callWaiter("waiter")} className="rounded-md border px-2.5 py-1 font-medium hover:bg-secondary">
                Ask waiter
              </button>
              <button type="button" onClick={() => callWaiter("bill")} className="rounded-md border px-2.5 py-1 font-medium hover:bg-secondary">
                Request bill
              </button>
            </>
          ) : null}
        </div>
      </div>

      {waiterStatus ? <p className="mb-3 rounded-lg bg-emerald-100 px-3 py-2 text-xs font-medium text-emerald-900">{waiterStatus}</p> : null}

      {claimLater ? (
        <div className="mb-3 flex items-center justify-between rounded-xl bg-accent p-3 text-sm">
          <span>{tg("claim_banner")}</span>
          <Button size="sm" onClick={() => router.push(`/gift?slug=${encodeURIComponent(slug)}`)}>{tg("yes")}</Button>
        </div>
      ) : null}

      <div className="mb-3 flex gap-2">
        <input
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search dishes…"
          className="flex-1 rounded-xl border bg-card px-3 py-2 text-sm"
        />
      </div>

      <div className="mb-3 flex flex-wrap gap-1.5">
        {DIETARY_FILTERS.map((df) => (
          <button
            key={df}
            type="button"
            onClick={() => setDietFilter((cur) => (cur === df ? null : df))}
            className={`rounded-full border px-2.5 py-1 text-xs capitalize ${dietFilter === df ? "border-primary bg-primary text-primary-foreground" : "bg-card"}`}
          >
            {df}
          </button>
        ))}
      </div>

      {loading ? <p className="py-8 text-center text-muted-foreground">{tc("loading")}</p> : null}
      {error ? <p role="alert" className="py-4 text-center text-destructive">{error}</p> : null}

      {!loading && !error ? (
        <>
          <div className="sticky top-14 z-10 -mx-4 mb-4 flex gap-2 overflow-x-auto bg-background/95 px-4 py-2 backdrop-blur">
            <button onClick={() => setActiveCat("all")} className={`tap shrink-0 rounded-full border px-3 py-1 text-sm ${activeCat === "all" ? "bg-primary text-primary-foreground" : "bg-card"}`}>{t("category_all")}</button>
            {categories.map((c) => (
              <button key={c.id} onClick={() => setActiveCat(c.id)} className={`tap shrink-0 rounded-full border px-3 py-1 text-sm ${activeCat === c.id ? "bg-primary text-primary-foreground" : "bg-card"}`}>{c.name}</button>
            ))}
          </div>

          {visible.length === 0 ? <p className="py-8 text-center text-muted-foreground">{tc("empty")}</p> : (
            <ul className="flex flex-col gap-3">
              {visible.map((i) => {
                const line = cart.find((l) => l.item_id === i.id);
                const qty = line?.quantity ?? 0;
                return (
                  <li key={i.id} className={`rounded-xl border bg-card p-3.5 shadow-sm ${!i.available ? "opacity-55" : ""}`}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1">
                        <div className="flex items-center gap-2">
                          <h3 className="font-semibold">{i.name}</h3>
                          {!i.available ? <span className="rounded bg-muted px-2 py-0.5 text-[11px] font-bold uppercase text-destructive">Sold out</span> : null}
                        </div>
                        {i.description ? <p className="mt-1 text-sm text-muted-foreground">{i.description}</p> : null}
                        {i.allergens.length > 0 ? <p className="mt-1 text-xs text-muted-foreground">{t("allergens")}: <span dir="ltr">{i.allergens.join(", ")}</span></p> : null}
                        <p className="ltr-num mt-1 text-sm font-medium" dir="ltr">{fmt(i.price)}</p>
                      </div>
                      {i.photo_url ? <Image src={i.photo_url} alt="" width={64} height={64} loading="lazy" className="h-16 w-16 rounded-md object-cover" /> : null}
                    </div>
                    {i.available ? (
                      qty > 0 ? (
                        <div className="mt-2 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <Button type="button" variant="outline" size="sm" onClick={() => dec(i.id)}>−</Button>
                            <span className="ltr-num text-sm font-semibold" dir="ltr">{qty}</span>
                            <Button type="button" size="sm" onClick={() => add(i.id)}>+</Button>
                          </div>
                          <input
                            value={line?.notes ?? ""}
                            onChange={(e) => setLineNote(i.id, e.target.value)}
                            placeholder="Item note (e.g. no onions)"
                            className="w-full rounded-lg border bg-background px-2.5 py-1.5 text-xs"
                          />
                        </div>
                      ) : (
                        <Button className="mt-2 w-full" onClick={() => add(i.id)}>{t("add")}</Button>
                      )
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      ) : null}

      {/* Floating AI Waiter Bubble */}
      <div className="fixed bottom-20 right-4 z-30">
        <Button size="sm" className="rounded-full shadow-lg" onClick={() => setAiOpen((o) => !o)}>
          {aiOpen ? "Close AI" : tc("ask_ai")}
        </Button>
      </div>

      {aiOpen ? (
        <div className="fixed inset-x-0 bottom-20 z-30 mx-auto max-w-md px-3">
          <div className="rounded-2xl border bg-card p-3 shadow-xl">
            <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
              <span>AI Waiter · prices confirmed at checkout</span>
              <button type="button" onClick={() => setAiOpen(false)} className="font-semibold">✕</button>
            </div>
            <AiChat sessionId={sessionId} onAddCart={add} />
          </div>
        </div>
      ) : null}

      {/* Sticky Pay-at-table Cart */}
      {cartCount > 0 ? (
        <div className="sticky bottom-0 left-0 right-0 -mx-4 mt-4 border-t bg-card p-3 shadow-lg">
          <input
            value={orderNotes}
            onChange={(e) => setOrderNotes(e.target.value)}
            placeholder="Allergy or order notes (optional)"
            className="mb-2 w-full rounded-lg border bg-background px-3 py-2 text-xs"
          />
          <div className="mb-2 flex items-center justify-between text-sm font-semibold">
            <span>{t("cart")} ({cartCount}) · Pay at table</span>
            <span className="ltr-num" dir="ltr">{fmt(subtotal)}</span>
          </div>
          <Button className="w-full" disabled={submitting} onClick={submitOrder}>
            {submitting ? "Submitting…" : "Order now · Pay at table"}
          </Button>
        </div>
      ) : null}
    </AppShell>
  );
}
