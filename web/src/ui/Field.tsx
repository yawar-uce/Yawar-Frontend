import {
  forwardRef,
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react';

/** Attributes a control needs to be wired to its Field. */
/** Joins aria-describedby id lists, skipping empty ones. */
function mergeIds(...lists: (string | undefined)[]): string | undefined {
  return lists.filter(Boolean).join(' ') || undefined;
}

export interface FieldControlProps {
  id: string;
  'aria-describedby'?: string;
  'aria-invalid'?: true;
  required?: boolean;
}

export interface FieldProps {
  /** Visible label text (Spanish). */
  label: ReactNode;
  /** Helper text linked with aria-describedby. */
  hint?: ReactNode;
  /** Error text; marks the control aria-invalid and is announced (role="alert"). */
  error?: ReactNode;
  /** Gives the error paragraph role="alert" (default). Pass false when a form summary announces the errors. */
  announceError?: boolean;
  /** Adds the visible "(obligatorio)" marker and the required attribute. */
  required?: boolean;
  /** Control id; generated when omitted. */
  id?: string;
  className?: string;
  /** Receives the props to spread on the control. */
  children: (control: FieldControlProps) => ReactNode;
}

export function Field({
  label,
  hint,
  error,
  announceError = true,
  required,
  id,
  className,
  children,
}: FieldProps) {
  const generated = useId();
  const controlId = id ?? generated;
  const hintId = hint ? `${controlId}-hint` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={['ui-field', className].filter(Boolean).join(' ')}>
      <label className="ui-field__label" htmlFor={controlId}>
        {label}
        {required && <span className="ui-field__required"> (obligatorio)</span>}
      </label>
      {hint && (
        <p className="ui-field__hint" id={hintId}>
          {hint}
        </p>
      )}
      {children({
        id: controlId,
        'aria-describedby': describedBy,
        'aria-invalid': error ? true : undefined,
        required: required || undefined,
      })}
      {error && (
        <p className="ui-field__error" id={errorId} role={announceError ? 'alert' : undefined}>
          {error}
        </p>
      )}
    </div>
  );
}

type FieldWrapperProps = Pick<FieldProps, 'label' | 'hint' | 'error' | 'announceError' | 'required'>;

export type TextInputProps = FieldWrapperProps & Omit<InputHTMLAttributes<HTMLInputElement>, 'required'>;

export const TextInput = forwardRef<HTMLInputElement, TextInputProps>(function TextInput(
  {
    label,
    hint,
    error,
    announceError,
    required,
    id,
    className,
    type = 'text',
    'aria-describedby': describedBy,
    ...rest
  },
  ref,
) {
  return (
    <Field label={label} hint={hint} error={error} announceError={announceError} required={required} id={id}>
      {(control) => (
        <input
          {...rest}
          {...control}
          aria-describedby={mergeIds(control['aria-describedby'], describedBy)}
          ref={ref} type={type} className={['ui-input', className].filter(Boolean).join(' ')} />
      )}
    </Field>
  );
});

export type SelectProps = FieldWrapperProps & Omit<SelectHTMLAttributes<HTMLSelectElement>, 'required'>;

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  {
    label,
    hint,
    error,
    announceError,
    required,
    id,
    className,
    children,
    'aria-describedby': describedBy,
    ...rest
  },
  ref,
) {
  return (
    <Field label={label} hint={hint} error={error} announceError={announceError} required={required} id={id}>
      {(control) => (
        <span className="ui-select">
          <select
            {...rest}
            {...control}
            aria-describedby={mergeIds(control['aria-describedby'], describedBy)}
            ref={ref} className={['ui-input', className].filter(Boolean).join(' ')}>
            {children}
          </select>
        </span>
      )}
    </Field>
  );
});
