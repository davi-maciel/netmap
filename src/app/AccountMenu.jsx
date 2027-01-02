"use client";

import { useId, useRef } from "react";
import ApiKeysButton from "./ApiKeysButton";
import LogoutButton from "./LogoutButton";
import styles from "./page.module.css";

export default function AccountMenu({ email, onApiKeys, onLogout }) {
  const id = useId();
  const panel = useRef(null);
  const initial = email?.trim().charAt(0).toUpperCase() || "?";

  function choose(action) {
    panel.current.hidePopover();
    action();
  }

  return (
    <>
      <button
        type="button"
        aria-label="Account menu"
        title={email}
        popoverTarget={id}
        className={`${styles.accountButton} absolute z-20 size-12 grid place-items-center rounded-full bg-white/95 shadow-lg hover:bg-white`}
      >
        <span className="grid size-10 place-items-center rounded-full bg-blue-800 text-lg font-semibold text-white">
          {initial}
        </span>
      </button>
      <div
        ref={panel}
        id={id}
        popover="auto"
        className={`${styles.accountPanel} rounded-2xl bg-white/95 p-2 shadow-xl backdrop-blur-md`}
      >
        <div className="border-b border-slate-200 px-3 py-3 mb-1">
          <p className="text-xs font-medium text-slate-500">Signed in as</p>
          <p className="mt-1 text-sm font-semibold text-slate-900 wrap-anywhere">{email || "No email available"}</p>
        </div>
        <ApiKeysButton onClick={() => choose(onApiKeys)} />
        <LogoutButton onClick={() => choose(onLogout)} />
      </div>
    </>
  );
}
