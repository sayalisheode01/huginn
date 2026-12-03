"use client";
import { useState } from "react";

export function DomainActions({ domain, status }: { domain: string; status: string }) {
  const [s, setS] = useState(status);
  const set = async (decision: string) => {
    const r = await fetch("/api/admin/domains", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ domain, decision }) });
    if (r.ok) setS(decision);
  };
  if (s !== "pending") return <span className="note">{s} · <button className="btn ghost" type="button" onClick={() => set("pending")}>Undo</button></span>;
  return (
    <span style={{ display: "flex", gap: 6 }}>
      <button className="btn" type="button" onClick={() => set("approved")}>Approve</button>
      <button className="btn" type="button" onClick={() => set("rejected")}>Reject</button>
    </span>
  );
}
