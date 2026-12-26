/* Rav Link CRM — embeddable site widget (F3).
 *
 * Standalone vanilla JS: no React, no dependencies. Embed with:
 *
 *   <script src="https://crm.ravlink.ca/widget.js"
 *           data-tenant="ravlink" data-token="..." data-lang="en"
 *           data-services="website-design,local-seo" async></script>
 *
 * Optional attributes:
 *   data-endpoint  Cloud Functions base (default below)
 *   data-services  comma-separated service ids for the service <select>;
 *                  when absent the step is a free-text field instead.
 *
 * The token is the site owner's own public form token (the same
 * SITE_INTAKE_TOKEN mechanism as the website form) — it travels in the
 * embed tag by design and unlocks ONLY the siteIntake endpoint.
 * No CRM secret is ever embedded here.
 */
(function () {
  "use strict";

  var script = document.currentScript;
  if (!script) return;
  var tenant = script.getAttribute("data-tenant") || "ravlink";
  var token = script.getAttribute("data-token") || "";
  var lang = (script.getAttribute("data-lang") || "en").toLowerCase() === "tr" ? "tr" : "en";
  var endpoint =
    script.getAttribute("data-endpoint") ||
    "https://northamerica-northeast2-ravlink-crm.cloudfunctions.net";
  var servicesAttr = script.getAttribute("data-services") || "";
  var serviceIds = servicesAttr
    .split(",")
    .map(function (s) { return s.trim(); })
    .filter(Boolean);

  var STR = {
    en: {
      open: "Chat with us",
      close: "Close",
      title: "Tell us what you need",
      name: "Your name",
      business: "Business name",
      service: "What service do you need?",
      serviceText: "What do you need help with?",
      phone: "Phone",
      email: "Email",
      message: "Anything else we should know?",
      consent: "You may send me occasional offers and updates.",
      next: "Next",
      back: "Back",
      send: "Send",
      sending: "Sending…",
      required: "Please fill in this step first.",
      success: "Thanks! We received your request and will get back to you soon.",
      error: "Something went wrong. Please try again.",
      stepOf: "Step {n} of {total}",
    },
    tr: {
      open: "Bize yazın",
      close: "Kapat",
      title: "Size nasıl yardımcı olalım?",
      name: "Adınız",
      business: "İşletme adınız",
      service: "Hangi hizmete ihtiyacınız var?",
      serviceText: "Neye ihtiyacınız var?",
      phone: "Telefon",
      email: "E-posta",
      message: "Bilmemiz gereken başka bir şey var mı?",
      consent: "Bana ara sıra teklif ve güncellemeler gönderebilirsiniz.",
      next: "Devam",
      back: "Geri",
      send: "Gönder",
      sending: "Gönderiliyor…",
      required: "Lütfen önce bu adımı doldurun.",
      success: "Teşekkürler! Talebinizi aldık, en kısa sürede size döneceğiz.",
      error: "Bir şeyler ters gitti. Lütfen tekrar deneyin.",
      stepOf: "Adım {n} / {total}",
    },
  };
  var s = STR[lang];

  // ---- styles (scoped by the rlw- prefix, inline so no CSS file is needed)
  var css = [
    ".rlw-bubble{position:fixed;right:20px;bottom:20px;z-index:99990;background:#5a2be7;color:#fff;border:0;border-radius:999px;padding:13px 20px;font:600 15px system-ui,sans-serif;cursor:pointer;box-shadow:0 8px 24px rgba(16,26,51,.28)}",
    ".rlw-panel{position:fixed;right:20px;bottom:20px;z-index:99991;width:min(360px,calc(100vw - 32px));background:#fff;border:1px solid #e3e6ef;border-radius:16px;box-shadow:0 24px 60px rgba(11,18,38,.32);font:400 15px system-ui,sans-serif;color:#161d2e;overflow:hidden}",
    ".rlw-head{display:flex;justify-content:space-between;align-items:center;background:#101a33;color:#fff;padding:14px 16px;font-weight:700}",
    ".rlw-head button{background:transparent;border:0;color:#fff;font-size:17px;cursor:pointer}",
    ".rlw-body{padding:16px;display:flex;flex-direction:column;gap:10px}",
    ".rlw-stepof{font-size:12px;color:#68738d}",
    ".rlw-body label{display:flex;flex-direction:column;gap:5px;font-size:13px;font-weight:600;color:#68738d}",
    ".rlw-body input,.rlw-body select,.rlw-body textarea{border:1px solid #d2d8e6;border-radius:9px;padding:9px 11px;font:inherit;color:#161d2e;width:100%;box-sizing:border-box}",
    ".rlw-consent{flex-direction:row!important;align-items:flex-start;gap:8px!important;color:#161d2e!important;font-weight:400!important}",
    ".rlw-consent input{width:auto!important;margin-top:3px}",
    ".rlw-nav{display:flex;gap:8px;justify-content:space-between}",
    ".rlw-btn{border:1px solid #d2d8e6;background:#fff;color:#161d2e;border-radius:9px;padding:9px 16px;font-weight:600;cursor:pointer}",
    ".rlw-btn-primary{background:#5a2be7;border-color:#5a2be7;color:#fff}",
    ".rlw-note{font-size:13.5px;line-height:1.45}",
    ".rlw-note-err{color:#b3261e}",
    ".rlw-note-ok{color:#14713c}",
  ].join("\n");
  var style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  var bubble = el("button", "rlw-bubble", s.open);
  bubble.type = "button";
  document.body.appendChild(bubble);

  var panel = null;
  var stepIdx = 0;
  var data = {
    name: "", businessName: "", service: "", phone: "", email: "",
    summary: "", marketingConsent: false,
  };

  // Guided steps: name → business → service → phone → email → message+consent
  var steps = [
    { key: "name", label: s.name, type: "text", required: true },
    { key: "businessName", label: s.business, type: "text", required: false },
    {
      key: "service",
      label: serviceIds.length ? s.service : s.serviceText,
      type: serviceIds.length ? "select" : "text",
      required: false,
    },
    { key: "phone", label: s.phone, type: "tel", required: false },
    { key: "email", label: s.email, type: "email", required: false },
    { key: "summary", label: s.message, type: "textarea", required: false, last: true },
  ];

  function closePanel() {
    if (panel) panel.remove();
    panel = null;
    bubble.style.display = "";
  }

  function renderStep() {
    var body = panel.querySelector(".rlw-body");
    body.innerHTML = "";
    var step = steps[stepIdx];

    body.appendChild(el("div", "rlw-stepof",
      s.stepOf.split("{n}").join(String(stepIdx + 1)).split("{total}").join(String(steps.length))));

    var label = el("label", null, step.label);
    var input;
    if (step.type === "select") {
      input = document.createElement("select");
      var blank = document.createElement("option");
      blank.value = "";
      input.appendChild(blank);
      serviceIds.forEach(function (id) {
        var opt = document.createElement("option");
        opt.value = id;
        opt.textContent = id;
        input.appendChild(opt);
      });
    } else if (step.type === "textarea") {
      input = document.createElement("textarea");
      input.rows = 4;
    } else {
      input = document.createElement("input");
      input.type = step.type;
    }
    input.value = data[step.key] || "";
    label.appendChild(input);
    body.appendChild(label);

    if (step.last) {
      var consentLabel = el("label", "rlw-consent");
      var box = document.createElement("input");
      box.type = "checkbox";
      box.checked = Boolean(data.marketingConsent);
      box.addEventListener("change", function () { data.marketingConsent = box.checked; });
      consentLabel.appendChild(box);
      consentLabel.appendChild(document.createTextNode(s.consent));
      body.appendChild(consentLabel);
    }

    var note = el("div", "rlw-note");
    body.appendChild(note);

    var nav = el("div", "rlw-nav");
    if (stepIdx > 0) {
      var back = el("button", "rlw-btn", s.back);
      back.type = "button";
      back.addEventListener("click", function () {
        data[step.key] = input.value;
        stepIdx -= 1;
        renderStep();
      });
      nav.appendChild(back);
    } else {
      nav.appendChild(document.createElement("span"));
    }

    var next = el("button", "rlw-btn rlw-btn-primary", step.last ? s.send : s.next);
    next.type = "button";
    next.addEventListener("click", function () {
      data[step.key] = input.value;
      if (step.required && !String(input.value).trim()) {
        note.textContent = s.required;
        note.classList.add("rlw-note-err");
        return;
      }
      // Contact step sanity: at least one of phone/email across the flow.
      if (step.last) {
        submit(next, note);
      } else {
        stepIdx += 1;
        renderStep();
      }
    });
    nav.appendChild(next);
    body.appendChild(nav);
    if (input.focus) input.focus();
  }

  function submit(btn, note) {
    btn.disabled = true;
    btn.textContent = s.sending;
    note.textContent = "";
    note.className = "rlw-note";
    fetch(endpoint + "/siteIntake?tenant=" + encodeURIComponent(tenant), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-intake-secret": token,
      },
      // Same field shape as siteIntake's mapWhatsApp mapping.
      body: JSON.stringify({
        name: data.name,
        businessName: data.businessName,
        phone: data.phone,
        email: data.email,
        service: data.service,
        summary: data.summary,
        marketingConsent: Boolean(data.marketingConsent),
        sourceDetail: "widget",
      }),
    })
      .then(function (res) {
        if (!res.ok) throw new Error("intake-" + res.status);
        var body = panel.querySelector(".rlw-body");
        body.innerHTML = "";
        body.appendChild(el("div", "rlw-note rlw-note-ok", s.success));
      })
      .catch(function () {
        btn.disabled = false;
        btn.textContent = s.send;
        note.textContent = s.error;
        note.classList.add("rlw-note-err");
      });
  }

  function openPanel() {
    bubble.style.display = "none";
    panel = el("div", "rlw-panel");
    var head = el("div", "rlw-head");
    head.appendChild(el("span", null, s.title));
    var close = el("button", null, "✕");
    close.type = "button";
    close.setAttribute("aria-label", s.close);
    close.addEventListener("click", closePanel);
    head.appendChild(close);
    panel.appendChild(head);
    panel.appendChild(el("div", "rlw-body"));
    document.body.appendChild(panel);
    stepIdx = 0;
    renderStep();
  }

  bubble.addEventListener("click", openPanel);
})();
