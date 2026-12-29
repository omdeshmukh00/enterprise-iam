'use client';

import React from 'react';

export interface ToggleSwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label?: string;
  description?: string;
  icon?: React.ReactNode;
  id?: string;
}

export function ToggleSwitch({
  checked,
  onChange,
  disabled = false,
  label,
  description,
  icon,
  id,
}: ToggleSwitchProps) {
  const switchButton = (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label || 'Toggle'}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C47FF]/40 disabled:cursor-not-allowed disabled:opacity-50 ${
        checked ? 'bg-[#6C47FF]' : 'bg-[#D4D4D8]'
      }`}
    >
      <span
        className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ${
          checked ? 'translate-x-4' : 'translate-x-0'
        }`}
      />
    </button>
  );

  if (!label && !description && !icon) {
    return switchButton;
  }

  return (
    <div className="flex items-center justify-between gap-4 w-full">
      <div className="flex items-start gap-2.5 min-w-0">
        {icon && <span className="text-[#71717A] shrink-0 mt-0.5">{icon}</span>}
        <div className="min-w-0">
          {label && (
            <label
              htmlFor={id}
              onClick={() => !disabled && onChange(!checked)}
              className="block text-xs font-medium text-[#18181B] cursor-pointer"
            >
              {label}
            </label>
          )}
          {description && (
            <p className="text-[11px] text-[#71717A] leading-relaxed mt-0.5">{description}</p>
          )}
        </div>
      </div>
      {switchButton}
    </div>
  );
}
