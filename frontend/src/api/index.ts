const API_BASE = '/wenfree/api';

export interface EventState {
    id: string;
    name: string;
    participants: { id: string; display_name: string }[];
    availability: { participant_id: string; date: string; available: boolean }[];
}

export const createEvent = async (name: string): Promise<{ id: string; name: string }> => {
    const res = await fetch(`${API_BASE}/events`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name })
    });
    if (!res.ok) throw new Error('Failed to create event');
    return res.json();
};

export const joinEvent = async (eventId: string, displayName: string): Promise<{ id: string; display_name: string }> => {
    const res = await fetch(`${API_BASE}/events/${eventId}/participants`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ display_name: displayName })
    });
    if (!res.ok) throw new Error('Failed to join event');
    return res.json();
};

export const fetchEventState = async (eventId: string): Promise<EventState> => {
    const res = await fetch(`${API_BASE}/events/${eventId}/state`);
    if (!res.ok) throw new Error('Failed to fetch event state');
    return res.json();
};

export const submitAvailability = async (
    eventId: string,
    participantId: string,
    updates: { date: string; available: boolean }[]
): Promise<void> => {
    const res = await fetch(`${API_BASE}/events/${eventId}/availability/${participantId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ updates })
    });
    if (!res.ok) throw new Error('Failed to submit availability');
};
