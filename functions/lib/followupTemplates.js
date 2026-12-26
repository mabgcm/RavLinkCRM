"use strict";

/**
 * Follow-up email templates — CRM plan §2.6, EN + TR.
 *
 * These are follow-ups about the lead's OWN request (they contacted us
 * first) — not marketing. Short, kind, positive. Every email carries the
 * CASL identity + unsubscribe line (plan §3): who is writing, and a free,
 * easy way to opt out.
 *
 * Shape: each key (noresponse1..3, noshow1..2, proposal1..3) is a
 * function (lead) => { subject, body } — and the same function also
 * carries .subject(lead) and .body(lead) for callers that prefer that
 * shape. Language: lead.language === "TR" -> Turkish, otherwise English.
 * Variables: name, businessName, service.
 */

function isTr(lead) {
  return String((lead && lead.language) || "").toUpperCase() === "TR";
}

function vars(lead) {
  const l = lead || {};
  return {
    name: (l.name || "").trim(),
    business: (l.businessName || "").trim(),
    service: (l.service || "").trim(),
  };
}

const CASL = {
  en: "This is Rav Link Inc. writing about your request. If you no longer wish to receive follow-up emails from us, just reply with \"unsubscribe\" and we will stop right away.",
  tr: "Bu e-postayı talebinizle ilgili olarak Rav Link Inc. gönderiyor. Artık takip e-postası almak istemiyorsanız \"abonelikten çık\" yazarak cevap vermeniz yeterli; hemen durdururuz.",
};

function makeTemplate(en, tr) {
  const render = (lead) => {
    const v = vars(lead);
    const src = isTr(lead) ? tr : en;
    return { subject: src.subject(v), body: `${src.body(v)}\n\n${isTr(lead) ? CASL.tr : CASL.en}` };
  };
  render.subject = (lead) => render(lead).subject;
  render.body = (lead) => render(lead).body;
  return render;
}

function greeting(v, lang) {
  if (lang === "tr") return v.name ? `Merhaba ${v.name},` : "Merhaba,";
  return v.name ? `Hi ${v.name},` : "Hi there,";
}

function servicePhrase(v, lang) {
  if (lang === "tr") return v.service ? `${v.service} hizmetimiz` : "hizmetimiz";
  return v.service ? `our ${v.service} service` : "our service";
}

function businessPhrase(v, lang) {
  if (!v.business) return "";
  return lang === "tr" ? ` ${v.business} için` : ` for ${v.business}`;
}

const noresponse1 = makeTemplate(
  {
    subject: (v) => `Just checking in${v.business ? ` — ${v.business}` : ""}`,
    body: (v) =>
      `${greeting(v, "en")}\n\nThanks again for reaching out about ${servicePhrase(v, "en")}${businessPhrase(v, "en")}. We tried to connect and wanted to make sure you have everything you need. Whenever you are ready, just reply to this email or give us a call — we are happy to help.`,
  },
  {
    subject: (v) => `Kısaca hatırlatmak istedik${v.business ? ` — ${v.business}` : ""}`,
    body: (v) =>
      `${greeting(v, "tr")}\n\n${businessPhrase(v, "tr") ? businessPhrase(v, "tr").trim() + " " : ""}${servicePhrase(v, "tr")} hakkında bizimle iletişime geçtiğiniz için tekrar teşekkürler. Size ulaşmaya çalıştık; ihtiyacınız olan her şeyin elinizde olduğundan emin olmak istedik. Hazır olduğunuzda bu e-postayı cevaplamanız ya da bizi aramanız yeterli — memnuniyetle yardımcı oluruz.`,
  }
);

const noresponse2 = makeTemplate(
  {
    subject: (v) => `Still happy to help${v.business ? ` — ${v.business}` : ""}`,
    body: (v) =>
      `${greeting(v, "en")}\n\nA quick follow-up on ${servicePhrase(v, "en")}${businessPhrase(v, "en")}. If timing has changed or you have any questions at all, a short reply is all it takes — we will pick it up from there.`,
  },
  {
    subject: (v) => `Yardımcı olmaya hâlâ hazırız${v.business ? ` — ${v.business}` : ""}`,
    body: (v) =>
      `${greeting(v, "tr")}\n\n${servicePhrase(v, "tr")} konunuzla ilgili kısa bir takip yapmak istedik. Zamanlamanız değiştiyse ya da herhangi bir sorunuz varsa kısa bir cevap yazmanız yeterli — gerisini biz hallederiz.`,
  }
);

const noresponse3 = makeTemplate(
  {
    subject: (v) => `Shall we close your file${v.business ? ` — ${v.business}` : ""}?`,
    body: (v) =>
      `${greeting(v, "en")}\n\nWe have not heard back, so we will close your file for now to keep things tidy. If you would still like help with ${servicePhrase(v, "en")}${businessPhrase(v, "en")}, just reply to this email any time and we will reopen it right away. Wishing you all the best.`,
  },
  {
    subject: (v) => `Dosyanızı kapatalım mı${v.business ? ` — ${v.business}` : ""}?`,
    body: (v) =>
      `${greeting(v, "tr")}\n\nSizden haber alamadığımız için dosyanızı şimdilik kapatıyoruz. ${servicePhrase(v, "tr")} konusunda hâlâ yardıma ihtiyacınız olursa bu e-postayı istediğiniz zaman cevaplayın; dosyanızı hemen yeniden açarız. Her şey gönlünüzce olsun.`,
  }
);

const noshow1 = makeTemplate(
  {
    subject: () => "Sorry we missed you — let's rebook",
    body: (v) =>
      `${greeting(v, "en")}\n\nWe are sorry we missed you at your appointment about ${servicePhrase(v, "en")}${businessPhrase(v, "en")} — no worries at all, things come up. Just reply with a time that suits you better and we will rebook right away.`,
  },
  {
    subject: () => "Sizi göremedik — yeniden planlayalım",
    body: (v) =>
      `${greeting(v, "tr")}\n\n${servicePhrase(v, "tr")} hakkındaki randevumuzda sizi göremedik — hiç sorun değil, hepimizin programı değişebiliyor. Size daha uygun bir zamanı yazmanız yeterli; hemen yeniden planlayalım.`,
  }
);

const noshow2 = makeTemplate(
  {
    subject: () => "One more try — a new time for your appointment",
    body: (v) =>
      `${greeting(v, "en")}\n\nJust one more try to find a good time to talk about ${servicePhrase(v, "en")}${businessPhrase(v, "en")}. Reply with whatever time works for you and we will make it happen.`,
  },
  {
    subject: () => "Randevunuz için yeni bir zaman deneyelim",
    body: (v) =>
      `${greeting(v, "tr")}\n\n${servicePhrase(v, "tr")} hakkında konuşmak için uygun bir zaman bulmayı bir kez daha denemek istedik. Size uyan herhangi bir zamanı yazın; ayarlayalım.`,
  }
);

const proposal1 = makeTemplate(
  {
    subject: (v) => `Any questions about your proposal${v.business ? ` — ${v.business}` : ""}?`,
    body: (v) =>
      `${greeting(v, "en")}\n\nThanks for reviewing the proposal we sent for ${servicePhrase(v, "en")}${businessPhrase(v, "en")}. If anything is unclear or you would like to talk it through, just reply — we are happy to answer every question.`,
  },
  {
    subject: (v) => `Teklifinizle ilgili sorunuz var mı${v.business ? ` — ${v.business}` : ""}?`,
    body: (v) =>
      `${greeting(v, "tr")}\n\n${servicePhrase(v, "tr")} için gönderdiğimiz teklifi incelediğiniz için teşekkürler. Net olmayan bir yer varsa ya da birlikte üzerinden geçmek isterseniz cevap yazmanız yeterli — her sorunuzu memnuniyetle cevaplarız.`,
  }
);

const proposal2 = makeTemplate(
  {
    subject: (v) => `A quick note on your proposal${v.business ? ` — ${v.business}` : ""}`,
    body: (v) =>
      `${greeting(v, "en")}\n\nA quick note on the proposal for ${servicePhrase(v, "en")}${businessPhrase(v, "en")}: everything in it is built around the goals you shared with us, and we can adjust the details together so it fits you well. Happy to walk through it whenever you like.`,
  },
  {
    subject: (v) => `Teklifinizle ilgili kısa bir not${v.business ? ` — ${v.business}` : ""}`,
    body: (v) =>
      `${greeting(v, "tr")}\n\n${servicePhrase(v, "tr")} teklifinizle ilgili kısa bir not: teklifteki her şey bize anlattığınız hedeflere göre hazırlandı; detayları size uyacak şekilde birlikte ayarlayabiliriz. İstediğiniz zaman birlikte üzerinden geçebiliriz.`,
  }
);

const proposal3 = makeTemplate(
  {
    subject: (v) => `Shall we keep your proposal open${v.business ? ` — ${v.business}` : ""}?`,
    body: (v) =>
      `${greeting(v, "en")}\n\nWe wanted to check whether you would like us to keep the proposal for ${servicePhrase(v, "en")}${businessPhrase(v, "en")} open. A simple yes or no is perfect — either way, thank you for considering us, and we are here whenever you need us.`,
  },
  {
    subject: (v) => `Teklifinizi açık tutalım mı${v.business ? ` — ${v.business}` : ""}?`,
    body: (v) =>
      `${greeting(v, "tr")}\n\n${servicePhrase(v, "tr")} teklifinizi açık tutmamızı ister misiniz diye sormak istedik. Kısa bir evet ya da hayır demeniz yeterli — her durumda bizi değerlendirdiğiniz için teşekkür ederiz; ihtiyaç duyduğunuzda buradayız.`,
  }
);

const templates = {
  noresponse1,
  noresponse2,
  noresponse3,
  noshow1,
  noshow2,
  proposal1,
  proposal2,
  proposal3,
};

/** Render one template for a lead -> { subject, body } or null. */
function getFollowupTemplate(templateKey, lead) {
  const fn = templates[templateKey];
  return typeof fn === "function" ? fn(lead) : null;
}

module.exports = {
  ...templates,
  templates,
  followupTemplates: templates,
  getFollowupTemplate,
};
