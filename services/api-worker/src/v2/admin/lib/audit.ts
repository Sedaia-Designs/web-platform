import type { Client } from 'pg';
import type { AuditEntry, AuditResult } from './sql.ts';
import { writeAudit } from './sql.ts';
import { InvalidAttempt } from './invalid.ts';
import { HTTPException } from 'hono/http-exception';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { AUDIT_USERNAME_MAX_LENGTH } from '~/v2/admin/constants.ts';

/** What every entry an {@link Audit} writes has in common. */
export interface AuditConfig {
    /** The request's admin database client. */
    db: Client;
    /** The acting user's id, when known. */
    userId?: string | null;
    /** The CI API key that acted, when a key and not a person did. */
    apiKeyId?: string | null;
    /** The username, as typed or from the session; cut to `AUDIT_USERNAME_MAX_LENGTH`. */
    username?: string | null;
    /** Dotted lowercase name such as `auth.login`; the table rejects anything else. */
    action: string;
    /** The client IP, from `requestMeta`. */
    ip?: string | null;
    /** The client's user agent, from `requestMeta`. */
    userAgent?: string | null;
    /** The acting session's public id, from `sessionPublicId`; unset without a session. */
    sessionId?: string | null;
    /** The account the action is done to, when that is another account. */
    subjectUserId?: string | null;
}

/**
 * Writes `admin.audit_log` entries for one action of one request. Set it up once with
 * what is known, fill in the user as the route learns it, then end the route with
 * {@link success}, {@link fail} or {@link reject}:
 *
 * ```ts
 * const audit = new Audit({ db, action: 'auth.login', ip, userAgent });
 * audit.setUserId(user.id);
 * return audit.fail('failure', new InvalidAttempt(c), { reason: 'wrong_password' });
 * ```
 */
export class Audit {
    private readonly db: Client;
    private userId: string | null;
    private readonly apiKeyId: string | null;
    private username: string | null;
    private readonly action: string;
    private ip: string | null;
    private userAgent: string | null;
    private sessionId: string | null;
    private subjectUserId: string | null;

    constructor(config: AuditConfig) {
        this.db = config.db;

        this.userId = config.userId ?? null;
        this.apiKeyId = config.apiKeyId ?? null;
        this.username =
            typeof config.username === 'string'
                ? config.username.slice(0, AUDIT_USERNAME_MAX_LENGTH)
                : null;
        this.action = config.action;
        this.ip = config.ip ?? null;
        this.userAgent = config.userAgent ?? null;
        this.sessionId = config.sessionId ?? null;
        this.subjectUserId = config.subjectUserId ?? null;
    }

    /** Sets the user later entries are recorded under; returns this audit, for chaining. */
    setUserId(userId: string | null) {
        this.userId = userId;
        return this;
    }
    /** Sets the username, cut to `AUDIT_USERNAME_MAX_LENGTH`; returns this audit, for chaining. */
    setUsername(username: string | null) {
        this.username =
            typeof username === 'string'
                ? username.slice(0, AUDIT_USERNAME_MAX_LENGTH)
                : null;
        return this;
    }
    /** Sets the client IP; returns this audit, for chaining. */
    setIp(ip: string | null) {
        this.ip = ip;
        return this;
    }
    /** Sets the client's user agent; returns this audit, for chaining. */
    setUserAgent(userAgent: string | null) {
        this.userAgent = userAgent;
        return this;
    }
    /** Sets the acting session's public id; returns this audit, for chaining. */
    setSessionId(sessionId: string | null) {
        this.sessionId = sessionId;
        return this;
    }
    /** Sets the account acted on; returns this audit, for chaining. */
    setSubject(subjectUserId: string | null) {
        this.subjectUserId = subjectUserId;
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
            ...(this.apiKeyId !== null && { apiKeyId: this.apiKeyId }),
            ...(this.sessionId !== null && { sessionId: this.sessionId }),
            ...(this.subjectUserId !== null && {
                subjectUserId: this.subjectUserId,
            }),
            details,
        };
    }

    /**
     * Writes one entry with the current settings.
     *
     * @param result The outcome to record.
     * @param details Extra JSON for the `details` column, such as `{ reason }`.
     */
    async record(
        result: AuditResult,
        details?: Record<string, unknown>,
    ): Promise<void> {
        await writeAudit(this.db, this.assembleEntry(result, details));
    }

    /**
     * Records a failure, then builds the error response for the route to return.
     *
     * @param result `'failure'` for a bad attempt, `'denied'` for a refused one.
     * @param attempt The response to send, with any timing or lockout steps chained.
     * @param details Extra JSON for the entry, such as `{ reason }`.
     * @return The error response.
     */
    async fail(
        result: Exclude<AuditResult, 'success'>,
        attempt: InvalidAttempt,
        details?: Record<string, unknown>,
    ): Promise<Response> {
        await this.record(result, details);
        return attempt.respond();
    }

    /**
     * Like {@link fail}, but throws the response as an `HTTPException`, for code that
     * can't return a response itself, such as a helper or middleware.
     *
     * @param result `'failure'` for a bad attempt, `'denied'` for a refused one.
     * @param attempt The response to send, with any timing or lockout steps chained.
     * @param details Extra JSON for the entry, such as `{ reason }`.
     * @throws HTTPException Always, carrying the error response.
     */
    async reject(
        result: Exclude<AuditResult, 'success'>,
        attempt: InvalidAttempt,
        details?: Record<string, unknown>,
    ): Promise<never> {
        await this.record(result, details);
        const res = await attempt.respond();
        throw new HTTPException(res.status as ContentfulStatusCode, { res });
    }

    /**
     * Records a success. Call it inside the route's transaction, so the entry commits
     * with the change it describes.
     *
     * @param details Extra JSON for the entry.
     */
    async success(details?: Record<string, unknown>) {
        await this.record('success', details);
    }
}
