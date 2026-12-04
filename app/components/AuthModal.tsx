"use client";

import { useEffect } from "react";
import AuthCard, { type AuthMode, type AuthResult, type AuthUser } from "./AuthCard";

export type { AuthMode, AuthResult, AuthUser };

interface AuthModalProps {
  open: boolean;
  mode: AuthMode;
  recoveryCode?: string | null;
  accountUsername?: string;
  onClose: () => void;
  onModeChange: (mode: AuthMode) => void;
  onSuccess: (result: AuthResult) => void;
}

export default function AuthModal(props: AuthModalProps) {
  const { open, mode, recoveryCode, accountUsername, onClose, onModeChange, onSuccess } = props;
  const requiredSetup = mode === "setup";
  const inRecoveryStage = Boolean(recoveryCode);
  const canDismiss = !requiredSetup && !inRecoveryStage;

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && canDismiss) onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [canDismiss, onClose, open]);

  if (!open) return null;

  return (
    <div
      className="auth-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && canDismiss) onClose();
      }}
    >
      <div style={{ position: "relative", width: "min(100%, 440px)" }}>
        {canDismiss && (
          <button
            type="button"
            className="auth-close"
            onClick={onClose}
            aria-label="Close sign-in dialog"
            style={{ zIndex: 2 }}
          >
            ✕
          </button>
        )}
        <AuthCard
          key={`${mode}:${recoveryCode ?? ""}`}
          mode={mode}
          recoveryCode={recoveryCode}
          accountUsername={accountUsername}
          variant="modal"
          onModeChange={onModeChange}
          onSuccess={onSuccess}
          onDone={onClose}
        />
      </div>
    </div>
  );
}
