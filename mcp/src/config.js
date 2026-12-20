import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * Configuration is read ONLY from the process environment (set by the MCP
 * client config). This server never reads a .env file and never prints
 * secret values. Error messages name the variable, never its value.
 */

export const DEFAULT_API_BASE_URL = 'https://student-backend-beryl.vercel.app';

const MIN_MCP_TOKEN_LENGTH = 32;

export class ConfigError extends Error {
    constructor(message) {
        super(message);
        this.name = 'ConfigError';
    }
}

const sha256Hex = (value) => createHash('sha256').update(value, 'utf8').digest('hex');

/**
 * Validate the API base URL so the admin JWT can never be sent over
 * plaintext HTTP to a remote host, or smuggled inside the URL itself.
 * Plain HTTP is allowed only for loopback (local development backend).
 */
export function validateApiBaseUrl(raw) {
    let url;
    try {
        url = new URL(raw);
    } catch {
        throw new ConfigError('STUDENT_API_BASE_URL is not a valid URL.');
    }
    if (url.username || url.password) {
        throw new ConfigError('STUDENT_API_BASE_URL must not contain credentials.');
    }
    if (url.search || url.hash) {
        throw new ConfigError('STUDENT_API_BASE_URL must not contain a query string or fragment.');
    }
    const isLoopback = ['localhost', '127.0.0.1', '::1'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback)) {
        throw new ConfigError(
            'STUDENT_API_BASE_URL must use https:// (http:// is allowed only for localhost).'
        );
    }
    // Normalise: no trailing slash, so path joining below is exact.
    return url.toString().replace(/\/+$/, '');
}

/**
 * Load and validate config. Throws ConfigError (server refuses to start)
 * when anything required is missing or mismatched:
 *
 * - STUDENT_MCP_TOKEN: required, >= 32 chars. This is the local gate:
 *   the operator must consciously configure a secret before this process
 *   will serve anything at all. Generate one with `openssl rand -hex 32`.
 * - STUDENT_MCP_TOKEN_SHA256 (optional pin): if set, the SHA-256 hex of
 *   STUDENT_MCP_TOKEN must match it (constant-time compare), otherwise
 *   the server refuses to start. Lets a wrapper/launcher pin the expected
 *   token without the MCP client config holding the comparison value in
 *   the same place.
 * - STUDENT_API_TOKEN: required. Admin JWT for the Student backend API
 *   (Authorization: Bearer ...). This is the real data-access credential;
 *   the backend verifies it and enforces the admin role on every call.
 *   Backend JWTs expire after 7 days, so this must be refreshed regularly.
 * - STUDENT_API_BASE_URL (optional): defaults to the live backend.
 */
export function loadConfig(env = process.env) {
    const mcpToken = typeof env.STUDENT_MCP_TOKEN === 'string' ? env.STUDENT_MCP_TOKEN : '';
    if (!mcpToken) {
        throw new ConfigError(
            'STUDENT_MCP_TOKEN is not set. Refusing to start: set it in the MCP client env config (generate with: openssl rand -hex 32).'
        );
    }
    if (mcpToken.length < MIN_MCP_TOKEN_LENGTH) {
        throw new ConfigError(
            `STUDENT_MCP_TOKEN is too short (minimum ${MIN_MCP_TOKEN_LENGTH} characters). Refusing to start.`
        );
    }

    const pinnedHash =
        typeof env.STUDENT_MCP_TOKEN_SHA256 === 'string'
            ? env.STUDENT_MCP_TOKEN_SHA256.trim().toLowerCase()
            : '';
    if (pinnedHash) {
        if (!/^[0-9a-f]{64}$/.test(pinnedHash)) {
            throw new ConfigError(
                'STUDENT_MCP_TOKEN_SHA256 must be a 64-character hex SHA-256 digest. Refusing to start.'
            );
        }
        const actual = Buffer.from(sha256Hex(mcpToken), 'utf8');
        const expected = Buffer.from(pinnedHash, 'utf8');
        if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
            throw new ConfigError(
                'STUDENT_MCP_TOKEN does not match STUDENT_MCP_TOKEN_SHA256. Refusing to start.'
            );
        }
    }

    const apiToken = typeof env.STUDENT_API_TOKEN === 'string' ? env.STUDENT_API_TOKEN.trim() : '';
    if (!apiToken) {
        throw new ConfigError(
            'STUDENT_API_TOKEN is not set. Refusing to start: set it to an admin JWT for the Student backend API in the MCP client env config.'
        );
    }
    if (apiToken === mcpToken) {
        throw new ConfigError(
            'STUDENT_API_TOKEN and STUDENT_MCP_TOKEN must be different values. Refusing to start.'
        );
    }
    // A JWT is three base64url segments. Catch obvious misconfiguration
    // (e.g. pasting a password) before any request is made. The backend
    // remains the authority that verifies signature, expiry and role.
    if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(apiToken)) {
        throw new ConfigError(
            'STUDENT_API_TOKEN does not look like a JWT (expected three dot-separated segments). Refusing to start.'
        );
    }

    const apiBaseUrl = validateApiBaseUrl(
        typeof env.STUDENT_API_BASE_URL === 'string' && env.STUDENT_API_BASE_URL.trim()
            ? env.STUDENT_API_BASE_URL.trim()
            : DEFAULT_API_BASE_URL
    );

    return Object.freeze({ mcpToken, apiToken, apiBaseUrl });
}
