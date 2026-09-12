const ALLOWED_PREFIXES = [
  'archive/',
  'branding/',
  'catalogs/',
  'colagens/',
  'hover/',
  'showcase/',
  'trabalhos/',
  'videos/',
] as const;

export function isSafeR2ObjectKey(key: string): boolean {
  if (!key || key.length > 512) {
    return false;
  }
  if (key.includes('..') || key.includes('\\') || key.startsWith('/') || key.includes('\0')) {
    return false;
  }
  return ALLOWED_PREFIXES.some((prefix) => key.startsWith(prefix));
}
