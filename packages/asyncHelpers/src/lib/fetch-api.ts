/** Options for a JSON API request. */
interface AsyncFetchProps {
    /**
     * Request URL, either a same-origin path or a fully qualified URL.
     *
     * @example `/v1/users/1`
     */
    apiRoute: string;

    /** Message used when an unsuccessful HTTP response is received. */
    errorMessage?: string;

    /** Options passed to fetch, such as a cache policy. */
    requestInit?: RequestInit;
}

/**
 * Fetches JSON from an API and returns it as the requested type.
 *
 * @remarks
 * The generic type describes the response to TypeScript but does not validate
 * the JSON at runtime. Callers must choose a type that matches the API response.
 *
 * @typeParam DataType - Expected shape of the JSON response.
 * @param props - API route and optional HTTP error message.
 * @returns A promise containing the parsed JSON response.
 * @throws An {@link Error} when the server returns an unsuccessful HTTP status.
 *
 * @example
 * ```ts
 * const user = await fetchApi<User>({
 *   apiRoute: '/v1/users/1',
 *   errorMessage: 'Unable to load user',
 * });
 * ```
 */
export async function fetchApi<DataType>({
    apiRoute,
    errorMessage = 'Failed to fetch data',
    requestInit,
}: AsyncFetchProps): Promise<DataType> {
    const res = await (requestInit
        ? fetch(apiRoute, requestInit)
        : fetch(apiRoute));

    if (!res.ok) throw new Error(`${errorMessage}: ${res.status}`);

    return (await res.json()) as DataType;
}
