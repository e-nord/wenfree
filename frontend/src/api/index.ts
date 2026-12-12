const API_BASE = '/wenfree/api';

/** Error carrying the HTTP status (0 for network failures) so the UI can explain what went wrong. */
export class ApiError extends Error {
    status: number;
    constructor(message: string, status: number) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
    }
}

const request = async (url: string, init: RequestInit | undefined, message: string): Promise<Response> => {
    let res: Response;
    try {
        res = await fetch(url, init);
    } catch {
        throw new ApiError(message, 0);
    }
    if (!res.ok) throw new ApiError(message, res.status);
    return res;
};

export interface EventState {
    id: string;
    name: string;
    participants: { id: string; display_name: string }[];
    availability: { participant_id: string; date: string; available: boolean }[];
}

export const createEvent = async (name: string): Promise<{ id: string; name: string }> => {
    const res = await request(`${API_BASE}/events`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name })
    }, 'Failed to create event');
    return res.json();
};

export const joinEvent = async (eventId: string, displayName: string): Promise<{ id: string; display_name: string }> => {
    const res = await request(`${API_BASE}/events/${eventId}/participants`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ display_name: displayName })
    }, 'Failed to join event');
    return res.json();
};

export const fetchEventState = async (eventId: string): Promise<EventState> => {
    const res = await request(`${API_BASE}/events/${eventId}/state`, undefined, 'Failed to fetch event state');
    return res.json();
};

export const submitAvailability = async (
    eventId: string,
    participantId: string,
    updates: { date: string; available: boolean }[]
): Promise<void> => {
    await request(`${API_BASE}/events/${eventId}/availability/${participantId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ updates })
    }, 'Failed to submit availability');
};
