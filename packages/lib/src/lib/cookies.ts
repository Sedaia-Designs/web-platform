/**
 * Defines configuration options for a cookie, including expiration behavior,
 * scope, cross-site request handling, and secure transmission requirements.
 */
export interface CookieOptions {
    /**
     * The date and time when the cookie expires, written as the `Expires` attribute.
     * If both this and {@link maxAge} are omitted, the cookie is a session cookie
     * and is removed when the browser session ends.
     */
    expires?: Date;
    /**
     * The number of seconds until the cookie expires, written as the `Max-Age` attribute.
     * Takes precedence over {@link expires} when both are set. A value of `0` or less
     * expires the cookie immediately.
     */
    maxAge?: number;
    /**
     * The URL path the cookie applies to, written as the `Path` attribute.
     * Defaults to "/", which makes the cookie available on every page of the site.
     * Deleting a cookie requires the same path it was created with.
     */
    path?: string;
    /**
     * Controls the cookie SameSite attribute, which determines whether the cookie is sent with cross-site requests.
     *
     * Use "Strict" to send the cookie only for same-site requests, "Lax" to allow it for top-level cross-site navigations using safe methods, or "None" to allow it in cross-site contexts when permitted by the client.
     * "None" requires {@link secure} to be `true`, or the browser rejects the cookie.
     */
    sameSite?: 'Strict' | 'Lax' | 'None';
    /**
     * When `true`, adds the `Secure` flag so the cookie is only sent over HTTPS.
     * Browsers reject a Secure cookie set from a page served over plain HTTP (except on localhost).
     */
    secure?: boolean;
}

/**
 * A cookie's name, value, and optional attributes.
 */
export interface Cookie {
    /**
     * The cookie name. It is written as given, so it must not contain `=`, `;`, `,`, or whitespace.
     */
    name: string;
    /**
     * The cookie value as plain text. {@link createCookie} URI-encodes it before writing,
     * and {@link getCookies} and {@link readCookie} decode it when reading.
     */
    value: string;
    /**
     * Attributes used when writing the cookie. Always undefined on cookies returned by
     * {@link getCookies}, because the browser does not expose attributes through `document.cookie`.
     */
    options?: CookieOptions;
}

/**
 * Creates a browser cookie from the provided cookie definition and writes it to `document.cookie`.
 * The value is URI-encoded; option values are written as given.
 *
 * Returns `false` when the browser does not store the cookie, for example when `secure` is set on
 * a plain HTTP page, `sameSite` is "None" without `secure`, or the cookie is already expired
 * (`maxAge` of `0` or less, or an `expires` date in the past).
 *
 * @param cookie The cookie definition containing the name, value, and options used to build the cookie string.
 * @return True if the cookie can be read back with the expected value; otherwise, false.
 */
export function createCookie(cookie: Cookie): boolean {
    const { name, value, options = {} } = cookie;

    let builder = `${name}=${encodeURIComponent(value)}`;
    function addParam(attr: string, attrValue: string | number | undefined) {
        if (attrValue !== undefined) {
            builder = builder + `; ${attr}=${attrValue}`;
        }
    }

    addParam('Expires', options.expires?.toUTCString());
    addParam('Path', options.path ?? '/');
    addParam('Max-Age', options.maxAge);
    addParam('SameSite', options.sameSite);
    if (options.secure) {
        builder = builder + '; Secure';
    }

    document.cookie = builder;
    return readCookie(name) === value;
}

/**
 * Reads the decoded value of a cookie visible to the current page.
 *
 * @param name The name of the cookie to read.
 * @return The decoded cookie value, or `undefined` if no cookie with that name exists.
 */
export function readCookie(name: string): string | undefined {
    return getCookies().find((c) => c.name === name)?.value;
}

/**
 * Lists every cookie visible to the current page, parsed from `document.cookie`.
 * Values are URI-decoded; a value with a malformed `%` escape sequence is returned as-is.
 * HttpOnly cookies are not included, and entries without an `=` are skipped.
 *
 * @return The cookies' names and decoded values, without options.
 */
export function getCookies(): Cookie[] {
    const cookies = document.cookie.split(';');
    const splitCookies: Cookie[] = [];
    const cookieCount = cookies.length;

    for (let i = 0; i < cookieCount; i++) {
        const eq = cookies[i].indexOf('=');
        if (eq === -1) continue;
        const rawValue = cookies[i].slice(eq + 1).trim();
        let value: string;
        try {
            value = decodeURIComponent(rawValue);
        } catch (error) {
            // A cookie not written by createCookie may contain a stray "%" (e.g. "100%").
            // Keep its raw text rather than failing to list every other cookie.
            if (!(error instanceof URIError)) throw error;
            value = rawValue;
        }
        const cookie = {
            name: cookies[i].slice(0, eq).trim(),
            value,
        };
        splitCookies.push(cookie);
    }
    return splitCookies;
}

/**
 * Invalidates a cookie by overwriting it with an empty value and a `Max-Age` of `0`.
 * The path must match the one the cookie was created with, or the original cookie is left in place.
 *
 * @param name The name of the cookie to invalidate.
 * @param path The path the cookie was created with. Defaults to "/".
 * @return True if the cookie can no longer be read after invalidation; otherwise, false.
 */
export function invalidateCookie(name: string, path: string = '/'): boolean {
    createCookie({
        name,
        value: '',
        options: {
            path,
            maxAge: 0,
        },
    });
    return readCookie(name) === undefined;
}
