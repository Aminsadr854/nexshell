import React from "react";

interface FrostedSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: string;
  color?: string;
  disabled?: boolean;
}

/**
 * 120fps GPU-composited Apple-style frosted switch.
 * Avoids spinning up a second Three.js WebGL context inside Settings/Modals.
 */
export const FrostedSwitch: React.FC<FrostedSwitchProps> = ({
  checked,
  onChange,
  label,
  description,
  color = "#6366f1",
  disabled = false,
}) => {
  return (
    <label
      className={`inline-flex items-center gap-3 select-none ${
        disabled ? "opacity-45 cursor-not-allowed" : "cursor-pointer"
      }`}
    >
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => !disabled && onChange(!checked)}
        className="relative inline-flex h-[24px] w-[44px] shrink-0 items-center rounded-full border border-white/15 p-[2px] transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3291FF]"
        style={{
          backgroundColor: checked ? color : "rgba(255, 255, 255, 0.14)",
          boxShadow: checked
            ? `inset 0 1px 1px rgba(255,255,255,0.28), 0 0 12px ${color}44`
            : "inset 0 1px 2px rgba(0,0,0,0.35)",
        }}
      >
        <span
          aria-hidden
          className="block h-[18px] w-[22px] rounded-full bg-white shadow-md transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{
            transform: checked ? "translateX(16px)" : "translateX(0px)",
          }}
        />
      </button>
      <span className="flex flex-col">
        <span className="text-xs font-medium text-slate-100">{label}</span>
        {description && (
          <span className="text-[11px] text-slate-400 mt-0.5">{description}</span>
        )}
      </span>
    </label>
  );
};
