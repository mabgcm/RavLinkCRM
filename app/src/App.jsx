import React, { useEffect, useMemo, useState } from "react";
import { onAuthStateChanged, signOut } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { auth, db } from "./firebase-config";
import { subscribeLeads, subscribeTenantStages } from "./lib/leads";
import { STAGES } from "./lib/constants";
import Login from "./components/Login";
import PipelineBoard from "./components/PipelineBoard";
import LeadList from "./components/LeadList";
import LeadDetail from "./components/LeadDetail";
import LeadForm from "./components/LeadForm";

export default function App() {
  const [user, setUser] = useState(undefined); // undefined = still loading
  const [membership, setMembership] = useState(null);
  const [leads, setLeads] = useState([]);
  const [tenantStages, setTenantStages] = useState(null);
  const [view, setView] = useState("board");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [loadError, setLoadError] = useState("");

  useEffect(() => onAuthStateChanged(auth, (u) => setUser(u || null)), []);

  useEffect(() => {
    if (!user) {
      setMembership(null);
      return;
    }
    let cancelled = false;
    getDoc(doc(db, "users", user.uid))
      .then((snap) => {
        if (!cancelled) setMembership(snap.exists() ? snap.data() : null);
      })
      .catch((err) => {
        console.error(err);
        if (!cancelled) setLoadError("Could not load your account membership.");
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  const tenantId = membership && membership.tenantId;
  const actorName = (membership && membership.displayName) || (user && user.email) || "user";

  useEffect(() => {
    if (!tenantId) return;
    const unsub = subscribeLeads(tenantId, setLeads, (err) => {
      console.error(err);
      setLoadError("Could not load leads. Check your connection and access.");
    });
    return unsub;
  }, [tenantId]);

  useEffect(() => {
    if (!tenantId) return;
    const unsub = subscribeTenantStages(tenantId, setTenantStages, (err) =>
      console.error("tenant stages subscription failed", err)
    );
    return unsub;
  }, [tenantId]);

  // Custom stages from the tenant doc win; otherwise the built-in defaults.
  const stages = tenantStages && tenantStages.length ? tenantStages : STAGES;

  // Keep the open detail panel in sync with real-time updates.
  useEffect(() => {
    if (!selected) return;
    const fresh = leads.find((l) => l.id === selected.id);
    if (fresh && fresh !== selected) setSelected(fresh);
  }, [leads, selected]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return leads;
    const digits = q.replace(/\D/g, "");
    return leads.filter((l) => {
      if ((l.name || "").toLowerCase().includes(q)) return true;
      if ((l.businessName || "").toLowerCase().includes(q)) return true;
      if (digits && (l.phoneKey || "").replace(/\D/g, "").includes(digits)) return true;
      if ((l.phone || "").replace(/\D/g, "").includes(digits) && digits) return true;
      return false;
    });
  }, [leads, search]);

  if (user === undefined) return <div className="center-note">Loading…</div>;
  if (!user) return <Login />;
  if (loadError) return <div className="center-note error">{loadError}</div>;
  if (!membership)
    return (
      <div className="center-note">
        <p>Your account is not linked to a business yet.</p>
        <p className="muted">
          An admin must create a <code>users/{user.uid}</code> document with a tenantId
          (see README → Setup).
        </p>
        <button className="btn" onClick={() => signOut(auth)}>Sign out</button>
      </div>
    );

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">RL</span>
          <span className="brand-name">Rav Link <span>CRM</span></span>
        </div>
        <nav className="side-nav">
          <button className={view === "board" ? "active" : ""} onClick={() => setView("board")}>
            <span className="nav-ico">▦</span> Pipeline
            <span className="nav-count">{leads.length}</span>
          </button>
          <button className={view === "list" ? "active" : ""} onClick={() => setView("list")}>
            <span className="nav-ico">☰</span> All leads
            <span className="nav-count">{leads.length}</span>
          </button>
        </nav>
        <div className="sidebar-foot">
          <div className="user-chip" title={user.email || ""}>{actorName}</div>
          <button className="btn btn-ghost btn-small" onClick={() => signOut(auth)}>Sign out</button>
        </div>
      </aside>

      <div className="content">
        <header className="page-head">
          <div className="page-title">
            <h1>{view === "board" ? "Pipeline" : "All leads"}</h1>
            <p className="muted">
              {filtered.length} of {leads.length} leads
              {search.trim() ? " — filtered by your search" : ""}
            </p>
          </div>
          <div className="page-actions">
            <input
              className="search"
              placeholder="Search name, business or phone…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <button className="btn btn-primary" onClick={() => setShowForm(true)}>+ Add lead</button>
          </div>
        </header>

        <main className="main">
          {view === "board" ? (
            <PipelineBoard leads={filtered} tenantId={tenantId} actorName={actorName} onOpen={setSelected} stages={stages} />
          ) : (
            <LeadList leads={filtered} onOpen={setSelected} stages={stages} />
          )}
        </main>
      </div>

      {selected && (
        <LeadDetail
          lead={selected}
          tenantId={tenantId}
          actorName={actorName}
          onClose={() => setSelected(null)}
          stages={stages}
        />
      )}
      {showForm && (
        <LeadForm
          tenantId={tenantId}
          actorName={actorName}
          onClose={() => setShowForm(false)}
          onOpenLead={setSelected}
        />
      )}
    </div>
  );
}
