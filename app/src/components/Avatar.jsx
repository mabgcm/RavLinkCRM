import React from "react";

// Soft pastel tints, picked deterministically per lead so a person keeps
// the same colour everywhere (Attio/HubSpot-style identity avatars).
const TINTS = [
  ["#E3E9FF", "#3355C8"],
  ["#FDE8D7", "#9A5B13"],
  ["#DFF5E3", "#1C6B38"],
  ["#FBE3F0", "#A12B6E"],
  ["#E2F2F7", "#166B7E"],
  ["#EFE7FD", "#5A2BE7"],
  ["#FDECEA", "#B3261E"],
  ["#FFF3C4", "#7A5B00"],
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
