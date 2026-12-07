import Link from "next/link";
import { getTranslations } from "next-intl/server";
import QRCode from "qrcode";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { HomeQrShowcase, type TableQrEntry } from "@/components/HomeQrShowcase";
import { adminClient } from "@/lib/db/supabase";
import { signTableToken } from "@/lib/domain/tableToken";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";

async function loadTableQrs(): Promise<{ restaurantName: string; tables: TableQrEntry[]; showDemoQr: boolean }> {
  try {
    const e = env();
    if (!e.SHOW_DEMO_QR) {
      return { restaurantName: "TableGift", tables: [], showDemoQr: false };
    }
    if (!e.SUPABASE_URL || !e.SUPABASE_SERVICE_ROLE_KEY) {
      return { restaurantName: "TableGift", tables: [], showDemoQr: true };
    }
    const db = adminClient();
    const { data: restaurant } = await db
      .from("restaurants")
      .select("id,name,slug")
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();

    if (!restaurant) return { restaurantName: "TableGift", tables: [], showDemoQr: true };

    const { data: rows } = await db
      .from("tables")
      .select("id,restaurant_id,number,token_version,active")
      .eq("restaurant_id", restaurant.id)
      .eq("active", true)
      .order("number", { ascending: true });

    const issuedAt = Date.now();
    const entries: TableQrEntry[] = [];
    for (const row of rows ?? []) {
      const token = signTableToken(
        {
          restaurant_id: row.restaurant_id,
          table_id: row.id,
          token_version: row.token_version,
          issued_at: issuedAt,
        },
        e.TABLE_TOKEN_SECRET,
      );
      const path = `/r/${encodeURIComponent(restaurant.slug)}/t/${encodeURIComponent(token)}`;
      const fullUrl = `${e.NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}${path}`;
      const qrDataUrl = await QRCode.toDataURL(fullUrl, {
        margin: 2,
        width: 440,
        color: { dark: "#111827", light: "#ffffff" },
      });
      entries.push({
        id: row.id,
        number: row.number,
        path,
        fullUrl,
        qrDataUrl,
      });
    }

    return { restaurantName: restaurant.name, tables: entries, showDemoQr: true };
  } catch {
    return { restaurantName: "TableGift", tables: [], showDemoQr: true };
  }
}

export default async function Home() {
  const t = await getTranslations("home");
  const tc = await getTranslations("common");
  const { restaurantName, tables, showDemoQr } = await loadTableQrs();

  return (
    <div className="min-h-dvh bg-[radial-gradient(ellipse_at_top,_rgba(234,88,12,0.09),_transparent_55%)]">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4 sm:px-6">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-sm font-bold text-primary-foreground shadow-sm">
            TG
          </div>
          <div>
            <div className="text-base font-bold leading-tight">{tc("app_name")}</div>
            <div className="text-xs text-muted-foreground">{restaurantName}</div>
          </div>
        </div>
        <LanguageSwitcher />
      </header>

      <main className="mx-auto max-w-5xl px-4 pb-12 pt-4 sm:px-6 sm:pt-8">
        <div className="grid items-center gap-8 lg:grid-cols-12">
          <section className="flex flex-col gap-5 lg:col-span-7">
            <span className="inline-flex w-fit items-center rounded-full border bg-card px-3.5 py-1 text-xs font-semibold text-primary shadow-sm">
              {t("badge", { restaurant: restaurantName })}
            </span>

            <h1 className="text-3xl font-extrabold tracking-tight sm:text-5xl">
              {tc("scan_for_menu")}
            </h1>

            <p className="max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
              {t("subtitle")}
            </p>

            <div className="grid gap-3 pt-2 sm:grid-cols-3">
              <div className="rounded-xl border bg-card p-4 shadow-sm">
                <h2 className="text-sm font-semibold">{t("step1_title")}</h2>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{t("step1_desc")}</p>
              </div>
              <div className="rounded-xl border bg-card p-4 shadow-sm">
                <h2 className="text-sm font-semibold">{t("step2_title")}</h2>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{t("step2_desc")}</p>
              </div>
              <div className="rounded-xl border bg-card p-4 shadow-sm">
                <h2 className="text-sm font-semibold">{t("step3_title")}</h2>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{t("step3_desc")}</p>
              </div>
            </div>
          </section>

          {showDemoQr ? (
            <section className="lg:col-span-5">
              <HomeQrShowcase tables={tables} />
            </section>
          ) : (
            <section className="lg:col-span-5">
              <div className="rounded-2xl border bg-card p-6 text-center shadow-sm">
                <h2 className="text-xl font-bold">{tc("scan_for_menu")}</h2>
                <p className="mt-2 text-sm text-muted-foreground">{t("subtitle")}</p>
              </div>
            </section>
          )}
        </div>

        <footer className="mt-12 flex flex-wrap items-center justify-between gap-4 border-t pt-6 text-sm text-muted-foreground">
          <div className="flex flex-wrap items-center gap-4">
            <Link href="/staff/login" className="font-medium text-foreground hover:text-primary hover:underline">
              {t("staff_portal")}
            </Link>
            <Link href="/admin" className="font-medium text-foreground hover:text-primary hover:underline">
              {t("admin_dashboard")}
            </Link>
            <Link href="/privacy" className="hover:text-foreground hover:underline">
              {t("privacy")}
            </Link>
          </div>
          <span className="text-xs">{tc("allergen_disclaimer")}</span>
        </footer>
      </main>
    </div>
  );
}
