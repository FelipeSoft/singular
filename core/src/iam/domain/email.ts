export const EMAIL_MAX_LENGTH = 255;
const LOCAL_PART_MAX_LENGTH = 64;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

/** Normaliza o e-mail para comparação/armazenamento: trim + lowercase. */
export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

/** Valida um e-mail já normalizado. */
export function isValidEmail(normalized: string): boolean {
  if (normalized.length === 0 || normalized.length > EMAIL_MAX_LENGTH) return false;
  if (!EMAIL_PATTERN.test(normalized)) return false;
  const localPart = normalized.slice(0, normalized.indexOf('@'));
  return localPart.length > 0 && localPart.length <= LOCAL_PART_MAX_LENGTH;
}
