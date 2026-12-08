export const EMAIL_MAX_LENGTH = 255;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

/** Mesma regra do IAM (trim + minúsculas), para o e-mail do cadastro casar com o de login. */
export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidEmail(normalized: string): boolean {
  if (normalized.length === 0 || normalized.length > EMAIL_MAX_LENGTH) return false;
  if (!EMAIL_PATTERN.test(normalized)) return false;
  const localPart = normalized.slice(0, normalized.indexOf('@'));
  return localPart.length > 0 && localPart.length <= 64;
}
