"use client";
import Link from "next/link";
import { useEffect, useState } from "react";

export function Raven() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 15c3-1 5-3 6-6 1-3 4-5 7-5 2 0 4 1 5 3l-3 1c1 2 1 5-1 7-2 3-6 4-10 4l-4 2 1-3-2-1 1-2z" />
    </svg>
  );
}

export function TopBar({ onHome }: { onHome?: () => void }) {
  const [local, setLocal] = useState(false);
  useEffect(() => setLocal(["localhost", "127.0.0.1"].includes(window.location.hostname)), []);
  return (
    <header className="topbar">
      <div className="in gut">
        {onHome ? (
          <button className="brand" type="button" onClick={onHome}>
            <Raven />
            Huginn
          </button>
        ) : (
          <Link className="brand" href="/" style={{ color: "inherit", textDecoration: "none" }}>
            <Raven />
            Huginn
          </Link>
        )}
        <span className="badge">v1 beta</span>
        <span className="spacer" />
        <Link className="navlink" href="/how-it-works">
          How it works
        </Link>
        {local && (
          <Link className="navlink" href="/admin">
            Dashboard
          </Link>
        )}
      </div>
    </header>
  );
}
