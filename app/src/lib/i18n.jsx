import React, { createContext, useContext } from "react";

/**
 * Panel localization (owner request 2026-12-24).
 *
 * Every user-visible chrome string in the panel lives in DICT below —
 * user DATA (lead names, summaries, tenant-custom stage labels, activity
 * text written at intake) is never translated. The signed-in user's
 * language is stored on their users/{uid} doc (`language` field); the
 * panel asks once at first login and the choice can be changed anytime
 * from the sidebar / login-screen switcher.
 *
 * Adding a language = one more entry in LANGUAGES + one more dictionary
 * object. Nothing else changes.
 */

export const LANGUAGES = [
  { id: "en", label: "English" },
  { id: "tr", label: "Türkçe" },
];

export const LANGUAGE_IDS = LANGUAGES.map((l) => l.id);

export const DEFAULT_LANGUAGE = "en";

const en = {
  // common
  "loading": "Loading…",
  "signOut": "Sign out",
  "signIn": "Sign in",
  "signingIn": "Signing in…",
  "email": "Email",
  "password": "Password",
  "language": "Language",
  "cancel": "Cancel",
  "save": "Save",
  "saving": "Saving…",
  "close": "Close",
  "yes": "Yes",
  "no": "No",
  "selectPlaceholder": "Select…",

  // app shell
  "membershipLoadError": "Could not load your account membership.",
  "leadsLoadError": "Could not load leads. Check your connection and access.",
  "notLinkedTitle": "Your account is not linked to a business yet.",
  "notLinkedHelp": "An admin must create a users/{uid} document with a tenantId for this account (see README → Setup).",
  "nav.pipeline": "Pipeline",
  "nav.allLeads": "All leads",
  "leadsCount": "{filtered} of {total} leads",
  "leadsFilteredSuffix": " — filtered by your search",
  "searchPlaceholder": "Search name, business or phone…",
  "addLead": "+ Add lead",
  "langPrompt": "What's your native language?",

  // login
  "loginSub": "Qualified leads only. Sign in to your pipeline.",
  "signInError": "Sign-in failed. Check the email and password.",

  // board + cards
  "card.unnamed": "Unnamed",
  "card.next": "Next:",
  "card.optedOut": "OPTED OUT",
  "card.moveStageAria": "Move stage",
  "card.moveTo": "Move to: {label}",
  "board.noLeads": "No leads",
  "board.unknownStage": "Unknown stage ({id})",
  "board.stagesButton": "Stages",
  "board.manageStagesAria": "Manage stages",
  "board.pipelineAria": "Pipeline stage",

  // stage manager
  "sm.title": "Pipeline stages",
  "sm.intro": "Rename, reorder, add or delete columns. Changes apply to your whole team right away.",
  "sm.stageNameAria": "Stage name",
  "sm.moveUp": "Move up",
  "sm.moveDown": "Move down",
  "sm.delete": "Delete",
  "sm.lastStageTitle": "The last stage cannot be deleted",
  "sm.newStagePlaceholder": "New stage name — e.g. Follow-up",
  "sm.positionAria": "Position",
  "sm.atEnd": "At the end",
  "sm.before": "Before: {label}",
  "sm.addStage": "Add stage",
  "sm.done": "Done",
  "sm.enterStageName": "Enter a stage name.",
  "sm.stageNameExists": "A stage with that name already exists.",
  "sm.saveFailed": "Could not save. Please try again.",
  "sm.deleteFailed": "Could not delete the stage. Please try again.",
  "sm.deleteTitle": "Delete “{label}”?",
  "sm.deleteHasLeads": "This stage has {count} leads. They are not deleted — they move to the stage you pick:",
  "sm.deleteEmpty": "This stage is empty. Deleting it only removes the column.",
  "sm.moveLeadsAria": "Move leads to",
  "sm.newStageWarning": "Heads-up: new leads arrive into “New”. Without that column they will land in an “Unknown stage” column until you add “New” back.",
  "sm.deleting": "Deleting…",
  "sm.deleteStageConfirm": "Delete stage",

  // lead scoring settings
  "scoring.title": "Lead scoring",
  "scoring.intro": "You set the bar for what counts as an A (best) lead. Spam, job seekers, vendors and contacts with no phone or email are always filtered out.",
  "scoring.aMaxMonths": "An A lead must start within (months)",
  "scoring.requireDM": "Must be the decision-maker",
  "scoring.requireContact": "Must have complete contact info",
  "scoring.outOfArea": "If the lead is outside our service area",
  "scoring.serviceNotOffered": "If the lead asks for a service we don't offer",
  "scoring.reject": "Reject (not a lead)",
  "scoring.keepB": "Keep as a B lead",
  "scoring.saveFailed": "Could not save the scoring settings. Please try again.",

  // list
  "list.name": "Name",
  "list.business": "Business",
  "list.service": "Service",
  "list.area": "Area",
  "list.source": "Source",
  "list.score": "Score",
  "list.stage": "Stage",
  "list.age": "Age",
  "list.phone": "Phone",
  "list.noMatch": "No leads match.",

  // lead detail
  "detail.unnamedLead": "Unnamed lead",
  "detail.created": "created",
  "detail.lead": "Lead",
  "detail.score": "Score",
  "detail.stage": "Stage",
  "detail.lossReason": "Loss reason",
  "detail.service": "Service",
  "detail.area": "Area",
  "detail.timing": "Timing",
  "detail.decisionMaker": "Decision-maker",
  "detail.hasAccess": "Has access",
  "detail.urgency": "Urgency",
  "detail.owner": "Owner",
  "detail.unassigned": "Unassigned",
  "detail.summary": "Summary",
  "detail.nextStep": "Next step",
  "detail.appointment": "Appointment",
  "detail.calendar": "Calendar",
  "detail.openEvent": "Open event",
  "detail.recording": "Recording",
  "detail.openRecording": "Open recording",
  "detail.contactConsent": "Contact & consent",
  "detail.phone": "Phone",
  "detail.email": "Email",
  "detail.language": "Language",
  "detail.consentBasis": "Consent basis",
  "detail.marketingConsent": "Marketing consent",
  "detail.marketingYes": "Yes — {date} via {channel}",
  "detail.optOut": "Opt-out",
  "detail.optedOutStrong": "OPTED OUT — do not contact",
  "detail.markOptOut": "Mark opt-out",
  "detail.optOutTitle": "Mark as opted out?",
  "detail.optOutBody": "will be marked as opted out. This stops all outreach and cannot be undone from here.",
  "detail.optOutConfirm": "Mark opt-out",
  "detail.deleteLabel": "Delete",
  "detail.deleteLead": "Delete lead",
  "detail.deleteNote": "Permanent — removes the lead, its activity and call records.",
  "detail.deleteTitle": "Delete this lead?",
  "detail.thisLead": "This lead",
  "detail.deleteBody": "will be permanently deleted, together with its activity history and call records. This cannot be undone.",
  "detail.deleting": "Deleting…",
  "detail.deletePermanently": "Delete permanently",
  "detail.deleteError": "Could not delete this lead. Please try again.",
  "detail.activity": "Activity",
  "detail.notePlaceholder": "Add a note…",
  "detail.addNote": "Add note",
  "detail.noActivity": "No activity yet.",
  "detail.trackerAria": "Pipeline stage",
  "detail.moveToTitle": "Move to {label}",

  // transcript / source / translate
  "tr.view": "View transcript",
  "tr.hide": "Hide transcript",
  "tr.noTurns": "No transcript turns were captured for this call.",
  "tr.loading": "Loading transcript…",
  "tr.notConfigured": "Transcript fetch is not configured yet.",
  "tr.error": "Could not load the transcript.",
  "tr.agent": "Agent",
  "tr.caller": "Caller",
  "tr.assistant": "Assistant",
  "tr.customer": "Customer",
  "src.view": "View source",
  "src.hide": "Hide source",
  "src.noMessages": "No messages were captured for this conversation.",
  "src.from": "From",
  "src.subject": "Subject",
  "src.date": "Date",
  "tx.to": "Translate to {lang}",
  "tx.showOriginal": "Show original",
  "tx.showTranslation": "Show translation",
  "tx.translating": "Translating…",
  "tx.error": "Could not translate. Please try again.",

  // lead form
  "form.title": "Add lead",
  "form.duplicatePrefix": "This contact already exists:",
  "form.duplicateSuffix": "No new lead was created.",
  "form.openExisting": "Open existing lead",
  "form.nameRequired": "Name is required.",
  "form.contactRequired": "At least one contact channel (phone or email) is required.",
  "form.scoreReasonRequired": "Score reason is required — every score must be explainable.",
  "form.saveError": "Could not save the lead. Try again.",
  "form.name": "Name *",
  "form.businessName": "Business name",
  "form.phone": "Phone",
  "form.email": "Email",
  "form.service": "Service",
  "form.area": "Area",
  "form.timing": "Timing",
  "form.decisionMaker": "Decision-maker",
  "form.unknown": "Unknown",
  "form.budgetSignal": "Budget signal",
  "form.budgetYes": "Yes",
  "form.budgetRange": "Gave a range",
  "form.budgetNo": "No",
  "form.urgency": "Urgency",
  "form.urgencyNormal": "Normal",
  "form.urgencySoon": "Soon",
  "form.urgencyUrgent": "Urgent",
  "form.score": "Score",
  "form.owner": "Owner",
  "form.scoreReason": "Score reason *",
  "form.scoreReasonPlaceholder": "One line — why this score",
  "form.needSummary": "Need summary",
  "form.nextStep": "Next step",
  "form.nextStepPlaceholder": "e.g. Call back tomorrow 10:00",
  "form.sourceDetail": "How did they hear about us?",
  "form.language": "Language",
  "form.marketingConsentLabel": "Marketing consent given (CASL) — may receive occasional content/offers",
  "form.saveLead": "Save lead",

  // controlled-list labels (defaults only — tenant/user data is not translated)
  "stage.new": "New",
  "stage.contacted": "Contacted",
  "stage.appointment": "Appointment Booked",
  "stage.proposal": "Proposal Sent",
  "stage.won": "Won",
  "stage.lost": "Lost",
  "stage.nurture": "Nurture",
  "service.website-design": "Website Design",
  "service.local-seo": "Local SEO",
  "service.google-maps-seo": "Google Maps SEO",
  "service.google-ads": "Google Ads",
  "service.meta-ads": "Meta Ads",
  "service.social-media": "Social Media Management",
  "service.ai-receptionist": "AI Receptionist",
  "service.branding": "Branding",
  "service.other": "Other",
  "source.voice": "Phone (AI)",
  "source.whatsapp": "WhatsApp",
  "source.site": "Website",
  "source.email": "Email",
  "source.manual": "Manual",
  "source.referral": "Referral",
  "timing.immediate": "Immediately / this month",
  "timing.1-3-months": "Within 1–3 months",
  "timing.3-6-months": "3–6 months",
  "timing.6-plus-months": "6+ months",
  "timing.exploring": "Just exploring",
  "timing.unknown": "Unknown",
  "loss.Price": "Price",
  "loss.Timing": "Timing",
  "loss.Went with competitor": "Went with competitor",
  "loss.Unreachable": "Unreachable",
  "loss.Not a fit": "Not a fit",
  "loss.No response": "No response",
  "loss.Other": "Other",

  // lead age
  "age.minutes": "{n}m old",
  "age.hours": "{n}h old",
  "age.days": "{n}d old",
};

const tr = {
  // common
  "loading": "Yükleniyor…",
  "signOut": "Çıkış yap",
  "signIn": "Giriş yap",
  "signingIn": "Giriş yapılıyor…",
  "email": "E-posta",
  "password": "Şifre",
  "language": "Dil",
  "cancel": "Vazgeç",
  "save": "Kaydet",
  "saving": "Kaydediliyor…",
  "close": "Kapat",
  "yes": "Evet",
  "no": "Hayır",
  "selectPlaceholder": "Seçin…",

  // app shell
  "membershipLoadError": "Hesap üyeliğiniz yüklenemedi.",
  "leadsLoadError": "Lead'ler yüklenemedi. Bağlantınızı ve erişiminizi kontrol edin.",
  "notLinkedTitle": "Hesabınız henüz bir işletmeye bağlı değil.",
  "notLinkedHelp": "Bir yöneticinin bu hesap için users/{uid} belgesini tenantId ile oluşturması gerekiyor (bkz. README → Kurulum).",
  "nav.pipeline": "Pipeline",
  "nav.allLeads": "Tüm Lead'ler",
  "leadsCount": "{total} lead içinden {filtered} tanesi",
  "leadsFilteredSuffix": " — aramanıza göre filtrelendi",
  "searchPlaceholder": "İsim, işletme veya telefon ara…",
  "addLead": "+ Lead ekle",
  "langPrompt": "Ana diliniz nedir?",

  // login
  "loginSub": "Sadece nitelikli lead'ler. Pipeline'ınızı görmek için giriş yapın.",
  "signInError": "Giriş başarısız. E-posta ve şifrenizi kontrol edin.",

  // board + cards
  "card.unnamed": "İsimsiz",
  "card.next": "Sonraki adım:",
  "card.optedOut": "İLETİŞİM İSTEMİYOR",
  "card.moveStageAria": "Aşamayı değiştir",
  "card.moveTo": "Şuna taşı: {label}",
  "board.noLeads": "Lead yok",
  "board.unknownStage": "Bilinmeyen aşama ({id})",
  "board.stagesButton": "Aşamalar",
  "board.manageStagesAria": "Aşamaları yönet",
  "board.pipelineAria": "Pipeline aşaması",

  // stage manager
  "sm.title": "Pipeline aşamaları",
  "sm.intro": "Sütunları yeniden adlandırın, sıralayın, ekleyin veya silin. Değişiklikler tüm ekibinize hemen yansır.",
  "sm.stageNameAria": "Aşama adı",
  "sm.moveUp": "Yukarı taşı",
  "sm.moveDown": "Aşağı taşı",
  "sm.delete": "Sil",
  "sm.lastStageTitle": "Son aşama silinemez",
  "sm.newStagePlaceholder": "Yeni aşama adı — örn. Takip",
  "sm.positionAria": "Konum",
  "sm.atEnd": "En sona",
  "sm.before": "Öncesine: {label}",
  "sm.addStage": "Aşama ekle",
  "sm.done": "Bitti",
  "sm.enterStageName": "Bir aşama adı girin.",
  "sm.stageNameExists": "Bu isimde bir aşama zaten var.",
  "sm.saveFailed": "Kaydedilemedi. Lütfen tekrar deneyin.",
  "sm.deleteFailed": "Aşama silinemedi. Lütfen tekrar deneyin.",
  "sm.deleteTitle": "“{label}” silinsin mi?",
  "sm.deleteHasLeads": "Bu aşamada {count} lead var. Silinmezler — seçtiğiniz aşamaya taşınırlar:",
  "sm.deleteEmpty": "Bu aşama boş. Silmek yalnızca sütunu kaldırır.",
  "sm.moveLeadsAria": "Lead'leri şuraya taşı",
  "sm.newStageWarning": "Dikkat: yeni lead'ler “Yeni” aşamasına gelir. Bu sütun olmadan, siz “Yeni”yi geri ekleyene kadar “Bilinmeyen aşama” sütununa düşerler.",
  "sm.deleting": "Siliniyor…",
  "sm.deleteStageConfirm": "Aşamayı sil",

  // lead scoring settings
  "scoring.title": "Lead kalitesi",
  "scoring.intro": "A (en kaliteli) lead sayılmanın kurallarını siz belirlersiniz. Spam, iş arayanlar, satıcılar ve telefon ya da e-postası olmayanlar her zaman elenir.",
  "scoring.aMaxMonths": "A lead en geç kaç ay içinde başlamalı",
  "scoring.requireDM": "Karar verici olması şart",
  "scoring.requireContact": "İletişim bilgisi eksiksiz olmalı",
  "scoring.outOfArea": "Lead hizmet bölgemizin dışındaysa",
  "scoring.serviceNotOffered": "Lead sunmadığımız bir hizmet isterse",
  "scoring.reject": "Reddet (lead sayma)",
  "scoring.keepB": "B lead olarak tut",
  "scoring.saveFailed": "Kalite ayarları kaydedilemedi. Lütfen tekrar deneyin.",

  // list
  "list.name": "İsim",
  "list.business": "İşletme",
  "list.service": "Hizmet",
  "list.area": "Bölge",
  "list.source": "Kaynak",
  "list.score": "Skor",
  "list.stage": "Aşama",
  "list.age": "Süre",
  "list.phone": "Telefon",
  "list.noMatch": "Eşleşen lead yok.",

  // lead detail
  "detail.unnamedLead": "İsimsiz lead",
  "detail.created": "oluşturuldu",
  "detail.lead": "Lead",
  "detail.score": "Skor",
  "detail.stage": "Aşama",
  "detail.lossReason": "Kaybetme nedeni",
  "detail.service": "Hizmet",
  "detail.area": "Bölge",
  "detail.timing": "Zamanlama",
  "detail.decisionMaker": "Karar verici",
  "detail.hasAccess": "Erişimi var",
  "detail.urgency": "Aciliyet",
  "detail.owner": "Sorumlu",
  "detail.unassigned": "Atanmadı",
  "detail.summary": "Özet",
  "detail.nextStep": "Sonraki adım",
  "detail.appointment": "Randevu",
  "detail.calendar": "Takvim",
  "detail.openEvent": "Etkinliği aç",
  "detail.recording": "Kayıt",
  "detail.openRecording": "Kaydı aç",
  "detail.contactConsent": "İletişim ve izin",
  "detail.phone": "Telefon",
  "detail.email": "E-posta",
  "detail.language": "Dil",
  "detail.consentBasis": "İzin dayanağı",
  "detail.marketingConsent": "Pazarlama izni",
  "detail.marketingYes": "Evet — {date}, {channel} ile",
  "detail.optOut": "İletişim tercihi",
  "detail.optedOutStrong": "İLETİŞİM İSTEMİYOR — ulaşmayın",
  "detail.markOptOut": "İletişimi kapat",
  "detail.optOutTitle": "İletişim kapatılsın mı?",
  "detail.optOutBody": "iletişim istemiyor olarak işaretlenecek. Bu, tüm ulaşımı durdurur ve buradan geri alınamaz.",
  "detail.optOutConfirm": "İletişimi kapat",
  "detail.deleteLabel": "Silme",
  "detail.deleteLead": "Lead'i sil",
  "detail.deleteNote": "Kalıcıdır — lead'i, etkinliklerini ve arama kayıtlarını siler.",
  "detail.deleteTitle": "Bu lead silinsin mi?",
  "detail.thisLead": "Bu lead",
  "detail.deleteBody": "kalıcı olarak silinecek; etkinlik geçmişi ve arama kayıtları da birlikte silinir. Bu işlem geri alınamaz.",
  "detail.deleting": "Siliniyor…",
  "detail.deletePermanently": "Kalıcı olarak sil",
  "detail.deleteError": "Bu lead silinemedi. Lütfen tekrar deneyin.",
  "detail.activity": "Etkinlik",
  "detail.notePlaceholder": "Not ekleyin…",
  "detail.addNote": "Not ekle",
  "detail.noActivity": "Henüz etkinlik yok.",
  "detail.trackerAria": "Pipeline aşaması",
  "detail.moveToTitle": "{label} aşamasına taşı",

  // transcript / source / translate
  "tr.view": "Transkripti gör",
  "tr.hide": "Transkripti gizle",
  "tr.noTurns": "Bu arama için transkript kaydı yok.",
  "tr.loading": "Transkript yükleniyor…",
  "tr.notConfigured": "Transkript getirme henüz yapılandırılmadı.",
  "tr.error": "Transkript yüklenemedi.",
  "tr.agent": "Temsilci",
  "tr.caller": "Arayan",
  "tr.assistant": "Asistan",
  "tr.customer": "Müşteri",
  "src.view": "Kaynağı gör",
  "src.hide": "Kaynağı gizle",
  "src.noMessages": "Bu konuşma için mesaj kaydı yok.",
  "src.from": "Gönderen",
  "src.subject": "Konu",
  "src.date": "Tarih",
  "tx.to": "{lang} diline çevir",
  "tx.showOriginal": "Orijinali göster",
  "tx.showTranslation": "Çeviriyi göster",
  "tx.translating": "Çevriliyor…",
  "tx.error": "Çeviri yapılamadı. Lütfen tekrar deneyin.",

  // lead form
  "form.title": "Lead ekle",
  "form.duplicatePrefix": "Bu kişi zaten kayıtlı:",
  "form.duplicateSuffix": "Yeni lead oluşturulmadı.",
  "form.openExisting": "Mevcut lead'i aç",
  "form.nameRequired": "İsim zorunludur.",
  "form.contactRequired": "En az bir iletişim kanalı (telefon veya e-posta) gereklidir.",
  "form.scoreReasonRequired": "Skor açıklaması zorunludur — her skor açıklanabilmelidir.",
  "form.saveError": "Lead kaydedilemedi. Tekrar deneyin.",
  "form.name": "İsim *",
  "form.businessName": "İşletme adı",
  "form.phone": "Telefon",
  "form.email": "E-posta",
  "form.service": "Hizmet",
  "form.area": "Bölge",
  "form.timing": "Zamanlama",
  "form.decisionMaker": "Karar verici",
  "form.unknown": "Bilinmiyor",
  "form.budgetSignal": "Bütçe sinyali",
  "form.budgetYes": "Var",
  "form.budgetRange": "Aralık verdi",
  "form.budgetNo": "Yok",
  "form.urgency": "Aciliyet",
  "form.urgencyNormal": "Normal",
  "form.urgencySoon": "Yakında",
  "form.urgencyUrgent": "Acil",
  "form.score": "Skor",
  "form.owner": "Sorumlu",
  "form.scoreReason": "Skor açıklaması *",
  "form.scoreReasonPlaceholder": "Tek satır — bu skor neden",
  "form.needSummary": "İhtiyaç özeti",
  "form.nextStep": "Sonraki adım",
  "form.nextStepPlaceholder": "örn. Yarın 10:00'da geri ara",
  "form.sourceDetail": "Bizi nereden duydular?",
  "form.language": "Dil",
  "form.marketingConsentLabel": "Pazarlama izni verildi (CASL) — ara sıra içerik/teklif alabilir",
  "form.saveLead": "Lead'i kaydet",

  // controlled-list labels (defaults only — tenant/user data is not translated)
  "stage.new": "Yeni",
  "stage.contacted": "İletişim Kuruldu",
  "stage.appointment": "Randevu Alındı",
  "stage.proposal": "Teklif Gönderildi",
  "stage.won": "Kazanıldı",
  "stage.lost": "Kaybedildi",
  "stage.nurture": "Takipte",
  "service.website-design": "Web Sitesi Tasarımı",
  "service.local-seo": "Yerel SEO",
  "service.google-maps-seo": "Google Haritalar SEO",
  "service.google-ads": "Google Reklamları",
  "service.meta-ads": "Meta Reklamları",
  "service.social-media": "Sosyal Medya Yönetimi",
  "service.ai-receptionist": "Yapay Zeka Resepsiyonisti",
  "service.branding": "Markalaşma",
  "service.other": "Diğer",
  "source.voice": "Telefon (Yapay Zeka)",
  "source.whatsapp": "WhatsApp",
  "source.site": "Web Sitesi",
  "source.email": "E-posta",
  "source.manual": "Manuel",
  "source.referral": "Tavsiye",
  "timing.immediate": "Hemen / bu ay",
  "timing.1-3-months": "1–3 ay içinde",
  "timing.3-6-months": "3–6 ay",
  "timing.6-plus-months": "6+ ay",
  "timing.exploring": "Sadece araştırıyor",
  "timing.unknown": "Bilinmiyor",
  "loss.Price": "Fiyat",
  "loss.Timing": "Zamanlama",
  "loss.Went with competitor": "Rakibi seçti",
  "loss.Unreachable": "Ulaşılamadı",
  "loss.Not a fit": "Uygun değil",
  "loss.No response": "Yanıt yok",
  "loss.Other": "Diğer",

  // lead age
  "age.minutes": "{n} dk önce",
  "age.hours": "{n} sa önce",
  "age.days": "{n} gün önce",
};

export const DICT = { en, tr };

/** Look up a string in the given language (falls back to English, then the key). */
export function translate(lang, key, vars) {
  let s = (DICT[lang] && DICT[lang][key]) ?? DICT.en[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      s = s.split(`{${k}}`).join(String(v));
    }
  }
  return s;
}

/** A t() bound to one language: t(key, vars?). */
export const tFor = (lang) => (key, vars) => translate(lang, key, vars);

/** t() with an explicit fallback when the key is not in the dictionary. */
export function labelOr(t, key, fallback) {
  const v = t(key);
  return v === key ? fallback : v;
}

export const LangContext = createContext({
  lang: DEFAULT_LANGUAGE,
  t: tFor(DEFAULT_LANGUAGE),
  setLang: () => {},
});

export const useLang = () => useContext(LangContext);

/** Language <select> used in the sidebar and on the login screen. */
export function LanguageSwitcher({ className }) {
  const { lang, setLang, t } = useLang();
  return (
    <select
      className={className || "lang-select"}
      aria-label={t("language")}
      value={lang}
      onChange={(e) => setLang(e.target.value)}
    >
      {LANGUAGES.map((l) => (
        <option key={l.id} value={l.id}>{l.label}</option>
      ))}
    </select>
  );
}
