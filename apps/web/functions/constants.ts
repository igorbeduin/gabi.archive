/**
 * Password gate for Cloudflare Pages (adapted from cloudflare-pages-auth, MIT).
 * @see https://github.com/Charca/cloudflare-pages-auth
 */

export const CFP_COOKIE_KEY = 'CFP-Auth-Key';

/** Default: 1 week */
export const CFP_COOKIE_MAX_AGE = 60 * 60 * 24 * 7;

/** Paths that skip the gate (e.g. `/favicon.ico` if needed). */
export const CFP_ALLOWED_PATHS: string[] = [];
