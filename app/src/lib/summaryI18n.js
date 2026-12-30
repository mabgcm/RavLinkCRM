/**
 * Activity-summary + next-step translator (owner rule 2026-12-25: when a
 * language is selected, EVERYTHING user-visible is in that language).
 *
 * Some timeline summaries are SYSTEM text written in English at intake /
 * panel-action time and stored as lead data, so they cannot be re-rendered
 * from dictionary keys. Like reasonI18n, this module translates the stored
 * string AT RENDER by exact pattern matching — stored data is never
 * rewritten, and anything unrecognized (a note the user typed, an
 * agent-written call summary, …) passes through unchanged because it is
 * user/conversation content.
 *
 * Exact stored patterns (sources: functions/lib/intake.js, app/src/lib/leads.js):
 *   1. `Lead created from {source}.`
 *   2. `New {source} interaction from an existing contact (dedup match).`
 *   3. `Lead entered manually by {actor}.`   ({actor} = display name, or
 *      the sentinel "a user" when no name was available)
 *   4. `Stage moved to {stageId}.`
 *   5. `Marked as opted out. No further outreach.`
 *   6. `WhatsApp handoff: {intent} {detail}`          (WhatsApp bot)
 *   7. `WhatsApp consultation booked. Problem: {problem}. Preferred:
 *      {preferred}. Alternative: {alternative}`       (WhatsApp bot)
 *   8. `Follow-up sent: {sequence} step {n} (email).` and
 *      `Follow-up task created: {sequence} step {n}.` (followupSweep)
 *   9. `Follow-up: {sequence} step {n}`               (task titles)
 *  10. `Email sent: {subject}`                        (sendLeadEmail;
 *      the subject is the user's own text and passes through)
 *  11. `Edited: {fieldKey}, {fieldKey}.`              (panel edit form;
 *      each key resolves through helpers.fieldLabel — the panel's
 *      field.* dictionary labels)
 *  12. `Next step: {text}` / `Next step due`           (task titles from
 *      the next-step sweep) and `Next-step reminder sent: {text}.` /
 *      `Next-step reminder sent.` (its timeline activity) — {text} is
 *      the lead's own next step and passes through verbatim.
 *
 * Patterns 6–7 are the Rav Link WhatsApp bot's fixed English templates
 * (ravlink-whatsapp-bot/bot/poll.py crm_intake.send calls). Only the
 * template skeleton translates — the interpolated segments are the
 * customer's own words (their stated problem, their preferred times)
 * and pass through verbatim as data.
 *
 * {source} is a channel id (voice/whatsapp/site/email) resolved through
 * helpers.sourceLabel; {stageId} resolves through helpers.stageLabel
 * (the tenant's stage label; unknown ids pass through).
 *
 * Also here: translateNextStep for the stored English next-step defaults
 * intake writes (functions/lib/intake.js) plus the manual-entry default
 * (app/src/lib/leads.js). Exact-match only — a user-typed next step is
 * data and passes through.
 *
 * Plain module (no JSX, no imports) so it runs under `node --test`.
 */

const RE_CREATED_FROM = /^Lead created from (.+)\.$/;
const RE_DEDUP = /^New (.+) interaction from an existing contact \(dedup match\)\.$/;
const RE_MANUAL = /^Lead entered manually by (.+)\.$/;
const RE_STAGE_MOVED = /^Stage moved to (.+)\.$/;
const OPT_OUT_EN = "Marked as opted out. No further outreach.";
const RE_WA_HANDOFF = /^WhatsApp handoff: (.*)$/s;
const RE_WA_BOOKED =
  /^WhatsApp consultation booked\. Problem: (.*?)\. Preferred: (.*?)\. Alternative: (.*)$/s;
const RE_FOLLOWUP_SENT = /^Follow-up sent: (.+) step (\d+) \(email\)\.$/;
const RE_FOLLOWUP_TASK = /^Follow-up task created: (.+) step (\d+)\.$/;
const RE_FOLLOWUP_TITLE = /^Follow-up: (.+) step (\d+)$/;
const RE_EMAIL_SENT = /^Email sent: (.*)$/s;
const RE_EDITED = /^Edited: (.+)\.$/;
const RE_NEXTSTEP_TITLE = /^Next step: (.*)$/;
const NEXTSTEP_DUE_EN = "Next step due";
const RE_NEXTSTEP_SENT = /^Next-step reminder sent(?:: (.*))?\.$/;

// The stored English next-step defaults (exact strings).
const NEXT_STEP_A = "Call back within 15 min (business hours)";
const NEXT_STEP_B = "First contact — same business day";
const NEXT_STEP_MANUAL = "First contact";
// Stage defaults the stage-move prompt prefills (app/src/lib/nextStepPrompt.js).
const NEXT_STEP_CONTACTED = "Follow up and book the appointment";
const NEXT_STEP_APPOINTMENT = "Prepare for the appointment";
const NEXT_STEP_PROPOSAL = "Follow up on the proposal";
const NEXT_STEP_WON = "Deliver the work and ask for a review";
const NEXT_STEP_NURTURE = "Check in and keep the conversation warm";

const PACKS = {
  tr: {
    createdFrom: (source) => `Lead ${source} kanalından oluşturuldu.`,
    dedupInteraction: (source) =>
      `Mevcut kişiden yeni bir ${source} etkileşimi (yinelenen eşleşmesi).`,
    enteredManually: (actor) => `Lead, ${actor} tarafından manuel olarak girildi.`,
    stageMoved: (stage) => `Aşama değiştirildi: ${stage}.`,
    optedOut: "İletişim dışı olarak işaretlendi. Bir daha ulaşılmayacak.",
    whatsappHandoff: (rest) => `WhatsApp yönlendirmesi: ${rest}`,
    whatsappBooked: (problem, preferred, alternative) =>
      `WhatsApp görüşmesi ayarlandı. Sorun: ${problem}. Tercih edilen: ${preferred}. Alternatif: ${alternative}`,
    followupSent: (seq, n) => `Takip gönderildi: ${seq} adım ${n} (e-posta).`,
    followupTask: (seq, n) => `Takip görevi oluşturuldu: ${seq} adım ${n}.`,
    followupTitle: (seq, n) => `Takip: ${seq} adım ${n}`,
    emailSent: (subject) => `E-posta gönderildi: ${subject}`,
    edited: (fields) => `Düzenlendi: ${fields}.`,
    nextStepTitle: (text) => `Sonraki adım: ${text}`,
    nextStepDueTitle: "Sonraki adımın zamanı geldi",
    nextStepReminder: (text) => text ? `Sonraki adım hatırlatması gönderildi: ${text}.` : "Sonraki adım hatırlatması gönderildi.",
    seqLabels: { "no-response": "cevapsız", "no-show": "randevuya gelmedi", proposal: "teklif", "won-review": "yorum isteği" },
    aUser: "bir kullanıcı",
    nextSteps: {
      [NEXT_STEP_A]: "15 dk içinde geri ara (mesai saatleri)",
      [NEXT_STEP_B]: "İlk temas — aynı iş günü",
      [NEXT_STEP_MANUAL]: "İlk temas",
      [NEXT_STEP_CONTACTED]: "Takip et ve randevuyu ayarla",
      [NEXT_STEP_APPOINTMENT]: "Randevuya hazırlan",
      [NEXT_STEP_PROPOSAL]: "Teklifi takip et",
      [NEXT_STEP_WON]: "İşi teslim et ve yorum iste",
      [NEXT_STEP_NURTURE]: "Hal hatır sor, iletişimi sıcak tut",
    },
  },

  es: {
    createdFrom: (source) => `Lead creado desde ${source}.`,
    dedupInteraction: (source) =>
      `Nueva interacción por ${source} de un contacto existente (coincidencia de duplicado).`,
    enteredManually: (actor) => `Lead ingresado manualmente por ${actor}.`,
    stageMoved: (stage) => `Etapa cambiada a ${stage}.`,
    optedOut: "Marcado como excluido. No se volverá a contactar.",
    whatsappHandoff: (rest) => `Derivación de WhatsApp: ${rest}`,
    whatsappBooked: (problem, preferred, alternative) =>
      `Consulta de WhatsApp reservada. Problema: ${problem}. Preferido: ${preferred}. Alternativa: ${alternative}`,
    followupSent: (seq, n) => `Seguimiento enviado: ${seq} paso ${n} (correo).`,
    followupTask: (seq, n) => `Tarea de seguimiento creada: ${seq} paso ${n}.`,
    followupTitle: (seq, n) => `Seguimiento: ${seq} paso ${n}`,
    emailSent: (subject) => `Correo enviado: ${subject}`,
    edited: (fields) => `Editado: ${fields}.`,
    nextStepTitle: (text) => `Siguiente paso: ${text}`,
    nextStepDueTitle: "El siguiente paso vence hoy",
    nextStepReminder: (text) => text ? `Recordatorio de siguiente paso enviado: ${text}.` : "Recordatorio de siguiente paso enviado.",
    seqLabels: { "no-response": "sin respuesta", "no-show": "no se presentó", proposal: "propuesta", "won-review": "solicitud de reseña" },
    aUser: "un usuario",
    nextSteps: {
      [NEXT_STEP_A]: "Devolver la llamada en 15 min (horario laboral)",
      [NEXT_STEP_B]: "Primer contacto — el mismo día laborable",
      [NEXT_STEP_MANUAL]: "Primer contacto",
      [NEXT_STEP_CONTACTED]: "Haz seguimiento y reserva la cita",
      [NEXT_STEP_APPOINTMENT]: "Prepárate para la cita",
      [NEXT_STEP_PROPOSAL]: "Haz seguimiento de la propuesta",
      [NEXT_STEP_WON]: "Entrega el trabajo y pide una reseña",
      [NEXT_STEP_NURTURE]: "Ponte en contacto y mantén la conversación",
    },
  },

  fr: {
    createdFrom: (source) => `Lead créé depuis ${source}.`,
    dedupInteraction: (source) =>
      `Nouvelle interaction ${source} d'un contact existant (correspondance de dédoublonnage).`,
    enteredManually: (actor) => `Lead saisi manuellement par ${actor}.`,
    stageMoved: (stage) => `Étape déplacée vers ${stage}.`,
    optedOut: "Marqué comme désinscrit. Aucune autre relance.",
    whatsappHandoff: (rest) => `Transfert WhatsApp : ${rest}`,
    whatsappBooked: (problem, preferred, alternative) =>
      `Consultation WhatsApp réservée. Problème : ${problem}. Préféré : ${preferred}. Alternative : ${alternative}`,
    followupSent: (seq, n) => `Relance envoyée : ${seq} étape ${n} (e-mail).`,
    followupTask: (seq, n) => `Tâche de relance créée : ${seq} étape ${n}.`,
    followupTitle: (seq, n) => `Relance : ${seq} étape ${n}`,
    emailSent: (subject) => `E-mail envoyé : ${subject}`,
    edited: (fields) => `Modifié : ${fields}.`,
    nextStepTitle: (text) => `Prochaine étape : ${text}`,
    nextStepDueTitle: "Prochaine étape due",
    nextStepReminder: (text) => text ? `Rappel de prochaine étape envoyé : ${text}.` : "Rappel de prochaine étape envoyé.",
    seqLabels: { "no-response": "sans réponse", "no-show": "absent au rendez-vous", proposal: "proposition", "won-review": "demande d'avis" },
    aUser: "un utilisateur",
    nextSteps: {
      [NEXT_STEP_A]: "Rappeler dans les 15 min (heures ouvrables)",
      [NEXT_STEP_B]: "Premier contact — le même jour ouvrable",
      [NEXT_STEP_MANUAL]: "Premier contact",
      [NEXT_STEP_CONTACTED]: "Relancez et réservez le rendez-vous",
      [NEXT_STEP_APPOINTMENT]: "Préparez le rendez-vous",
      [NEXT_STEP_PROPOSAL]: "Relancez la proposition",
      [NEXT_STEP_WON]: "Livrez le travail et demandez un avis",
      [NEXT_STEP_NURTURE]: "Prenez des nouvelles et gardez le contact",
    },
  },

  pt: {
    createdFrom: (source) => `Lead criado a partir de ${source}.`,
    dedupInteraction: (source) =>
      `Nova interação por ${source} de um contato existente (correspondência de duplicado).`,
    enteredManually: (actor) => `Lead inserido manualmente por ${actor}.`,
    stageMoved: (stage) => `Etapa movida para ${stage}.`,
    optedOut: "Marcado como opt-out. Nenhum contato futuro.",
    whatsappHandoff: (rest) => `Encaminhamento do WhatsApp: ${rest}`,
    whatsappBooked: (problem, preferred, alternative) =>
      `Consulta pelo WhatsApp agendada. Problema: ${problem}. Preferido: ${preferred}. Alternativa: ${alternative}`,
    followupSent: (seq, n) => `Acompanhamento enviado: ${seq} etapa ${n} (e-mail).`,
    followupTask: (seq, n) => `Tarefa de acompanhamento criada: ${seq} etapa ${n}.`,
    followupTitle: (seq, n) => `Acompanhamento: ${seq} etapa ${n}`,
    emailSent: (subject) => `E-mail enviado: ${subject}`,
    edited: (fields) => `Editado: ${fields}.`,
    nextStepTitle: (text) => `Próximo passo: ${text}`,
    nextStepDueTitle: "Próximo passo vence hoje",
    nextStepReminder: (text) => text ? `Lembrete de próximo passo enviado: ${text}.` : "Lembrete de próximo passo enviado.",
    seqLabels: { "no-response": "sem resposta", "no-show": "não compareceu", proposal: "proposta", "won-review": "pedido de avaliação" },
    aUser: "um usuário",
    nextSteps: {
      [NEXT_STEP_A]: "Retornar a ligação em 15 min (horário comercial)",
      [NEXT_STEP_B]: "Primeiro contato — no mesmo dia útil",
      [NEXT_STEP_MANUAL]: "Primeiro contato",
      [NEXT_STEP_CONTACTED]: "Acompanhe e marque a reunião",
      [NEXT_STEP_APPOINTMENT]: "Prepare-se para a reunião",
      [NEXT_STEP_PROPOSAL]: "Acompanhe a proposta",
      [NEXT_STEP_WON]: "Entregue o trabalho e peça uma avaliação",
      [NEXT_STEP_NURTURE]: "Entre em contato e mantenha a conversa",
    },
  },

  ar: {
    createdFrom: (source) => `تم إنشاء العميل المحتمل من ${source}.`,
    dedupInteraction: (source) =>
      `تفاعل جديد عبر ${source} من جهة اتصال موجودة (تطابق مكرر).`,
    enteredManually: (actor) => `تم إدخال العميل المحتمل يدويًا بواسطة ${actor}.`,
    stageMoved: (stage) => `تم نقل المرحلة إلى ${stage}.`,
    optedOut: "تم وضع علامة إلغاء الاشتراك. لن يتم التواصل مجددًا.",
    whatsappHandoff: (rest) => `تحويل واتساب: ${rest}`,
    whatsappBooked: (problem, preferred, alternative) =>
      `تم حجز استشارة واتساب. المشكلة: ${problem}. المفضل: ${preferred}. البديل: ${alternative}`,
    followupSent: (seq, n) => `تم إرسال المتابعة: ${seq} الخطوة ${n} (بريد إلكتروني).`,
    followupTask: (seq, n) => `تم إنشاء مهمة متابعة: ${seq} الخطوة ${n}.`,
    followupTitle: (seq, n) => `متابعة: ${seq} الخطوة ${n}`,
    emailSent: (subject) => `تم إرسال البريد: ${subject}`,
    edited: (fields) => `تم التعديل: ${fields}.`,
    nextStepTitle: (text) => `الخطوة التالية: ${text}`,
    nextStepDueTitle: "حان وقت الخطوة التالية",
    nextStepReminder: (text) => text ? `تم إرسال تذكير بالخطوة التالية: ${text}.` : "تم إرسال تذكير بالخطوة التالية.",
    seqLabels: { "no-response": "بدون رد", "no-show": "لم يحضر", proposal: "عرض", "won-review": "طلب تقييم" },
    aUser: "مستخدم",
    nextSteps: {
      [NEXT_STEP_A]: "معاودة الاتصال خلال 15 دقيقة (ساعات العمل)",
      [NEXT_STEP_B]: "أول تواصل — في نفس يوم العمل",
      [NEXT_STEP_MANUAL]: "أول تواصل",
      [NEXT_STEP_CONTACTED]: "تابع واحجز الموعد",
      [NEXT_STEP_APPOINTMENT]: "استعد للموعد",
      [NEXT_STEP_PROPOSAL]: "تابع العرض",
      [NEXT_STEP_WON]: "سلّم العمل واطلب تقييمًا",
      [NEXT_STEP_NURTURE]: "اطمئن عليه وحافظ على التواصل",
    },
  },

  ru: {
    createdFrom: (source) => `Лид создан из источника ${source}.`,
    dedupInteraction: (source) =>
      `Новое взаимодействие (${source}) от существующего контакта (совпадение дубля).`,
    enteredManually: (actor) => `Лид добавлен вручную: ${actor}.`,
    stageMoved: (stage) => `Этап изменён на «${stage}».`,
    optedOut: "Отмечен как отказавшийся от контактов. Больше не связываться.",
    whatsappHandoff: (rest) => `Передача из WhatsApp: ${rest}`,
    whatsappBooked: (problem, preferred, alternative) =>
      `Консультация WhatsApp забронирована. Проблема: ${problem}. Предпочтительно: ${preferred}. Альтернатива: ${alternative}`,
    followupSent: (seq, n) => `Отправлено напоминание: ${seq}, шаг ${n} (e-mail).`,
    followupTask: (seq, n) => `Создана задача напоминания: ${seq}, шаг ${n}.`,
    followupTitle: (seq, n) => `Напоминание: ${seq}, шаг ${n}`,
    emailSent: (subject) => `Письмо отправлено: ${subject}`,
    edited: (fields) => `Изменено: ${fields}.`,
    nextStepTitle: (text) => `Следующий шаг: ${text}`,
    nextStepDueTitle: "Срок следующего шага наступил",
    nextStepReminder: (text) => text ? `Напоминание о следующем шаге отправлено: ${text}.` : "Напоминание о следующем шаге отправлено.",
    seqLabels: { "no-response": "нет ответа", "no-show": "неявка", proposal: "предложение", "won-review": "запрос отзыва" },
    aUser: "пользователь",
    nextSteps: {
      [NEXT_STEP_A]: "Перезвонить в течение 15 мин (в рабочее время)",
      [NEXT_STEP_B]: "Первый контакт — в тот же рабочий день",
      [NEXT_STEP_MANUAL]: "Первый контакт",
      [NEXT_STEP_CONTACTED]: "Свяжитесь и назначьте встречу",
      [NEXT_STEP_APPOINTMENT]: "Подготовьтесь к встрече",
      [NEXT_STEP_PROPOSAL]: "Свяжитесь по предложению",
      [NEXT_STEP_WON]: "Сдайте работу и попросите отзыв",
      [NEXT_STEP_NURTURE]: "Напомните о себе и поддержите общение",
    },
  },

  zh: {
    createdFrom: (source) => `线索创建自${source}。`,
    dedupInteraction: (source) => `来自现有联系人的新${source}互动（重复匹配）。`,
    enteredManually: (actor) => `由${actor}手动录入的线索。`,
    stageMoved: (stage) => `阶段已移至${stage}。`,
    optedOut: "已标记为拒绝联系。不再跟进。",
    whatsappHandoff: (rest) => `WhatsApp转接：${rest}`,
    whatsappBooked: (problem, preferred, alternative) =>
      `已预约WhatsApp咨询。问题：${problem}。首选：${preferred}。备选：${alternative}`,
    followupSent: (seq, n) => `已发送跟进：${seq} 第${n}步（邮件）。`,
    followupTask: (seq, n) => `已创建跟进任务：${seq} 第${n}步。`,
    followupTitle: (seq, n) => `跟进：${seq} 第${n}步`,
    emailSent: (subject) => `已发送邮件：${subject}`,
    edited: (fields) => `已编辑：${fields}。`,
    nextStepTitle: (text) => `下一步：${text}`,
    nextStepDueTitle: "下一步到期",
    nextStepReminder: (text) => text ? `已发送下一步提醒：${text}。` : "已发送下一步提醒。",
    seqLabels: { "no-response": "无回复", "no-show": "未赴约", proposal: "提案", "won-review": "评价请求" },
    aUser: "一位用户",
    nextSteps: {
      [NEXT_STEP_A]: "15分钟内回电（工作时间）",
      [NEXT_STEP_B]: "首次联系 — 同一工作日",
      [NEXT_STEP_MANUAL]: "首次联系",
      [NEXT_STEP_CONTACTED]: "跟进并预约会面",
      [NEXT_STEP_APPOINTMENT]: "为会面做准备",
      [NEXT_STEP_PROPOSAL]: "跟进提案",
      [NEXT_STEP_WON]: "交付工作并请求评价",
      [NEXT_STEP_NURTURE]: "问候一下，保持联系",
    },
  },
};

function resolveSource(helpers, id) {
  if (helpers && typeof helpers.sourceLabel === "function") {
    return helpers.sourceLabel(id) || id;
  }
  return id;
}

function resolveField(helpers, key) {
  if (helpers && typeof helpers.fieldLabel === "function") {
    return helpers.fieldLabel(key) || key;
  }
  return key;
}

function resolveStage(helpers, id) {
  if (helpers && typeof helpers.stageLabel === "function") {
    return helpers.stageLabel(id) || id;
  }
  return id;
}

/**
 * Translate a stored activity summary into `lang`.
 *
 * @param {string} summary  the stored English summary (may be empty/null)
 * @param {string} lang     panel language; "en" (and any language without
 *                          a pack) returns the summary unchanged
 * @param {object} [helpers] { sourceLabel?: (id) => string,
 *                             stageLabel?: (id) => string,
 *                             fieldLabel?: (key) => string }
 * @returns {string}
 */
export function translateSummary(summary, lang, helpers = {}) {
  if (!summary || typeof summary !== "string") return summary || "";
  const pack = PACKS[lang];

  // Pattern 11 runs BEFORE the no-pack early return: the stored line
  // is composed from raw field keys ("Edited: nextStep."), and English
  // — which has no pack and otherwise passes text through — must still
  // resolve those keys through the panel's field labels instead of
  // showing developer-speak. The English output keeps the stored
  // skeleton, with human labels in place of the keys.
  const editedMatch = summary.match(RE_EDITED);
  if (editedMatch) {
    const labels = editedMatch[1].split(", ").map((k) => resolveField(helpers, k));
    return pack ? pack.edited(labels.join(", ")) : `Edited: ${labels.join(", ")}.`;
  }

  if (!pack) return summary;

  if (summary === OPT_OUT_EN) return pack.optedOut;

  let m = summary.match(RE_CREATED_FROM);
  if (m) return pack.createdFrom(resolveSource(helpers, m[1]));

  m = summary.match(RE_DEDUP);
  if (m) return pack.dedupInteraction(resolveSource(helpers, m[1]));

  m = summary.match(RE_MANUAL);
  if (m) {
    // A display name is data and passes through; only the "a user"
    // sentinel is system text.
    const actor = m[1] === "a user" ? pack.aUser : m[1];
    return pack.enteredManually(actor);
  }

  m = summary.match(RE_STAGE_MOVED);
  if (m) return pack.stageMoved(resolveStage(helpers, m[1]));

  m = summary.match(RE_WA_HANDOFF);
  if (m) return pack.whatsappHandoff(m[1]);

  m = summary.match(RE_WA_BOOKED);
  if (m) return pack.whatsappBooked(m[1], m[2], m[3]);

  const seqLabel = (id) => (pack.seqLabels && pack.seqLabels[id]) || id;

  m = summary.match(RE_FOLLOWUP_SENT);
  if (m) return pack.followupSent(seqLabel(m[1]), m[2]);

  m = summary.match(RE_FOLLOWUP_TASK);
  if (m) return pack.followupTask(seqLabel(m[1]), m[2]);

  m = summary.match(RE_FOLLOWUP_TITLE);
  if (m) return pack.followupTitle(seqLabel(m[1]), m[2]);

  m = summary.match(RE_EMAIL_SENT);
  if (m) return pack.emailSent(m[1]);

  if (summary === NEXTSTEP_DUE_EN) return pack.nextStepDueTitle;

  m = summary.match(RE_NEXTSTEP_TITLE);
  if (m) return pack.nextStepTitle(m[1]);

  m = summary.match(RE_NEXTSTEP_SENT);
  if (m) return pack.nextStepReminder(m[1] || "");

  return summary;
}

/**
 * Translate a stored next step into `lang`. Only the exact stored
 * defaults translate; anything else is user-typed data.
 *
 * @param {string} nextStep
 * @param {string} lang
 * @returns {string}
 */
export function translateNextStep(nextStep, lang) {
  if (!nextStep || typeof nextStep !== "string") return nextStep || "";
  const pack = PACKS[lang];
  if (!pack) return nextStep;
  return pack.nextSteps[nextStep] || nextStep;
}

export default translateSummary;
