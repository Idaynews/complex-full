import React, { forwardRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Eye, EyeOff } from 'lucide-react';

export interface PasswordInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  containerClassName?: string;
  toggleTestId?: string;
  showLabel?: string;
  hideLabel?: string;
  showToggle?: boolean;
}

export const PasswordInput = forwardRef<HTMLInputElement, PasswordInputProps>(
  function PasswordInput(
    {
      className = '',
      containerClassName = '',
      toggleTestId,
      showLabel,
      hideLabel,
      showToggle = true,
      disabled,
      ...rest
    },
    ref,
  ) {
    const { t } = useTranslation();
    const [visible, setVisible] = useState(false);
    const resolvedShowLabel = showLabel ?? t('uiMenus.passwordInput.show');
    const resolvedHideLabel = hideLabel ?? t('uiMenus.passwordInput.hide');
    const hasWidth = /\bw-/.test(className);
    const inputClasses = `${hasWidth ? '' : 'w-full '}${className} ${showToggle ? 'pr-10' : ''}`.trim();

    return (
      <div className={`relative ${containerClassName}`.trim()}>
        <input
          {...rest}
          ref={ref}
          disabled={disabled}
          type={showToggle && visible ? 'text' : 'password'}
          className={inputClasses}
        />
        {showToggle && (
          <button
            type="button"
            disabled={disabled}
            data-testid={toggleTestId}
            aria-label={visible ? resolvedHideLabel : resolvedShowLabel}
            aria-pressed={visible}
            title={visible ? resolvedHideLabel : resolvedShowLabel}
            onClick={() => setVisible((prev) => !prev)}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-[var(--rm-ink-muted,#5B6662)] hover:text-[var(--rm-ink,#1D2623)] focus:outline-none focus:ring-2 focus:ring-[#1F6F5C]/40 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {visible ? (
              <EyeOff className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Eye className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        )}
      </div>
    );
  },
);
