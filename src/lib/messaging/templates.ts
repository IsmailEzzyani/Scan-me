// WhatsApp template drafts (en/ar/fr). One approved version per language per template. (spec section 9)
// Marketing templates include a "Stop offers" quick-reply button. Params are positional {{1}}.. no line breaks.

import type { Locale } from "@/lib/domain/types";
import type { MessageCategory } from "@/lib/domain/types";

export interface WaTemplate {
  key: string;
  category: MessageCategory;
  /** draft until a human submits to Meta + approves; surfaced in admin */
  approval_status: "draft" | "submitted" | "approved";
  body: Record<Locale, string>;
  variables: string[];
  trigger: string;
  /** marketing templates get a Stop-offers quick reply */
  stop_offers_button?: boolean;
}

export const STOP_OFFERS_LABEL: Record<Locale, string> = { en: "Stop offers", ar: "إيقاف العروض", fr: "Arrêter les offres" };

export const TEMPLATES: WaTemplate[] = [
  {
    key: "otp_verify",
    category: "authentication",
    approval_status: "draft",
    variables: ["code"],
    trigger: "phone verification (OTP); standard authentication template + copy-code button",
    body: {
      en: "{{1}} is your verification code.",
      ar: "{{1}} رمز التحقق الخاص بك.",
      fr: "{{1}} est votre code de vérification.",
    },
  },
  {
    key: "gift_code_delivery",
    category: "utility",
    approval_status: "draft",
    variables: ["name", "offer", "code", "valid_from", "valid_to", "wallet_url"],
    trigger: "after OTP success; gift issued (no marketing consent needed; no promo content)",
    body: {
      en: "Hi {{1}}, your {{2}} code is {{3}}. Valid from {{4}} to {{5}}. Show this code to your waiter. Your wallet: {{6}}",
      ar: "مرحباً {{1}}، رمز {{2}} الخاص بك هو {{3}}. صالح من {{4}} إلى {{5}}. أظهر هذا الرمز للنادل. محفظتك: {{6}}",
      fr: "Bonjour {{1}}, votre code {{2}} est {{3}}. Valable du {{4}} au {{5}}. Montrez ce code à votre serveur. Votre portefeuille : {{6}}",
    },
  },
  {
    key: "gift_reminder_1",
    category: "marketing",
    approval_status: "draft",
    stop_offers_button: true,
    variables: ["name", "restaurant", "until", "code", "wallet_url"],
    trigger: "gift_issued -> D+5 (cancel if redeemed/expired)",
    body: {
      en: "Hi {{1}}, your free appetizer at {{2}} is ready and waiting 🎁 Use it any day until {{3}}. See your code: {{4}}",
      ar: "مرحباً {{1}}، مقبلتك المجانية في {{2}} بانتظارك 🎁 استخدمها أي يوم حتى {{3}}. رمزك: {{4}}",
      fr: "Bonjour {{1}}, votre entrée offerte chez {{2}} vous attend 🎁 Utilisez-la n'importe quel jour jusqu'au {{3}}. Votre code : {{4}}",
    },
  },
  {
    key: "gift_reminder_2",
    category: "marketing",
    approval_status: "draft",
    stop_offers_button: true,
    variables: ["name", "days_left", "restaurant", "code", "wallet_url"],
    trigger: "gift_issued -> D+12 (cancel if redeemed/expired)",
    body: {
      en: "{{1}}, only {{2}} days left to enjoy your free appetizer at {{3}}. Your code: {{4}}",
      ar: "{{1}}، بقي {{2}} يوماً للاستمتاع بمقبلتك المجانية في {{3}}. رمزك: {{4}}",
      fr: "{{1}}, plus que {{2}} jours pour profiter de votre entrée offerte chez {{3}}. Votre code : {{4}}",
    },
  },
  {
    key: "birthday_offer",
    category: "marketing",
    approval_status: "draft",
    stop_offers_button: true,
    variables: ["name", "benefit", "restaurant", "from", "to", "code"],
    trigger: "daily 09:00 local; birthday_lead_days before birthday; once per year",
    body: {
      en: "Happy early birthday {{1}} 🎂 Enjoy {{2}} off your meal at {{3}} from {{4}} to {{5}}. Your code: {{6}}",
      ar: "كل عام وأنت بخير مبكراً {{1}} 🎂 استمتع بخصم {{2}} على وجبتك في {{3}} من {{4}} إلى {{5}}. رمزك: {{6}}",
      fr: "Bon anniversaire à l'avance {{1}} 🎂 Profitez de {{2}} de réduction sur votre repas chez {{3}} du {{4}} au {{5}}. Votre code : {{6}}",
    },
  },
  {
    key: "referral_invite",
    category: "marketing",
    approval_status: "draft",
    stop_offers_button: true,
    variables: ["restaurant", "name", "reward", "referral_url"],
    trigger: "gift_redeemed -> +2h",
    body: {
      en: "Thanks for visiting {{1}}, {{2}}! Invite a friend: they get a free appetizer and you get {{3}} off after their visit. Share your link: {{4}}",
      ar: "شكراً لزيارتك {{1}} يا {{2}}! ادعُ صديقاً: يحصل على مقبلة مجانية وتحصل أنت على خصم {{3}} بعد زيارته. شارك رابطك: {{4}}",
      fr: "Merci pour votre visite chez {{1}}, {{2}} ! Invitez un ami : il reçoit une entrée offerte et vous {{3}} de réduction après sa visite. Partagez votre lien : {{4}}",
    },
  },
  {
    key: "referral_reward",
    category: "marketing",
    approval_status: "draft",
    stop_offers_button: true,
    variables: ["restaurant", "benefit", "until", "code"],
    trigger: "friend_redeemed -> referral reward issued (only after friend's gift redeemed)",
    body: {
      en: "Your friend just visited {{1}}! You earned {{2}} off, valid until {{3}}. Your code: {{4}}",
      ar: "زار صديقك للتو {{1}}! حصلت على خصم {{2}} حتى {{3}}. رمزك: {{4}}",
      fr: "Votre ami vient de visiter {{1}} ! Vous avez gagné {{2}} de réduction jusqu'au {{3}}. Votre code : {{4}}",
    },
  },
  {
    key: "feedback_request",
    category: "marketing",
    approval_status: "draft",
    stop_offers_button: true,
    variables: ["restaurant", "name", "url"],
    trigger: "order_submitted -> +feedback_message_delay_minutes (only if not already given; marketing consent)",
    body: {
      en: "Thanks for dining at {{1}}, {{2}}. How was your visit? It takes 20 seconds: {{3}}",
      ar: "شكراً لتناولك الطعام في {{1}} يا {{2}}. كيف كانت زيارتك؟ يستغرق 20 ثانية: {{3}}",
      fr: "Merci d'avoir dîné chez {{1}}, {{2}}. Comment s'est passée votre visite ? Cela prend 20 secondes : {{3}}",
    },
  },
  {
    key: "winback",
    category: "marketing",
    approval_status: "draft",
    stop_offers_button: true,
    variables: ["restaurant", "name", "benefit", "until", "code"],
    trigger: "optional winback (disabled by default); winback_after_days 30-45",
    body: {
      en: "We miss you at {{1}}, {{2}}! Enjoy {{3}} on your next visit until {{4}}. Your code: {{5}}",
      ar: "اشتقنا إليك في {{1}} يا {{2}}! استمتع بـ{{3}} في زيارتك القادمة حتى {{4}}. رمزك: {{5}}",
      fr: "Vous nous manquez chez {{1}}, {{2}} ! Profitez de {{3}} à votre prochaine visite jusqu'au {{4}}. Votre code : {{5}}",
    },
  },
  {
    key: "staff_new_order",
    category: "utility",
    approval_status: "draft",
    variables: ["order_number", "table", "items", "notes", "allergy", "ack"],
    trigger: "order submitted; to each staff number (or group later). NO customer PII.",
    body: {
      en: "New order {{1}} | Table {{2}} | {{3}} | Notes: {{4}} | Allergy: {{5}} | Reply OK {{1}} to confirm",
      ar: "طلب جديد {{1}} | طاولة {{2}} | {{3}} | ملاحظات: {{4}} | حساسية: {{5}} | رد بـ تم {{1}} للتأكيد",
      fr: "Nouvelle commande {{1}} | Table {{2}} | {{3}} | Notes : {{4}} | Allergie : {{5}} | Répondez REÇU {{1}} pour confirmer",
    },
  },
  {
    key: "manager_low_rating",
    category: "utility",
    approval_status: "draft",
    variables: ["rating", "table", "comment"],
    trigger: "feedback rating 1-2 -> optional manager alert (utility; no customer PII)",
    body: {
      en: "Low rating ({{1}}/5) from table {{2}}: {{3}}",
      ar: "تقييم منخفض ({{1}}/5) من الطاولة {{2}}: {{3}}",
      fr: "Note basse ({{1}}/5) à la table {{2}} : {{3}}",
    },
  },
];

export function getTemplate(key: string): WaTemplate | undefined {
  return TEMPLATES.find((t) => t.key === key);
}

/** Render a template body with positional params for mock/email/preview. */
export function renderTemplate(key: string, locale: Locale, params: string[]): string {
  const t = getTemplate(key);
  if (!t) return params.join(" ");
  let body = t.body[locale] ?? t.body.en;
  params.forEach((p, idx) => {
    body = body.replace(new RegExp(`\\{\\{${idx + 1}\\}\\}`, "g"), p.replace(/[\n\r\t]+/g, " "));
  });
  return body;
}

export function templateLanguage(locale: Locale): Locale {
  return locale;
}
