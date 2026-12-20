import { z } from 'zod';
import { apiGet, ApiError } from './apiClient.js';

/**
 * The complete, read-only tool surface. Each tool maps to exactly one
 * existing backend GET endpoint (all admin-only except department list,
 * which still requires a valid JWT):
 *
 *   dashboard_stats   -> GET /api/dashboard/summary   (auth + admin)
 *   search_students   -> GET /api/student             (auth + admin)
 *                        ?search=&department=&page=&limit=
 *   list_departments  -> GET /api/department          (auth)
 *
 * There are no write tools and no generic request tool.
 */

const OBJECT_ID_RE = /^[0-9a-fA-F]{24}$/;
const MAX_LIMIT = 50;

const clampInt = (value, fallback, min, max) => {
    const n = Number.parseInt(value, 10);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
};

const toToolResult = (data) => ({
    content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
});

const toToolError = (error) => ({
    isError: true,
    content: [
        {
            type: 'text',
            text: error instanceof ApiError ? error.message : 'Unexpected error in Student MCP tool.',
        },
    ],
});

/**
 * Tool handlers, separated from MCP registration so they can be unit
 * tested with a mock fetch. Each returns an MCP tool result object;
 * failures are tool errors (isError), never thrown secrets or stack traces.
 */
export function createToolHandlers(config, fetchImpl = fetch) {
    return {
        async dashboard_stats() {
            try {
                return toToolResult(await apiGet(config, '/api/dashboard/summary', {}, fetchImpl));
            } catch (error) {
                return toToolError(error);
            }
        },

        async search_students(args = {}) {
            try {
                const search =
                    typeof args.search === 'string' ? args.search.trim().slice(0, 100) : '';
                const department =
                    typeof args.department === 'string' ? args.department.trim() : '';
                if (department && !OBJECT_ID_RE.test(department)) {
                    return toToolError(
                        new ApiError('department must be a 24-character hex department id (see list_departments).')
                    );
                }
                const query = {
                    search: search || undefined,
                    department: department || undefined,
                    page: clampInt(args.page, 1, 1, 10_000),
                    limit: clampInt(args.limit, 20, 1, MAX_LIMIT),
                };
                return toToolResult(await apiGet(config, '/api/student', query, fetchImpl));
            } catch (error) {
                return toToolError(error);
            }
        },

        async list_departments() {
            try {
                return toToolResult(await apiGet(config, '/api/department', {}, fetchImpl));
            } catch (error) {
                return toToolError(error);
            }
        },
    };
}

const READ_ONLY = {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: true,
};

export function registerTools(server, config, fetchImpl = fetch) {
    const handlers = createToolHandlers(config, fetchImpl);

    server.registerTool(
        'dashboard_stats',
        {
            title: 'Dashboard statistics',
            description:
                'Read-only. Total students, total departments, total salary and leave summary from the Student app backend (GET /api/dashboard/summary, admin only).',
            inputSchema: {},
            annotations: READ_ONLY,
        },
        handlers.dashboard_stats
    );

    server.registerTool(
        'search_students',
        {
            title: 'Search students',
            description:
                'Read-only. Search/list students (GET /api/student, admin only). Optional search text matches name, email, studentId or designation; optional department filters by department id; page/limit paginate (limit max 50).',
            inputSchema: {
                search: z.string().max(100).optional().describe('Search text (name, email, studentId, designation)'),
                department: z
                    .string()
                    .regex(OBJECT_ID_RE)
                    .optional()
                    .describe('Department id (24-char hex, from list_departments)'),
                page: z.number().int().min(1).max(10000).optional().describe('Page number (default 1)'),
                limit: z.number().int().min(1).max(MAX_LIMIT).optional().describe('Results per page (default 20, max 50)'),
            },
            annotations: READ_ONLY,
        },
        handlers.search_students
    );

    server.registerTool(
        'list_departments',
        {
            title: 'List departments',
            description:
                'Read-only. List all departments (GET /api/department). Use the returned ids to filter search_students.',
            inputSchema: {},
            annotations: READ_ONLY,
        },
        handlers.list_departments
    );

    return handlers;
}
