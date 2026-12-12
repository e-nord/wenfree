/**
 * Server-Sent Events over fetch(). EventSource can't send headers, and the
 * keys must not go in the URL (access logs), so this reads the stream by hand.
 */

export interface SseMessage {
    event: string;
    data: string;
}

/**
 * Incremental parser for the text/event-stream format. Feed it decoded text
 * in chunks of any size; it calls onMessage for every complete event and
 * onComment for comment lines (the server's ": ping" heartbeat).
 */
export function createSseParser(onMessage: (m: SseMessage) => void, onComment?: (text: string) => void) {
    let buffer = '';
    let event = '';
    let data: string[] = [];

    const line = (l: string) => {
        if (l === '') {
            if (data.length) onMessage({ event: event || 'message', data: data.join('\n') });
            event = '';
            data = [];
            return;
        }
        if (l.startsWith(':')) {
            onComment?.(l.slice(1).trimStart());
            return;
        }
        const colon = l.indexOf(':');
        const field = colon === -1 ? l : l.slice(0, colon);
        let value = colon === -1 ? '' : l.slice(colon + 1);
        if (value.startsWith(' ')) value = value.slice(1);
        if (field === 'event') event = value;
        else if (field === 'data') data.push(value);
        // id and retry aren't used
    };

    return (chunk: string) => {
        buffer += chunk;
        for (;;) {
            const m = /\r\n|\n|\r/.exec(buffer);
            if (!m) break;
            // A trailing "\r" may be the first half of "\r\n": wait for more.
            if (m[0] === '\r' && m.index === buffer.length - 1) break;
            const l = buffer.slice(0, m.index);
            buffer = buffer.slice(m.index + m[0].length);
            line(l);
        }
    };
}

export type StreamStatus = 'connecting' | 'live' | 'reconnecting';

export interface SubscribeOptions {
    url: string;
    /** Read on every (re)connect, so key changes are picked up. */
    headers: () => Record<string, string>;
    onState: (data: string) => void;
    /** The keys no longer grant access (404 or `event: revoked`). Not retried. */
    onRevoked: () => void;
    onStatus?: (s: StreamStatus) => void;
    fetchImpl?: typeof fetch;
    minDelayMs?: number;
    maxDelayMs?: number;
    random?: () => number;
}

/**
 * Subscribe to an event's live state. Reconnects with exponential backoff
 * (1 s up to 30 s, jittered), and at once when the tab becomes visible.
 * Returns an unsubscribe function for useEffect cleanup.
 */
export function subscribe(opts: SubscribeOptions): () => void {
    const fetchImpl = opts.fetchImpl ?? fetch.bind(globalThis);
    const minDelay = opts.minDelayMs ?? 1000;
    const maxDelay = opts.maxDelayMs ?? 30000;
    const random = opts.random ?? Math.random;

    let stopped = false;
    let attempt = 0;
    let controller: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let connected = false;

    const stop = () => {
        stopped = true;
        clearTimeout(timer);
        timer = undefined;
        controller?.abort();
        if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible);
    };

    const revoked = () => {
        if (stopped) return;
        stop();
        opts.onRevoked();
    };

    const schedule = () => {
        if (stopped) return;
        const base = Math.min(maxDelay, minDelay * 2 ** attempt);
        attempt++;
        opts.onStatus?.('reconnecting');
        timer = setTimeout(() => {
            timer = undefined;
            void connect();
        }, base * (0.5 + random() / 2));
    };

    const connect = async () => {
        if (stopped) return;
        controller = new AbortController();
        connected = false;
        opts.onStatus?.(attempt === 0 ? 'connecting' : 'reconnecting');
        try {
            const res = await fetchImpl(opts.url, {
                headers: { ...opts.headers(), Accept: 'text/event-stream' },
                cache: 'no-store',
                signal: controller.signal,
            });
            if (res.status === 404) return revoked();
            if (!res.ok || !res.body) throw new Error(`stream failed: ${res.status}`);
            let gotRevoked = false;
            const parse = createSseParser(m => {
                if (m.event === 'revoked') {
                    gotRevoked = true;
                } else if (m.event === 'message' && !stopped) {
                    connected = true;
                    attempt = 0;
                    opts.onStatus?.('live');
                    opts.onState(m.data);
                }
            });
            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            for (;;) {
                const { value, done } = await reader.read();
                if (done) break;
                parse(decoder.decode(value, { stream: true }));
                if (gotRevoked) {
                    reader.cancel().catch(() => undefined);
                    return revoked();
                }
                if (stopped) return;
            }
        } catch {
            if (stopped) return;
        }
        // The server ends streams after a while; a stream that worked
        // reconnects right away, a failing one backs off.
        if (connected) attempt = 0;
        schedule();
    };

    function onVisible() {
        if (document.visibilityState === 'visible' && timer !== undefined) {
            clearTimeout(timer);
            timer = undefined;
            attempt = 0;
            void connect();
        }
    }

    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);
    void connect();
    return stop;
}
