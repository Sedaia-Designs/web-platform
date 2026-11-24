/** Body of a successful `POST /v2/admin/auth/elevate/verify`. */
export interface ElevateResponse {
    /** ISO time the elevation ends. */
    elevatedUntil: string;
}
