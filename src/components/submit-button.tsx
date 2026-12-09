"use client";

import { useFormStatus } from "react-dom";

const STYLES = {
  primary: "border-2 border-ink bg-ink text-white hover:bg-sign hover:text-ink",
  secondary: "border-2 border-ink bg-white hover:bg-sign",
};

/**
 * A form button that shows it is working. Server actions give no feedback on their
 * own, which matters for slow ones such as the Strava history import.
 */
export function SubmitButton({
  children,
  pending: pendingLabel,
  note,
  variant = "secondary",
  disabled,
  className,
}: {
  children: React.ReactNode;
  /** Button text while the action runs. */
  pending?: string;
  /** Longer message shown under the button while the action runs. */
  note?: string;
  variant?: keyof typeof STYLES;
  disabled?: boolean;
  /** Replaces the default size and shape. */
  className?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <>
      <button
        disabled={pending || disabled}
        aria-busy={pending}
        className={`inline-flex items-center gap-2 font-bold disabled:cursor-not-allowed disabled:opacity-60 ${className ?? "rounded-md px-3 py-1.5 text-sm"} ${STYLES[variant]}`}
      >
        {pending && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />}
        {pending ? (pendingLabel ?? children) : children}
      </button>
      {pending && note && (
        <p role="status" className="mt-2 basis-full text-sm text-black/60">{note}</p>
      )}
    </>
  );
}
