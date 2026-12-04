"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

export interface TableQrEntry {
  id: string;
  number: string;
  path: string;
  fullUrl: string;
  qrDataUrl: string;
}

export function HomeQrShowcase({ tables }: { tables: TableQrEntry[] }) {
  const t = useTranslations("home");
  const tc = useTranslations("common");
  const [selectedId, setSelectedId] = useState<string>(tables[0]?.id ?? "");

  const current = tables.find((tbl) => tbl.id === selectedId) ?? tables[0];

  if (!current) {
    return (
      <div className="rounded-2xl border bg-card p-6 text-center shadow-sm">
        <p className="text-sm text-muted-foreground">{t("no_tables")}</p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border bg-card p-6 shadow-md">
      <div className="flex flex-col items-center text-center">
        <span className="inline-flex items-center rounded-full bg-secondary px-3 py-1 text-xs font-semibold text-primary">
          {tc("scan_for_menu")}
        </span>
        <h2 className="mt-3 text-xl font-bold tracking-tight">
          {t("scan_card_title", { table: current.number })}
        </h2>
        <p className="mt-1 max-w-xs text-sm text-muted-foreground">
          {t("scan_card_hint")}
        </p>

        <div className="my-5 rounded-2xl border bg-white p-3 shadow-sm">
          <img
            src={current.qrDataUrl}
            alt={t("scan_card_title", { table: current.number })}
            width={220}
            height={220}
            className="block h-[220px] w-[220px]"
          />
        </div>

        {tables.length > 1 ? (
          <div className="mb-5 w-full">
            <p className="mb-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              {t("select_table")}
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              {tables.map((tbl) => (
                <button
                  key={tbl.id}
                  type="button"
                  onClick={() => setSelectedId(tbl.id)}
                  className={`tap rounded-full border px-3.5 py-1.5 text-sm font-medium transition ${
                    tbl.id === current.id
                      ? "border-primary bg-primary text-primary-foreground shadow-sm"
                      : "bg-background hover:bg-secondary"
                  }`}
                >
                  #{tbl.number}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <Link href={current.path} className="w-full">
          <Button size="lg" className="w-full text-base shadow-sm">
            {t("open_table", { table: current.number })}
          </Button>
        </Link>
      </div>
    </div>
  );
}
