export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

export type PasswordPolicyViolation = 'TOO_SHORT' | 'TOO_LONG' | 'NOT_COMPLEX';

/**
 * Política institucional (spec §5.5, ajustada em B2): 8 a 128 caracteres,
 * com ao menos 1 letra e 1 número ou caractere especial. A senha NÃO é trimada.
 */
export function checkPasswordPolicy(plain: string): PasswordPolicyViolation | null {
  const length = [...plain].length; // code points
  if (length < PASSWORD_MIN_LENGTH) return 'TOO_SHORT';
  if (length > PASSWORD_MAX_LENGTH) return 'TOO_LONG';
  const hasLetter = /\p{L}/u.test(plain);
  const hasDigitOrSymbol = /[\p{N}\p{S}\p{P}]/u.test(plain);
  return hasLetter && hasDigitOrSymbol ? null : 'NOT_COMPLEX';
}
