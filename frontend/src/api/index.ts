import { authHeaders } from '../auth/keys';
import type { EventKeys, Role } from '../auth/keys';

export const API_BASE = '/wenfree/api';

/** Error carrying the HTTP status (0 for network failures) and the API's `detail` code. */
export class ApiError extends Error {
    status: number;
    detail: string | null;
    constructor(message: string, status: number, detail: string | null = null) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
        this.detail = detail;
    }
}

interface CallOptions {
    method?: string;
    keys?: EventKeys;
    body?: unknown;
}

async function call<T>(path: string, message: string, { method = 'GET', keys, body }: CallOptions = {}): Promise<T> {
    const headers: Record<string, string> = keys ? authHeaders(keys) : {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let res: Response;
    try {
        res = await fetch(`${API_BASE}${path}`, {
            method,
            headers,
            body: body === undefined ? undefined : JSON.stringify(body),
            cache: 'no-store',
        });
    } catch {
        throw new ApiError(message, 0);
    }
    if (!res.ok) {
        let detail: string | null = null;
        try {
            const j = await res.json();
            if (typeof j?.detail === 'string') detail = j.detail;
        } catch {
            // not JSON
        }
        throw new ApiError(message, res.status, detail);
    }
    return res.json() as Promise<T>;
}

const ev = (publicId: string) => `/events/${encodeURIComponent(publicId)}`;

export interface Participant {
    id: string;
    display_name: string;
}

export interface EventState {
    public_id: string;
    name: string;
    roles: Role[];
    me: Participant | null;
    joins_locked: boolean;
    share_expires_at: string | null;
    participants: Participant[];
    availability: { participant_id: string; date: string; available: boolean }[];
}

export interface AdminInfo {
    name: string;
    share_key: string;
    share_expires_at: string | null;
    share_expires_in_days: number | null;
    joins_locked: boolean;
}

export type ExpiryDays = 7 | 30 | 90 | null;

/** Server settings the UI adapts to (e.g. whether creating needs a passcode). */
export const fetchConfig = () =>
    call<{ create_requires_passcode: boolean }>('/config', 'Failed to load settings');

export const createEvent = (name: string, passcode?: string) =>
    call<{ public_id: string; name: string; owner_key: string; share_key: string }>(
        '/events', 'Failed to create event',
        { method: 'POST', body: passcode ? { name, passcode } : { name } });

export const fetchEventState = (publicId: string, keys: EventKeys) =>
    call<EventState>(`${ev(publicId)}/state`, 'Failed to fetch event state', { keys });

export const joinEvent = (publicId: string, keys: EventKeys, displayName: string) =>
    call<{ id: string; display_name: string; participant_key: string }>(
        `${ev(publicId)}/participants`, 'Failed to join event',
        { method: 'POST', keys, body: { display_name: displayName } });

/** Writes the caller's own days; the participant key says whose. */
export const submitAvailability = (publicId: string, keys: EventKeys, updates: { date: string; available: boolean }[]) =>
    call<{ status: string }>(`${ev(publicId)}/availability`, 'Failed to submit availability',
        { method: 'PUT', keys, body: { updates } });

export const leaveEvent = (publicId: string, keys: EventKeys) =>
    call<{ status: string }>(`${ev(publicId)}/participants/me`, 'Failed to leave', { method: 'DELETE', keys });

export const getAdmin = (publicId: string, keys: EventKeys) =>
    call<AdminInfo>(`${ev(publicId)}/admin`, 'Failed to load organizer settings', { keys });

export const patchEvent = (
    publicId: string,
    keys: EventKeys,
    patch: { name?: string; joins_locked?: boolean; share_expires_in_days?: ExpiryDays },
) => call<AdminInfo>(ev(publicId), 'Failed to update event', { method: 'PATCH', keys, body: patch });

export const deleteEvent = (publicId: string, keys: EventKeys) =>
    call<{ status: string }>(ev(publicId), 'Failed to delete event', { method: 'DELETE', keys });

export const rotateShare = (publicId: string, keys: EventKeys) =>
    call<{ share_key: string; share_expires_at: string | null }>(
        `${ev(publicId)}/share-link/rotate`, 'Failed to replace the link', { method: 'POST', keys });

export const rotateOwner = (publicId: string, keys: EventKeys) =>
    call<{ owner_key: string; share_key: string }>(
        `${ev(publicId)}/owner-link/rotate`, 'Failed to replace the admin link', { method: 'POST', keys });

export const removeParticipant = (publicId: string, keys: EventKeys, participantId: string) =>
    call<{ status: string }>(`${ev(publicId)}/participants/${encodeURIComponent(participantId)}`,
        'Failed to remove', { method: 'DELETE', keys });

export const reissueParticipant = (publicId: string, keys: EventKeys, participantId: string) =>
    call<{ participant_key: string }>(`${ev(publicId)}/participants/${encodeURIComponent(participantId)}/reissue`,
        'Failed to make a new link', { method: 'POST', keys });

export const streamUrl = (publicId: string) => `${API_BASE}${ev(publicId)}/stream`;
