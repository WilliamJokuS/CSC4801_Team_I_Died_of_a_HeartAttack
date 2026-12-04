import bcrypt from 'bcryptjs';

// bcrypt with a per-hash random salt (FP-AUTH-2). Cost 12 ≈ 200-300 ms per hash.
const COST = 12;

// Reject C0/C1 control characters (including NUL, LF, CR, TAB), DEL, Unicode line/paragraph
// separators (U+2028, U+2029), and unpaired UTF-16 surrogates so every registered password is
// valid UTF-8 and faithfully replayable through a standard HTML <input type="password">.
const DISALLOWED_PASSWORD_CHARS = /[\u0000-\u001F\u007F-\u009F\u2028\u2029\uD800-\uDFFF]/u;

export function isBcryptCompatiblePassword(plain: string): boolean {
  return !plain.includes('\0') && !bcrypt.truncates(plain);
}

export function isAllowedRegistrationPassword(plain: string): boolean {
  return !DISALLOWED_PASSWORD_CHARS.test(plain);
}

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, COST);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  if (!isBcryptCompatiblePassword(plain)) {
    await bcrypt.compare('', DUMMY_HASH);
    return false;
  }
  return bcrypt.compare(plain, hash);
}

// Keep the bcrypt cost on login attempts with an unknown email or invalid password input.
export const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', COST);
