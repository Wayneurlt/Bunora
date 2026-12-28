import type { ApiErrorBody } from './useApi';

interface FormLike {
  setErrors: (errors: { name: string; message: string }[], name?: string) => void;
}

/** Pushes server-side field errors into a UForm so they appear beside the right inputs. */
export function applyFieldErrors(form: FormLike | null | undefined, err: ApiErrorBody, prefix = '') {
  if (!form || !err.fieldErrors) return false;
  const errors = Object.entries(err.fieldErrors)
    .filter(([name]) => !prefix || name.startsWith(prefix))
    .map(([name, message]) => ({ name: prefix ? name.slice(prefix.length) : name, message }));
  if (errors.length) form.setErrors(errors);
  return errors.length > 0;
}
