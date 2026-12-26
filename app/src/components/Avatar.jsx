import React from "react";

// Soft pastel tints, picked deterministically per lead so a person keeps
// the same colour everywhere (Attio/HubSpot-style identity avatars).
// Hues are drawn from the Relate palette family (royal/cobalt, mint,
// amber, coral, fog) so identity colour never fights the single accent.
const TINTS = [
  ["#E3ECFF", "#145AFF"],
  ["#FFF1DE", "#9A5B13"],
  ["#E6F9EC", "#0E8A26"],
  ["#FDECEA", "#D63A2D"],
  ["#F0F4FE", "#374151"],
  ["#E8F1FE", "#2563EB"],
  ["#F1F5F9", "#475569"],
  ["#FFF6E0", "#7A5B00"],
];

export default function Avatar({ name, businessName, size = 34 }) {
  const base = (name && name.trim()) || (businessName && businessName.trim()) || "?";
  const parts = base.replace(/[^\p{L}\p{N} ]/gu, "").split(/\s+/).filter(Boolean);
  const initials = ((parts[0] || "?")[0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
  let hash = 0;
  for (let i = 0; i < base.length; i++) hash = (hash * 31 + base.charCodeAt(i)) >>> 0;
  const [bg, fg] = TINTS[hash % TINTS.length];
  return (
    <span
      className="avatar"
      style={{ background: bg, color: fg, width: size, height: size, fontSize: Math.round(size * 0.38) }}
      aria-hidden="true"
    >
      {initials}
    </span>
  );
}
