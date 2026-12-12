import { describe, expect, it, vi } from 'vitest';
import { createSseParser, subscribe } from './stream';
import type { SseMessage } from './stream';

function collect() {
    const messages: SseMessage[] = [];
    const comments: string[] = [];
    const push = createSseParser(m => messages.push(m), c => comments.push(c));
    return { messages, comments, push };
}

describe('createSseParser', () => {
    it('parses data frames, named events and comments', () => {
        const { messages, comments, push } = collect();
        push('data: {"a":1}\n\n: ping\n\nevent: revoked\ndata: {}\n\n');
        expect(messages).toEqual([
            { event: 'message', data: '{"a":1}' },
            { event: 'revoked', data: '{}' },
        ]);
        expect(comments).toEqual(['ping']);
    });

    it('handles frames split across chunks at any point', () => {
        const text = 'data: {"name":"Trip"}\n\nevent: revoked\ndata: {}\n\n';
        for (let i = 0; i <= text.length; i++) {
            const { messages, push } = collect();
            push(text.slice(0, i));
            push(text.slice(i));
            expect(messages).toEqual([
                { event: 'message', data: '{"name":"Trip"}' },
                { event: 'revoked', data: '{}' },
            ]);
        }
    });

    it('handles one character at a time, CRLF and CR line endings', () => {
        const { messages, push } = collect();
        for (const ch of 'data: x\r\n\r\ndata: y\r\rdata:z\n\n') push(ch);
        expect(messages.map(m => m.data)).toEqual(['x', 'y', 'z']);
    });

    it('joins multi-line data and ignores unknown fields and empty frames', () => {
        const { messages, push } = collect();
        push('id: 1\nretry: 5\ndata: a\ndata: b\n\n\n\nevent: only-a-name\n\n');
        expect(messages).toEqual([{ event: 'message', data: 'a\nb' }]);
    });

    it('waits for the blank line before dispatching', () => {
        const { messages, push } = collect();
        push('data: partial\n');
        expect(messages).toEqual([]);
        push('\n');
        expect(messages).toHaveLength(1);
    });
});

function sseResponse(chunks: string[], status = 200): Response {
    const enc = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
        start(controller) {
            for (const c of chunks) controller.enqueue(enc.encode(c));
            controller.close();
        },
    });
    return new Response(body, { status, headers: { 'Content-Type': 'text/event-stream' } });
}

describe('subscribe', () => {
    it('sends the auth headers and delivers state', async () => {
        const fetchImpl = vi.fn(async () => sseResponse(['data: {"n":1}\n\n', 'data: {"n":2}\n\n']));
        const states: string[] = [];
        const done = new Promise<void>(resolve => {
            const stop = subscribe({
                url: '/s',
                headers: () => ({ Authorization: 'Bearer k' }),
                onState: d => { states.push(d); if (states.length === 2) { stop(); resolve(); } },
                onRevoked: () => undefined,
                fetchImpl: fetchImpl as unknown as typeof fetch,
            });
        });
        await done;
        expect(states).toEqual(['{"n":1}', '{"n":2}']);
        const init = (fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1];
        expect(init.headers).toMatchObject({ Authorization: 'Bearer k', Accept: 'text/event-stream' });
    });

    it('reports revocation once and stops', async () => {
        const fetchImpl = vi.fn(async () => sseResponse(['data: {}\n\n', 'event: revoked\ndata: {}\n\n']));
        const onRevoked = vi.fn();
        await new Promise<void>(resolve => {
            subscribe({
                url: '/s', headers: () => ({}), onState: () => undefined,
                onRevoked: () => { onRevoked(); resolve(); },
                fetchImpl: fetchImpl as unknown as typeof fetch, minDelayMs: 1,
            });
        });
        await new Promise(r => setTimeout(r, 20));
        expect(onRevoked).toHaveBeenCalledTimes(1);
        expect(fetchImpl).toHaveBeenCalledTimes(1);
    });

    it('treats 404 as revoked', async () => {
        const fetchImpl = vi.fn(async () => new Response('{"detail":"not_found"}', { status: 404 }));
        await new Promise<void>(resolve => {
            subscribe({ url: '/s', headers: () => ({}), onState: () => undefined, onRevoked: resolve, fetchImpl: fetchImpl as unknown as typeof fetch });
        });
        expect(fetchImpl).toHaveBeenCalledTimes(1);
    });

    it('reconnects with growing backoff after failures, re-reading headers', async () => {
        vi.useFakeTimers();
        try {
            let n = 0;
            const fetchImpl = vi.fn(async () => {
                n++;
                if (n < 4) return new Response('busy', { status: 429 });
                return sseResponse(['data: ok\n\n']);
            });
            const headers = vi.fn(() => ({ Authorization: `Bearer ${n}` }));
            const states: string[] = [];
            const stop = subscribe({
                url: '/s', headers, onState: d => states.push(d), onRevoked: () => undefined,
                fetchImpl: fetchImpl as unknown as typeof fetch, minDelayMs: 1000, maxDelayMs: 30000, random: () => 1,
            });
            await vi.advanceTimersByTimeAsync(0);
            expect(fetchImpl).toHaveBeenCalledTimes(1);
            await vi.advanceTimersByTimeAsync(999);
            expect(fetchImpl).toHaveBeenCalledTimes(1);
            await vi.advanceTimersByTimeAsync(1);
            expect(fetchImpl).toHaveBeenCalledTimes(2);
            await vi.advanceTimersByTimeAsync(2000);
            expect(fetchImpl).toHaveBeenCalledTimes(3);
            await vi.advanceTimersByTimeAsync(4000);
            expect(fetchImpl).toHaveBeenCalledTimes(4);
            expect(states).toEqual(['ok']);
            expect(headers).toHaveBeenCalledTimes(4);
            stop();
            await vi.advanceTimersByTimeAsync(60000);
            expect(fetchImpl).toHaveBeenCalledTimes(4);
        } finally {
            vi.useRealTimers();
        }
    });

    it('stops cleanly when unsubscribed mid-stream', async () => {
        let cancelled = false;
        const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => {
            const body = new ReadableStream<Uint8Array>({
                start(c) {
                    c.enqueue(new TextEncoder().encode('data: first\n\n'));
                    init.signal?.addEventListener('abort', () => { cancelled = true; c.error(new DOMException('aborted', 'AbortError')); });
                },
            });
            return new Response(body, { status: 200 });
        });
        const onRevoked = vi.fn();
        await new Promise<void>(resolve => {
            const stop = subscribe({
                url: '/s', headers: () => ({}), onRevoked,
                onState: () => { stop(); resolve(); },
                fetchImpl: fetchImpl as unknown as typeof fetch,
            });
        });
        await new Promise(r => setTimeout(r, 20));
        expect(cancelled).toBe(true);
        expect(onRevoked).not.toHaveBeenCalled();
        expect(fetchImpl).toHaveBeenCalledTimes(1);
    });
});
