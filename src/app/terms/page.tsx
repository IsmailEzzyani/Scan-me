import { getTranslations } from "next-intl/server";
import { AppShell } from "@/components/AppShell";

export default async function TermsPage() {
  const t = await getTranslations("legal");
  return (
    <AppShell allergen={false}>
      <article className="py-4">
        <h1 className="mb-3 text-2xl font-bold">{t("terms_title")}</h1>
        <p className="rounded-md bg-accent p-3 text-sm">{t("draft_notice")}</p>
        <p className="mt-3 text-sm">{t("terms_body")}</p>
      </article>
    </AppShell>
  );
}
