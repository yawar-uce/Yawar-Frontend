import { forwardRef, type AnchorHTMLAttributes, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'md' | 'lg';

interface LookProps {
  /** Visual style. Defaults to `primary`. */
  variant?: ButtonVariant;
  /** `md` and `lg` are both at least 44 x 44 px. Defaults to `md`. */
  size?: ButtonSize;
  /** Decorative icon shown before the label (it is hidden from assistive technology). */
  icon?: ReactNode;
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, LookProps {
  /**
   * Shows a spinner and sets aria-busy and aria-disabled; clicks are ignored. The button is not
   * natively disabled, so it keeps keyboard focus. The label stays visible.
   */
  loading?: boolean;
}

export type ButtonLinkProps = Omit<LinkProps, keyof LookProps> &
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, keyof LinkProps> &
  LookProps;

/** Class names shared by Button and ButtonLink so both look the same. */
export function buttonClassName(
  { variant = 'primary', size = 'md' }: LookProps,
  extra?: string,
): string {
  return ['ui-button', `ui-button--${variant}`, `ui-button--${size}`, extra].filter(Boolean).join(' ');
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant, size, icon, loading = false, disabled, className, type = 'button', children, onClick, ...rest },
  ref,
) {
  return (
    <button
      {...rest}
      ref={ref}
      type={type}
      className={buttonClassName({ variant, size }, className)}
      disabled={disabled}
      aria-busy={loading || undefined}
      aria-disabled={loading || undefined}
      onClick={loading ? (event) => event.preventDefault() : onClick}
    >
      {loading ? (
        <span className="ui-button__spinner" aria-hidden="true" />
      ) : (
        icon && (
          <span className="ui-button__icon" aria-hidden="true">
            {icon}
          </span>
        )
      )}
      {children}
    </button>
  );
});

export const ButtonLink = forwardRef<HTMLAnchorElement, ButtonLinkProps>(function ButtonLink(
  { variant, size, icon, className, children, ...rest },
  ref,
) {
  return (
    <Link {...rest} ref={ref} className={buttonClassName({ variant, size }, className)}>
      {icon && (
        <span className="ui-button__icon" aria-hidden="true">
          {icon}
        </span>
      )}
      {children}
    </Link>
  );
});
