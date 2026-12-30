// The account emails: their templates, their links and the one way to send them.
//
//     const message = passkeyAddedEmail({ username, deviceBound, at: new Date() });
//     await sendAccountEmail(c.env, email, 'passkey-added', message);
//
// Nothing here may log a token, a link, a recipient or message content.
import { getWebAuthnConfig } from './webauthn';

/** Name the account emails are sent under. The address is the `EMAIL_FROM` var. */
const SENDER_NAME = 'Sedaia Designs Admin';

/** Which account email is being sent. The only thing about it that is logged. */
export type AccountEmailKind =
    | 'email-change-requested'
    | 'email-changed'
    | 'email-confirm'
    | 'entry-reported'
    | 'invite'
    | 'passkey-added'
    | 'passkey-removed'
    | 'password-changed'
    | 'sessions-signed-out';

/** A rendered email, ready for {@link sendAccountEmail}. */
export interface AccountEmail {
    subject: string;
    text: string;
    html: string;
}

/** The outcome of {@link sendAccountEmail}. */
export type SendResult =
    { sent: true; messageId: string } | { sent: false; code: string };

/** What {@link inviteEmail} shows. */
export interface InviteDetails {
    /** The new account's username. */
    username: string;
    /** Username of whoever sent the invite. */
    inviter: string;
    /** From {@link inviteLink}. */
    link: string;
    expiresAt: Date;
}

/** What {@link emailConfirmEmail} shows. */
export interface EmailConfirmDetails {
    username: string;
    /** From {@link emailConfirmLink}. */
    link: string;
    expiresAt: Date;
}

/** What {@link entryReportedEmail} shows. Nothing else about the entry is emailed. */
export interface EntryReportedDetails {
    /** The reported entry's action, such as `auth.login`. */
    action: string;
    /** When the reported action happened. */
    at: Date;
    /** From {@link auditEntryLink}. */
    link: string;
}

/** What every security notice shows. */
export interface NoticeDetails {
    username: string;
    /** When the change happened. */
    at: Date;
}

/**
 * A notice about one passkey. It names the passkey by kind, never by its nickname:
 * mail clients link anything that looks like a URL, and the nickname is free text.
 */
export interface PasskeyNoticeDetails extends NoticeDetails {
    /** A security key, rather than a synced passkey. */
    deviceBound: boolean;
}

const HTML_ESCAPES: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
};

/** Makes a value safe in HTML text and quoted attributes. */
export function escapeHtml(value: string): string {
    return value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char);
}

/**
 * Builds the link that confirms a new email address, with its token in the fragment as
 * {@link inviteLink} does.
 *
 * @param env The Worker's bindings, `c.env`.
 * @param token The change's token, URL-safe.
 * @throws Error When the admin origin is misconfigured, see `getWebAuthnConfig`.
 */
export function emailConfirmLink(
    env: Parameters<typeof getWebAuthnConfig>[0],
    token: string,
): string {
    return `${getWebAuthnConfig(env).origin}/confirm-email#${token}`;
}

/**
 * Builds the link an invite email carries. The token goes in the fragment, which
 * browsers never send to a server, so it stays out of logs and Referer headers.
 *
 * @param env The Worker's bindings, `c.env`.
 * @param token The invite token, URL-safe.
 * @throws Error When the admin origin is misconfigured, see `getWebAuthnConfig`.
 */
export function inviteLink(
    env: Parameters<typeof getWebAuthnConfig>[0],
    token: string,
): string {
    return `${getWebAuthnConfig(env).origin}/invite#${token}`;
}

/**
 * Builds the link to one audit log entry in the admin panel.
 *
 * @param env The Worker's bindings, `c.env`.
 * @param id The entry's id.
 * @throws Error When the admin origin is misconfigured, see `getWebAuthnConfig`.
 */
export function auditEntryLink(
    env: Parameters<typeof getWebAuthnConfig>[0],
    id: number,
): string {
    return `${getWebAuthnConfig(env).origin}/dashboard/audit?entry=${id}`;
}

/** The HTML for paragraphs that are already escaped. */
function htmlDocument(paragraphs: string[]): string {
    const body = paragraphs
        .map((paragraph) => `<p>${paragraph}</p>`)
        .join('\n');
    return `<!doctype html>\n<html lang="en">\n<body>\n${body}\n</body>\n</html>\n`;
}

/** The invitation to set up a new account. */
export function inviteEmail(details: InviteDetails): AccountEmail {
    const { username, inviter, link } = details;
    const expires = details.expiresAt.toUTCString();
    const intro = (name: string, from: string) =>
        `${from} invited you to Sedaia Designs Admin. Your username is ${name}.`;
    const expiry = `The link works once and expires on ${expires}.`;
    const ignore = "If you weren't expecting this, ignore this email.";

    return {
        subject: "You're invited to Sedaia Designs Admin",
        text: [
            intro(username, inviter),
            `Set up your account:\n${link}`,
            expiry,
            ignore,
        ].join('\n\n'),
        html: htmlDocument([
            intro(escapeHtml(username), escapeHtml(inviter)),
            `<a href="${escapeHtml(link)}">Set up your account</a>`,
            expiry,
            ignore,
        ]),
    };
}

/**
 * A security notice: what changed, when, and what to do if it wasn't the reader.
 *
 * @param change Builds the sentence about the change, passing each user value
 *     through `value` so the HTML copy is escaped and the text copy isn't.
 */
function notice(
    subject: string,
    at: Date,
    change: (value: (raw: string) => string) => string,
): AccountEmail {
    const when = `When: ${at.toUTCString()}`;
    const advice = "If this wasn't you, contact an administrator.";

    return {
        subject,
        text: [change((raw) => raw), when, advice].join('\n\n'),
        html: htmlDocument([change(escapeHtml), when, advice]),
    };
}

/** What a passkey notice calls the passkey. */
function passkeyKind({ deviceBound }: PasskeyNoticeDetails): string {
    return deviceBound ? 'A security key' : 'A synced passkey';
}

export function passkeyAddedEmail(details: PasskeyNoticeDetails): AccountEmail {
    return notice(
        'A passkey was added to your account',
        details.at,
        (value) =>
            `${passkeyKind(details)} was added to your account ${value(details.username)}.`,
    );
}

export function passkeyRemovedEmail(
    details: PasskeyNoticeDetails,
): AccountEmail {
    return notice(
        'A passkey was removed from your account',
        details.at,
        (value) =>
            `${passkeyKind(details)} was removed from your account ${value(details.username)}, and its other sessions were signed out.`,
    );
}

export function passwordChangedEmail(details: NoticeDetails): AccountEmail {
    return notice(
        'Your password was changed',
        details.at,
        (value) =>
            `The password for your account ${value(details.username)} was changed, and its other sessions were signed out.`,
    );
}

/**
 * Sent to the old address when the account's email changes. Neither address is in it: the old
 * one already knows itself, and mail clients link anything that looks like an address.
 */
export function emailChangedEmail(details: NoticeDetails): AccountEmail {
    return notice(
        'Your email address was changed',
        details.at,
        (value) =>
            `The email address for your account ${value(details.username)} was changed. Security notices now go to the new address, not this one.`,
    );
}

/**
 * Sent to a new address with the link that confirms it. Until the link is opened the account
 * keeps its old address, so a mistyped one never gets the security notices.
 */
export function emailConfirmEmail(details: EmailConfirmDetails): AccountEmail {
    const { username, link } = details;
    const intro = (name: string) =>
        `This address was entered for the Sedaia Designs Admin account ${name}. It gets the account's security notices once you confirm it.`;
    const expiry = `The link works once and expires on ${details.expiresAt.toUTCString()}.`;
    const ignore =
        "If you didn't ask for this, ignore this email and the address won't be used.";

    return {
        subject: 'Confirm your email address for Sedaia Designs Admin',
        text: [
            intro(username),
            `Confirm this address:\n${link}`,
            expiry,
            ignore,
        ].join('\n\n'),
        html: htmlDocument([
            intro(escapeHtml(username)),
            `<a href="${escapeHtml(link)}">Confirm this address</a>`,
            expiry,
            ignore,
        ]),
    };
}

/**
 * Sent to the current address when a new one is entered. Neither address is in it, as in
 * {@link emailChangedEmail}.
 */
export function emailChangeRequestedEmail(
    details: NoticeDetails,
): AccountEmail {
    return notice(
        'A new email address was entered for your account',
        details.at,
        (value) =>
            `A new email address was entered for your account ${value(details.username)}. Security notices keep coming here until the new address is confirmed.`,
    );
}

export function sessionsSignedOutEmail(details: NoticeDetails): AccountEmail {
    return notice(
        'Your other sessions were signed out',
        details.at,
        (value) =>
            `The other sessions on your account ${value(details.username)} were signed out.`,
    );
}

/**
 * Tells a sudoer or root that someone reported an audit log entry as not theirs. It carries no
 * IP, user agent, details, note or session id: the panel shows those, behind sign-in.
 */
export function entryReportedEmail(
    details: EntryReportedDetails,
): AccountEmail {
    const { action, link } = details;
    const intro = 'A user reported an activity entry as not theirs.';
    const when = `When: ${details.at.toUTCString()}`;

    return {
        subject: 'An activity entry was reported',
        text: [
            intro,
            `Action: ${action}`,
            when,
            `Review the entry:\n${link}`,
        ].join('\n\n'),
        html: htmlDocument([
            intro,
            `Action: ${escapeHtml(action)}`,
            when,
            `<a href="${escapeHtml(link)}">Review the entry</a>`,
        ]),
    };
}

/** An Email Sending error code, such as `E_RATE_LIMIT_EXCEEDED`. */
const ERROR_CODE = /^[A-Z][A-Z0-9_]{0,63}$/;

/**
 * The `.code` of an Email Sending error, or `'unknown'`. Anything that doesn't look
 * like a code is dropped, so a stray error can't put content in the log through it.
 */
function errorCode(error: unknown): string {
    const code = (error as { code?: unknown } | null | undefined)?.code;
    return typeof code === 'string' && ERROR_CODE.test(code) ? code : 'unknown';
}

/**
 * Sends an account email. It never throws, so a failed email can't fail the
 * request that caused it.
 *
 * A failure is logged with the kind and error code only: the error's message could
 * repeat the recipient, the body or the invite link.
 *
 * @param env The Worker's bindings, `c.env`.
 * @param to The recipient's address.
 * @param kind Which email this is, for the log.
 * @param message From one of the templates above.
 */
export async function sendAccountEmail(
    env: Pick<Env, 'EMAIL' | 'EMAIL_FROM'>,
    to: string,
    kind: AccountEmailKind,
    message: AccountEmail,
): Promise<SendResult> {
    try {
        const { messageId } = await env.EMAIL.send({
            to,
            from: { email: env.EMAIL_FROM, name: SENDER_NAME },
            subject: message.subject,
            text: message.text,
            html: message.html,
        });
        return { sent: true, messageId };
    } catch (error) {
        const code = errorCode(error);
        console.error(`Could not send the ${kind} email (${code})`);
        return { sent: false, code };
    }
}
