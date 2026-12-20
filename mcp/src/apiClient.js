/**
 * Read-only client for the existing Student backend API.
 *
 * Why the API instead of direct MongoDB access:
 * - No database credentials are needed in the MCP client config at all.
 * - Every request goes through the backend's existing authMiddleware +
 *   requireAdmin checks, so role enforcement stays in one place.
 * - Only three hardcoded GET endpoints are reachable from here; there is
 *   no way for a tool caller to supply an arbitrary path, method or URL.
 */

const REQUEST_TIMEOUT_MS = 15_000;
const MAX_RESPONSE_CHARS = 200_000;

// Defense in depth: the backend already excludes these fields, but strip
// them again so a future backend change cannot leak them through MCP.
const SENSITIVE_KEYS = new Set([
    'password',
    'resetpasswordtokenhash',
    'resetpasswordexpires',
    'resetpasswordtoken',
    'token',
    'secret',
]);

export function sanitize(value) {
    if (Array.isArray(value)) return value.map(sanitize);
    if (value && typeof value === 'object') {
        const out = {};
        for (const [key, val] of Object.entries(value)) {
            if (SENSITIVE_KEYS.has(key.toLowerCase())) continue;
            out[key] = sanitize(val);
        }
        return out;
    }
    return value;
}

/**
 * Build the exact request for one of the allowlisted endpoints.
 * Exported (pure, no I/O) so tests can verify request building without
 * a real token or network. `path` must be one of the hardcoded paths
 * used by the tools below; query values are URL-encoded by URLSearchParams.
 */
export function buildRequest({ apiBaseUrl, apiToken }, path, query = {}) {
    const url = new URL(apiBaseUrl + path);
    for (const [key, val] of Object.entries(query)) {
        if (val === undefined || val === null || val === '') continue;
        url.searchParams.set(key, String(val));
    }
    return {
        url: url.toString(),
        init: {
            method: 'GET',
            headers: {
                Authorization: `Bearer ${apiToken}`,
                Accept: 'application/json',
            },
            // Never follow redirects: a redirect must not be able to
            // bounce the Authorization header to another origin.
            redirect: 'error',
        },
    };
}

export class ApiError extends Error {
    constructor(message) {
        super(message);
        this.name = 'ApiError';
    }
}

/**
 * GET one allowlisted endpoint and return the sanitized JSON body.
 * `fetchImpl` is injectable for unit tests. Error messages never include
 * the token or the raw upstream body.
 */
export async function apiGet(config, path, query = {}, fetchImpl = fetch) {
    const { url, init } = buildRequest(config, path, query);
    let response;
    try {
        response = await fetchImpl(url, {
            ...init,
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
    } catch (error) {
        if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
            throw new ApiError('Student backend API request timed out.');
        }
        throw new ApiError('Could not reach the Student backend API.');
    }

    if (response.status === 401 || response.status === 403) {
        throw new ApiError(
            `Student backend API rejected the credentials (HTTP ${response.status}). ` +
                'STUDENT_API_TOKEN must be a valid, unexpired admin JWT (backend tokens expire after 7 days); refresh it in the MCP client env config.'
        );
    }
    if (!response.ok) {
        throw new ApiError(`Student backend API request failed (HTTP ${response.status}).`);
    }

    const text = await response.text();
    if (text.length > MAX_RESPONSE_CHARS) {
        throw new ApiError('Student backend API response was unexpectedly large; refusing to return it.');
    }
    let data;
    try {
        data = JSON.parse(text);
    } catch {
        throw new ApiError('Student backend API returned a non-JSON response.');
    }
    return sanitize(data);
}
