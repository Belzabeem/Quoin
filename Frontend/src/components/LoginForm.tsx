import React, { useEffect, useRef, useState } from 'react';
import { isValidStellarPublicKey } from '../../app/lib/auth';

export interface LoginFormProps {
  onSubmit?: (credentials: {
    publicKey: string;
    signature: string;
    nonce: string;
  }) => Promise<void> | void;
}

type FieldKey = 'publicKey' | 'signature' | 'nonce';
type FieldErrors = Partial<Record<FieldKey, string>>;

const FIELD_ORDER: FieldKey[] = ['publicKey', 'signature', 'nonce'];

/**
 * Normalize a pasted public key for validation/login:
 * trim surrounding whitespace and uppercase (StrKey is case-insensitive in
 * practice but G-keys are stored uppercase). Signature and nonce are left
 * exactly as the user provided them so the signed message stays valid.
 */
export function normalizePublicKeyInput(raw: string): string {
  return raw.trim().toUpperCase();
}

function validate(values: Record<FieldKey, string>): FieldErrors {
  const errors: FieldErrors = {};
  const key = normalizePublicKeyInput(values.publicKey);
  if (!key) {
    errors.publicKey = 'Stellar public key is required.';
  } else if (!isValidStellarPublicKey(key)) {
    errors.publicKey = 'Invalid Stellar public key. Check the G… key and try again.';
  }
  if (!values.signature.trim()) errors.signature = 'Signature is required.';
  // Nonce is required but must not be altered — only emptiness is checked.
  if (!values.nonce.trim()) errors.nonce = 'Nonce is required.';
  return errors;
}

export const LoginForm: React.FC<LoginFormProps> = ({ onSubmit }) => {
  const [publicKey, setPublicKey] = useState('');
  const [signature, setSignature] = useState('');
  const [nonce, setNonce] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitting, setSubmitting] = useState(false);

  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);
  const errorRef = useRef<HTMLDivElement | null>(null);
  const inputRefs = useRef<Partial<Record<FieldKey, HTMLInputElement | null>>>({});

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (inFlightRef.current) return;
    setError(null);

    const found = validate({ publicKey, signature, nonce });
    setFieldErrors(found);
    const firstInvalid = FIELD_ORDER.find((key) => found[key]);
    if (firstInvalid) {
      inputRefs.current[firstInvalid]?.focus();
      return;
    }

    // Trim + uppercase the key only; keep the exact signed nonce and signature.
    const normalizedKey = normalizePublicKeyInput(publicKey);
    // Reflect the cleaned key in the field so the user sees what was sent.
    setPublicKey(normalizedKey);

    inFlightRef.current = true;
    setSubmitting(true);
    try {
      if (onSubmit) {
        await onSubmit({
          publicKey: normalizedKey,
          signature, // exact
          nonce, // exact — must match what the wallet signed
        });
      }
    } catch (err) {
      if (!mountedRef.current) return;
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Login failed. Please check your credentials and try again.';
      setError(message);
      window.setTimeout(() => errorRef.current?.focus(), 0);
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) setSubmitting(false);
    }
  };

  const fieldProps = (key: FieldKey, autoComplete: string) => {
    const message = fieldErrors[key];
    return {
      id: key,
      name: key,
      type: 'text' as const,
      ref: (el: HTMLInputElement | null) => {
        inputRefs.current[key] = el;
      },
      autoComplete,
      autoCapitalize: 'none' as const,
      autoCorrect: 'off' as const,
      spellCheck: false,
      required: true,
      'aria-required': true as const,
      'aria-invalid': message ? true : undefined,
      'aria-describedby': message ? `${key}-error` : undefined,
      'aria-errormessage': message ? `${key}-error` : undefined,
      disabled: submitting,
    };
  };

  const renderFieldError = (key: FieldKey) =>
    fieldErrors[key] ? (
      <p
        id={`${key}-error`}
        className="login-field-error"
        style={{ color: 'red', margin: '0.25rem 0 0' }}
      >
        {fieldErrors[key]}
      </p>
    ) : null;

  const clearFieldError = (key: FieldKey) => {
    if (fieldErrors[key]) setFieldErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  return (
    <form onSubmit={handleSubmit} noValidate aria-busy={submitting}>
      {error && (
        <div
          ref={errorRef}
          role="alert"
          tabIndex={-1}
          className="login-error"
          style={{ color: 'red', marginBottom: '1rem' }}
        >
          {error}
        </div>
      )}

      <div>
        <label htmlFor="publicKey">Stellar Public Key</label>
        <input
          {...fieldProps('publicKey', 'username')}
          value={publicKey}
          onChange={(e) => {
            setPublicKey(e.target.value);
            clearFieldError('publicKey');
          }}
          onBlur={() => {
            // Soft-normalize on blur so pasted keys with whitespace clean up
            // without fighting mid-edit typing.
            const next = normalizePublicKeyInput(publicKey);
            if (next !== publicKey) setPublicKey(next);
          }}
          placeholder="G…"
        />
        {renderFieldError('publicKey')}
      </div>

      <div>
        <label htmlFor="signature">Signature</label>
        <input
          {...fieldProps('signature', 'off')}
          value={signature}
          onChange={(e) => {
            setSignature(e.target.value);
            clearFieldError('signature');
          }}
        />
        {renderFieldError('signature')}
      </div>

      <div>
        <label htmlFor="nonce">Nonce</label>
        <input
          {...fieldProps('nonce', 'off')}
          value={nonce}
          onChange={(e) => {
            setNonce(e.target.value);
            clearFieldError('nonce');
          }}
        />
        {renderFieldError('nonce')}
      </div>

      <button type="submit" disabled={submitting} aria-busy={submitting}>
        {submitting ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  );
};

export default LoginForm;
