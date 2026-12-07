"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminHeader } from "@/components/staff/AdminNav";
import { useStaffAuth } from "@/components/staff/useStaffAuth";
import { Button } from "@/components/ui/button";

interface Category { id: string; name: string; sort_order: number; }
interface MenuItem { id: string; category_id: string; name: string; description?: string | null; price: number; allergens: string[]; tags: string[]; available: boolean; sort_order: number; kind?: string; }

export default function AdminMenuPage() {
  const { ready, authFetch, logout } = useStaffAuth();
  const [categories, setCategories] = useState<Category[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [currency, setCurrency] = useState("USD");
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<string | null>(null);

  const [form, setForm] = useState({
    id: "",
    category_id: "",
    name: "",
    description: "",
    priceDollars: "9.90",
    kind: "food",
    allergens: "",
    tags: "",
    available: true,
  });

  const [trInput, setTrInput] = useState("");
  const [trDrafts, setTrDrafts] = useState<Record<string, string> | null>(null);
  const [translating, setTranslating] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/menu?locale=en");
      if (!res.ok) return;
      const data = await res.json();
      const cats: Category[] = data.categories ?? [];
      setCategories(cats);
      setItems(data.items ?? []);
      setCurrency(data.restaurant?.currency ?? "USD");
      setForm((f) => ({ ...f, category_id: f.category_id || cats[0]?.id || "" }));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (ready) void load();
  }, [ready, load]);

  async function saveItem(e: React.FormEvent) {
    e.preventDefault();
    setStatus(null);
    const price = Math.max(0, Math.round(parseFloat(form.priceDollars || "0") * 100));
    const payload = {
      ...(form.id ? { id: form.id } : {}),
      category_id: form.category_id,
      name: form.name.trim(),
      description: form.description.trim() || null,
      price,
      kind: form.kind,
      allergens: form.allergens.split(",").map((s) => s.trim()).filter(Boolean),
      tags: form.tags.split(",").map((s) => s.trim()).filter(Boolean),
      available: form.available,
    };
    const res = await authFetch("/api/admin/menu-item", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      setStatus("Failed to save item.");
      return;
    }
    setStatus(form.id ? "Item updated." : "Item created.");
    setForm((f) => ({ ...f, id: "", name: "", description: "", priceDollars: "9.90", allergens: "", tags: "", available: true }));
    void load();
  }

  async function toggleAvailable(item: MenuItem) {
    await authFetch("/api/admin/menu-item", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: item.id, available: !item.available }),
    });
    void load();
  }

  async function removeItem(id: string) {
    if (!confirm("Delete this menu item?")) return;
    await authFetch(`/api/admin/menu-item?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    void load();
  }

  async function draftTranslation(e: React.FormEvent) {
    e.preventDefault();
    if (!trInput.trim()) return;
    setTranslating(true);
    try {
      const res = await authFetch("/api/admin/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: trInput.trim(), target_locales: ["ar", "fr"], kind: "menu" }),
      });
      if (res.ok) {
        const d = await res.json();
        setTrDrafts(d.drafts ?? {});
      }
    } finally {
      setTranslating(false);
    }
  }

  if (!ready) return null;

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <AdminHeader title="Menu Management" onLogout={logout} />

      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <form onSubmit={saveItem} className="flex flex-col gap-3 rounded-2xl border bg-card p-5 shadow-sm">
          <h2 className="text-base font-bold">{form.id ? "Edit Menu Item" : "Add Menu Item"}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-medium">
              Category
              <select
                value={form.category_id}
                onChange={(e) => setForm({ ...form, category_id: e.target.value })}
                className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm"
              >
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label className="text-xs font-medium">
              Kind
              <select
                value={form.kind}
                onChange={(e) => setForm({ ...form, kind: e.target.value })}
                className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm"
              >
                <option value="food">food</option>
                <option value="main">main</option>
                <option value="drink">drink</option>
              </select>
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-xs font-medium sm:col-span-2">
              Name
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm" />
            </label>
            <label className="text-xs font-medium">
              Price ({currency})
              <input value={form.priceDollars} onChange={(e) => setForm({ ...form, priceDollars: e.target.value })} inputMode="decimal" required className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm" />
            </label>
          </div>
          <label className="text-xs font-medium">
            Description
            <input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm" />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-medium">
              Allergens (comma-separated)
              <input value={form.allergens} onChange={(e) => setForm({ ...form, allergens: e.target.value })} placeholder="gluten, dairy" className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm" />
            </label>
            <label className="text-xs font-medium">
              Tags (comma-separated)
              <input value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} placeholder="vegan, halal" className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm" />
            </label>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.available} onChange={(e) => setForm({ ...form, available: e.target.checked })} className="h-4 w-4" />
            Available
          </label>
          {status ? <p className="text-xs font-medium text-primary">{status}</p> : null}
          <div className="flex gap-2">
            <Button type="submit">{form.id ? "Update Item" : "Create Item"}</Button>
            {form.id ? (
              <Button type="button" variant="outline" onClick={() => setForm((f) => ({ ...f, id: "", name: "", description: "", allergens: "", tags: "" }))}>
                Cancel Edit
              </Button>
            ) : null}
          </div>
        </form>

        <form onSubmit={draftTranslation} className="flex flex-col gap-3 rounded-2xl border bg-card p-5 shadow-sm">
          <h2 className="text-base font-bold">Draft Translation with AI</h2>
          <p className="text-xs text-muted-foreground">
            Generates draft Arabic & French translations for human review before publishing.
          </p>
          <textarea
            rows={3}
            value={trInput}
            onChange={(e) => setTrInput(e.target.value)}
            placeholder="Enter English dish name or description…"
            className="rounded-lg border bg-background px-3 py-2 text-sm"
          />
          <Button type="submit" variant="outline" disabled={translating}>
            {translating ? "Drafting…" : "Draft AR & FR"}
          </Button>
          {trDrafts ? (
            <div className="space-y-2 rounded-lg border bg-background p-3 text-sm">
              <div><span className="text-xs font-semibold text-muted-foreground">AR:</span> <span dir="rtl">{trDrafts.ar || "—"}</span></div>
              <div><span className="text-xs font-semibold text-muted-foreground">FR:</span> {trDrafts.fr || "—"}</div>
            </div>
          ) : null}
        </form>
      </div>

      {loading ? (
        <p className="py-8 text-center text-muted-foreground">Loading menu…</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border bg-card shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-muted/40 text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Item</th>
                <th className="px-4 py-3">Kind</th>
                <th className="px-4 py-3">Price</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {items.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-3">
                    <div className="font-semibold">{item.name}</div>
                    {item.description ? <div className="text-xs text-muted-foreground">{item.description}</div> : null}
                  </td>
                  <td className="px-4 py-3 text-xs">{item.kind ?? "food"}</td>
                  <td className="px-4 py-3 font-mono text-xs">{(item.price / 100).toFixed(2)} {currency}</td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleAvailable(item)}
                      className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${item.available ? "bg-emerald-100 text-emerald-800" : "bg-muted text-muted-foreground"}`}
                    >
                      {item.available ? "Available" : "Hidden"}
                    </button>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex justify-end gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setForm({
                          id: item.id,
                          category_id: item.category_id,
                          name: item.name,
                          description: item.description ?? "",
                          priceDollars: (item.price / 100).toFixed(2),
                          kind: item.kind ?? "food",
                          allergens: item.allergens.join(", "),
                          tags: item.tags.join(", "),
                          available: item.available,
                        })}
                      >
                        Edit
                      </Button>
                      <Button size="sm" variant="destructive" onClick={() => removeItem(item.id)}>Delete</Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
