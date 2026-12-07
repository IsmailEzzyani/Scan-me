"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Image from "next/image";
import { useTranslations, useLocale } from "next-intl";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { AiChat } from "@/components/AiChat";

interface MenuItem { id: string; category_id: string; name: string; description?: string | null; price: number; allergens: string[]; tags: string[]; available: boolean; photo_url?: string | null; kind?: string; }
interface Category { id: string; name: string; sort_order: number; }
interface CartLine { item_id: string; quantity: number; notes?: string | null; }

type Tab = "menu" | "ai";

export function MenuClient() {
  const t = useTranslations("menu");
  const tc = useTranslations("common");
  const tg = useTranslations("gift");
  const locale = useLocale();
  const router = useRouter();
  const search = useSearchParams();
  const slug = search.get("slug") ?? "";

  const [tab, setTab] = useState<Tab>("menu");
  const [categories, setCategories] = useState<Category[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [currency, setCurrency] = useState("USD");
  const [activeCat, setActiveCat] = useState<string>("all");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [claimLater, setClaimLater] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);

  const session = useMemo(() => { try { return JSON.parse(sessionStorage.getItem("tg_session") ?? "null"); } catch { return null; } }, []);

  useEffect(() => { setClaimLater(sessionStorage.getItem("tg_claim_later") === "1"); setSessionId(session?.sessionId ?? null); }, [session]);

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
      } catch { if (!cancelled) setError(tc("error")); } finally { if (!cancelled) setLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [locale, slug, session, tc]);

  const visible = useMemo(() => items.filter((i) => activeCat === "all" || i.category_id === activeCat), [items, activeCat]);
  const cartCount = cart.reduce((n, l) => n + l.quantity, 0);
  const priceMap = useMemo(() => new Map(items.map((i) => [i.id, i.price])), [items]);
  const subtotal = cart.reduce((s, l) => s + (priceMap.get(l.item_id) ?? 0) * l.quantity, 0);

  function add(itemId: string) { setCart((c) => { const ex = c.find((l) => l.item_id === itemId); if (ex) return c.map((l) => l.item_id === itemId ? { ...l, quantity: l.quantity + 1 } : l); return [...c, { item_id: itemId, quantity: 1 }]; }); }
  function dec(itemId: string) { setCart((c) => c.flatMap((l) => l.item_id === itemId ? (l.quantity > 1 ? [{ ...l, quantity: l.quantity - 1 }] : []) : [l])); }

  async function submitOrder() {
    if (!sessionId || cart.length === 0) return;
    const res = await fetch("/api/orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId, lines: cart, idempotencyKey: `${sessionId}:${cart.map((l) => l.item_id + l.quantity).join(",")}` }) });
    const data = await res.json();
    if (res.ok && data.orderId) { setCart([]); router.push(`/order/${data.orderId}`); } else { setError(data.error ?? tc("error")); }
  }

  const fmt = (minor: number) => new Intl.NumberFormat(locale === "ar" ? "ar-u-nu-latn" : locale, { style: "currency", currency, numberingSystem: "latn" }).format(minor / 100);

  return (
    <AppShell>
      {claimLater ? <div className="mb-3 flex items-center justify-between rounded-md bg-accent p-3 text-sm"><span>{tg("claim_banner")}</span><Button size="sm" onClick={() => router.push(`/gift?slug=${encodeURIComponent(slug)}`)}>{tg("yes")}</Button></div> : null}

      <div role="tablist" className="mb-4 grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
        <button role="tab" aria-selected={tab === "menu"} onClick={() => setTab("menu")} className={`tap rounded-md px-3 py-2 text-sm font-medium ${tab === "menu" ? "bg-background shadow" : ""}`}>{tc("menu")}</button>
        <button role="tab" aria-selected={tab === "ai"} onClick={() => setTab("ai")} className={`tap rounded-md px-3 py-2 text-sm font-medium ${tab === "ai" ? "bg-background shadow" : ""}`}>{tc("ask_ai")}</button>
      </div>

      {tab === "ai" ? <AiChat sessionId={sessionId} onAddCart={add} /> : (
        <>
          {loading ? <p className="py-8 text-center text-muted-foreground">{tc("loading")}</p> : null}
          {error ? <p role="alert" className="py-4 text-center text-destructive">{error}</p> : null}
          {!loading && !error ? (
            <>
              <div className="mb-4 flex flex-wrap gap-2">
                <button onClick={() => setActiveCat("all")} className={`tap rounded-full border px-3 py-1 text-sm ${activeCat === "all" ? "bg-primary text-primary-foreground" : ""}`}>{t("category_all")}</button>
                {categories.map((c) => <button key={c.id} onClick={() => setActiveCat(c.id)} className={`tap rounded-full border px-3 py-1 text-sm ${activeCat === c.id ? "bg-primary text-primary-foreground" : ""}`}>{c.name}</button>)}
              </div>
              {visible.length === 0 ? <p className="py-8 text-center text-muted-foreground">{tc("empty")}</p> : (
                <ul className="flex flex-col gap-3">
                  {visible.map((i) => (
                    <li key={i.id} className="rounded-lg border bg-card p-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex-1">
                          <h3 className="font-semibold">{i.name}</h3>
                          {i.description ? <p className="mt-1 text-sm text-muted-foreground">{i.description}</p> : null}
                          {i.allergens.length > 0 ? <p className="mt-1 text-xs text-muted-foreground">{t("allergens")}: <span dir="ltr">{i.allergens.join(", ")}</span></p> : null}
                          <p className="ltr-num mt-1 text-sm font-medium" dir="ltr">{fmt(i.price)}</p>
                          {!i.available ? <p className="text-xs text-destructive">{t("unavailable")}</p> : null}
                        </div>
                        {i.photo_url ? <Image src={i.photo_url} alt="" width={64} height={64} loading="lazy" className="h-16 w-16 rounded-md object-cover" /> : null}
                      </div>
                      {i.available ? (() => {
                        const qty = cart.find((l) => l.item_id === i.id)?.quantity ?? 0;
                        return qty > 0 ? (
                          <div className="mt-2 flex items-center justify-between gap-2">
                            <Button type="button" variant="outline" size="sm" onClick={() => dec(i.id)}>−</Button>
                            <span className="ltr-num text-sm font-semibold" dir="ltr">{qty}</span>
                            <Button type="button" size="sm" onClick={() => add(i.id)}>+</Button>
                          </div>
                        ) : <Button className="mt-2 w-full" onClick={() => add(i.id)}>{t("add")}</Button>;
                      })() : null}
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : null}
        </>
      )}

      {/* sticky cart */}
      {cartCount > 0 ? (
        <div className="sticky bottom-0 left-0 right-0 mt-4 -mx-4 border-t bg-background p-3">
          <div className="mb-2 flex items-center justify-between text-sm"><span>{t("cart")} ({cartCount})</span><span className="ltr-num" dir="ltr">{fmt(subtotal)}</span></div>
          {tab === "menu" ? <Button className="w-full" onClick={submitOrder}>{t("checkout")}</Button> : null}
        </div>
      ) : null}
    </AppShell>
  );
}
