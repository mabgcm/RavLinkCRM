# Embeddable site widget (F3)

`app/public/widget.js` is a standalone vanilla-JS widget (no React, no
dependencies) that a client site embeds to collect leads straight into
the CRM. It is served with the panel build at
`https://crm.ravlink.ca/widget.js`.

## Embed code

```html
<script src="https://crm.ravlink.ca/widget.js"
        data-tenant="ravlink"
        data-token="YOUR_SITE_FORM_TOKEN"
        data-lang="en"
        async></script>
```

Optional attributes:

| Attribute | Meaning |
|---|---|
| `data-tenant` | Tenant slug the leads land in (default `ravlink`). |
| `data-token` | The site owner's own intake token (see below). |
| `data-lang` | `en` or `tr` — all widget copy is built into the file. |
| `data-services` | Comma-separated service ids (e.g. `website-design,local-seo`). When present the service step is a `<select>` of those ids; when absent it is a free-text field. |
| `data-endpoint` | Cloud Functions base URL override. Default: `https://northamerica-northeast2-ravlink-crm.cloudfunctions.net`. |

## How it works

A bubble button appears at the bottom-right of the page. Clicking it
opens a small panel with a step-by-step guided form:

name → business name → service → phone → email → message + marketing
consent checkbox → Send.

On send it POSTs to `{endpoint}/siteIntake?tenant=<slug>` with header
`x-intake-secret: <token>` and a JSON body in exactly the shape
`siteIntake`'s `mapWhatsApp` mapping reads:

```json
{
  "name": "…", "businessName": "…", "phone": "…", "email": "…",
  "service": "…", "summary": "<the message>",
  "marketingConsent": true, "sourceDetail": "widget"
}
```

Leads therefore flow through the normal intake pipeline (normalize →
score gate → dedup → lead/activity write) and show up on the board with
`sourceDetail: "widget"`.

## Token note — read before handing this out

- The token is the **same mechanism as the website form's
  `SITE_INTAKE_TOKEN`**: a separate, independently rotatable token that
  unlocks **only** `siteIntake`. It is **not** the master
  `INTAKE_SECRET`, and no CRM secret is ever embedded in `widget.js`.
- The token is a **public form token**: it travels in the embed tag on
  the site owner's own page, where anyone viewing the page source can
  see it. That is by design — it only authorizes submitting the public
  intake form for that tenant, nothing else (no reads, no panel access).
- Each site owner uses **their own** token in their embed tag. If a
  token is abused (spam submissions), rotate `SITE_INTAKE_TOKEN` on the
  server and hand the owner the new value to swap into the tag.
