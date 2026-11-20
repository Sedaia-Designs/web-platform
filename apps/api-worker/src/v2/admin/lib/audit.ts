import type { Client } from 'pg';
import type { AuditEntry, AuditResult } from './sql.ts';
import { writeAudit } from './sql.ts';
import { InvalidAttempt } from './invalid.ts';
import { HTTPException } from 'hono/http-exception';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { AUDIT_USERNAME_MAX_LENGTH } from '~/v2/admin/constants.ts';

export interface AuditConfig {
    db: Client;
    userId?: string | null;
    username?: string | null;
    /** Dotted lowercase name such as `auth.login`; the table rejects anything else. */
    action: string;
    ip?: string | null;
    userAgent?: string | null;
}

export class Audit {
    private readonly db: Client;
    private userId: string | null;
    private username: string | null;
    /** Dotted lowercase name such as `auth.login`; the table rejects anything else. */
    private readonly action: string;
    private ip: string | null;
    private userAgent: string | null;

    constructor(config: AuditConfig) {
        this.db = config.db;

        // Config
        this.userId = config.userId ?? null;
        this.username =
            typeof config.username === 'string'
                ? config.username.slice(0, AUDIT_USERNAME_MAX_LENGTH)
                : null;
        this.action = config.action;
        this.ip = config.ip ?? null;
        this.userAgent = config.userAgent ?? null;
    }

    // Methods
    setUserId(userId: string | null) {
        this.userId = userId;
        return this;
    }
    setUsername(username: string | null) {
        this.username =
            typeof username === 'string'
                ? username.slice(0, AUDIT_USERNAME_MAX_LENGTH)
                : null;
        return this;
    }
    setIp(ip: string | null) {
        this.ip = ip;
        return this;
    }
    setUserAgent(userAgent: string | null) {
        this.userAgent = userAgent;
        return this;
    }

    private assembleEntry(
        result: AuditResult,
        details?: Record<string, unknown>,
    ): AuditEntry {
        return {
            userId: this.userId,
            username: this.username,
            action: this.action,
            result,
            ip: this.ip,
            userAgent: this.userAgent,
            details,
        };
    }

    async record(
        result: AuditResult,
        details?: Record<string, unknown>,
    ): Promise<void> {
        await writeAudit(this.db, this.assembleEntry(result, details));
    }

    // Execute codes
    async fail(
        result: Exclude<AuditResult, 'success'>,
        attempt: InvalidAttempt,
        details?: Record<string, unknown>,
    ): Promise<Response> {
        await this.record(result, details);
        return attempt.respond();
    }

    async reject(
        result: Exclude<AuditResult, 'success'>,
        attempt: InvalidAttempt,
        details?: Record<string, unknown>,
    ): Promise<never> {
        await this.record(result, details);
        const res = await attempt.respond();
        throw new HTTPException(res.status as ContentfulStatusCode, { res });
    }

    async success(details?: Record<string, unknown>) {
        await this.record('success', details);
    }
}
