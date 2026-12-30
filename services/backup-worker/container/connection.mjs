// Turns a connection URL into libpq's environment variables, so the password never appears in
// pg_dump's argv.

/** The query parameters that are passed on. */
const PARAMETERS = {
    application_name: 'PGAPPNAME',
    channel_binding: 'PGCHANNELBINDING',
    connect_timeout: 'PGCONNECT_TIMEOUT',
    options: 'PGOPTIONS',
    sslmode: 'PGSSLMODE',
    sslnegotiation: 'PGSSLNEGOTIATION',
    sslrootcert: 'PGSSLROOTCERT',
};

/** Seconds; libpq itself would wait forever. */
const CONNECT_TIMEOUT = '30';

/**
 * Throws on anything it can't carry over, rather than connecting with less than the URL asked
 * for. The errors never quote the URL.
 */
export function connectionEnv(connectionString) {
    const invalid = () => new Error('invalid connection string');
    let url;
    const env = { PGCONNECT_TIMEOUT: CONNECT_TIMEOUT };
    try {
        url = new URL(connectionString);
        const parts = {
            PGHOST: url.hostname.replace(/^\[|\]$/g, ''),
            PGPORT: url.port,
            PGUSER: url.username,
            PGPASSWORD: url.password,
            PGDATABASE: url.pathname.slice(1),
        };
        for (const [name, value] of Object.entries(parts)) {
            if (value) env[name] = decodeURIComponent(value);
        }
    } catch {
        // The URL parser's own error carries the input.
        throw invalid();
    }
    if (
        !['postgres:', 'postgresql:'].includes(url.protocol) ||
        !env.PGHOST ||
        !env.PGDATABASE
    ) {
        throw invalid();
    }
    for (const [key, value] of url.searchParams) {
        if (!Object.hasOwn(PARAMETERS, key)) throw invalid();
        env[PARAMETERS[key]] = value;
    }
    return env;
}
