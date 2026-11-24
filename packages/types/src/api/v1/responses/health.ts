/** Body of `GET /v1/health`. */
export interface HealthResponse {
    /** Always `ok` when the API answers. */
    status: string;
}
