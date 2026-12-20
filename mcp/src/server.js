#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { loadConfig, ConfigError } from './config.js';
import { registerTools } from './tools.js';

/**
 * Student app MCP server (stdio, read-only).
 *
 * Security model:
 * - Refuses to start unless STUDENT_MCP_TOKEN (>= 32 chars, optionally
 *   pinned via STUDENT_MCP_TOKEN_SHA256) and STUDENT_API_TOKEN (admin
 *   JWT) are present in the environment. Nothing is served
 *   unauthenticated: without the env tokens the process exits before
 *   the MCP transport is connected, so no tool can be listed or called.
 * - Data access itself is authorized by the backend: every tool call is
 *   a GET to the existing API with `Authorization: Bearer <JWT>`, where
 *   authMiddleware + requireAdmin enforce validity and role.
 * - stdout is reserved for MCP JSON-RPC; diagnostics go to stderr and
 *   never include secret values. No .env file is read.
 */

let config;
try {
    config = loadConfig(process.env);
} catch (error) {
    if (error instanceof ConfigError) {
        console.error(`student-app-mcp: ${error.message}`);
        process.exit(1);
    }
    throw error;
}

const server = new McpServer({
    name: 'student-app',
    version: '1.0.0',
});

registerTools(server, config);

const transport = new StdioServerTransport();
await server.connect(transport);
console.error('student-app-mcp: ready (read-only tools: dashboard_stats, search_students, list_departments)');
