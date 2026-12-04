import { getTranslations } from "next-intl/server";
import { AppShell } from "@/components/AppShell";

export default async function PrivacyPage() {
  const t = await getTranslations("legal");
  return (
    <AppShell allergen={false}>
      <article className="py-4">
        <h1 className="mb-3 text-2xl font-bold">{t("privacy_title")}</h1>
        <p className="rounded-md bg-accent p-3 text-sm">{t("draft_notice")}</p>
        <p className="mt-3 text-sm">{t("privacy_body")}</p>
      </article>
    </AppShell>
  );
}
