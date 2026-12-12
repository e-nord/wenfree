import { describe, expect, it } from 'vitest';
import {
    absorbFragment, authHeaders, forgetEvent, listMyEvents, loadKeys, parseFragment, personalLink,
    saveKeys, shareLink, updateKeys,
} from './keys';
import type { KeyStore } from './keys';

const OWNER = 'o'.repeat(43);
const SHARE = 'S'.repeat(22);
const PART = 'p-_'.repeat(14);

function memStore(): KeyStore & { map: Map<string, string> } {
    const map = new Map<string, string>();
    return {
        map,
        getItem: k => map.get(k) ?? null,
        setItem: (k, v) => { map.set(k, v); },
        removeItem: k => { map.delete(k); },
        key: i => [...map.keys()][i] ?? null,
        get length() { return map.size; },
    };
}

describe('parseFragment', () => {
    it('reads s, o and p', () => {
        expect(parseFragment(`#s=${SHARE}`)).toEqual({ share: SHARE });
        expect(parseFragment(`#o=${OWNER}&p=${PART}`)).toEqual({ owner: OWNER, participant: PART });
        expect(parseFragment(`s=${SHARE}`)).toEqual({ share: SHARE });
    });

    it('drops malformed or unknown values', () => {
        expect(parseFragment('')).toEqual({});
        expect(parseFragment('#')).toEqual({});
        expect(parseFragment('#s=short')).toEqual({});
        expect(parseFragment('#s=has%20space%20in%20it%20xx')).toEqual({});
        expect(parseFragment(`#s=${'x'.repeat(129)}`)).toEqual({});
        expect(parseFragment(`#x=${SHARE}`)).toEqual({});
        expect(parseFragment('#s=<script>alert(1)</script>')).toEqual({});
    });
});

describe('storage', () => {
    it('saves, merges and forgets', () => {
        const store = memStore();
        saveKeys('ev1', { share: SHARE, name: 'Trip' }, store);
        expect(loadKeys('ev1', store)).toMatchObject({ share: SHARE, name: 'Trip' });
        updateKeys('ev1', { participant: PART }, store);
        expect(loadKeys('ev1', store)).toMatchObject({ share: SHARE, participant: PART });
        updateKeys('ev1', { participant: undefined }, store);
        expect(loadKeys('ev1', store).participant).toBeUndefined();
        expect([...store.map.keys()]).toEqual(['wenfree:v2:ev1']);
        forgetEvent('ev1', store);
        expect(store.map.size).toBe(0);
    });

    it('removes the entry once no key is left', () => {
        const store = memStore();
        saveKeys('ev1', { share: SHARE }, store);
        updateKeys('ev1', { share: undefined }, store);
        expect(store.map.size).toBe(0);
    });

    it('ignores corrupt or tampered entries', () => {
        const store = memStore();
        store.setItem('wenfree:v2:ev1', '{not json');
        expect(loadKeys('ev1', store)).toEqual({});
        store.setItem('wenfree:v2:ev2', JSON.stringify({ share: 'bad key!', owner: 5, name: 'x'.repeat(500) }));
        expect(loadKeys('ev2', store)).toEqual({ name: 'x'.repeat(100) });
    });

    it('lists my events by recency with a role', () => {
        const store = memStore();
        store.setItem('wenfree:v2:a', JSON.stringify({ share: SHARE, name: 'Viewer', updatedAt: 1 }));
        store.setItem('wenfree:v2:b', JSON.stringify({ share: SHARE, owner: OWNER, name: 'Mine', updatedAt: 3 }));
        store.setItem('wenfree:v2:c', JSON.stringify({ participant: PART, name: 'Joined', updatedAt: 2 }));
        store.setItem('wenfree:v2:d', JSON.stringify({ name: 'No keys' }));
        store.setItem('other-app', 'x');
        expect(listMyEvents(store)).toEqual([
            { publicId: 'b', name: 'Mine', role: 'owner', updatedAt: 3 },
            { publicId: 'c', name: 'Joined', role: 'participant', updatedAt: 2 },
            { publicId: 'a', name: 'Viewer', role: 'viewer', updatedAt: 1 },
        ]);
    });
});

describe('absorbFragment', () => {
    it('keeps a share link in the address bar', () => {
        const store = memStore();
        const r = absorbFragment('ev1', `#s=${SHARE}`, store);
        expect(r.newHash).toBeNull();
        expect(r.keys.share).toBe(SHARE);
    });

    it('replaces an owner link with the share link', () => {
        const store = memStore();
        saveKeys('ev1', { share: SHARE }, store);
        const r = absorbFragment('ev1', `#o=${OWNER}`, store);
        expect(r.newHash).toBe(`#s=${SHARE}`);
        expect(loadKeys('ev1', store)).toMatchObject({ owner: OWNER, share: SHARE });
    });

    it('strips a personal link even without a share key', () => {
        const store = memStore();
        const r = absorbFragment('ev1', `#p=${PART}`, store);
        expect(r.newHash).toBe('');
        expect(loadKeys('ev1', store).participant).toBe(PART);
    });

    it('a newer share link replaces the stored one and keeps other keys', () => {
        const store = memStore();
        saveKeys('ev1', { share: 'A'.repeat(22), participant: PART }, store);
        absorbFragment('ev1', `#s=${SHARE}`, store);
        expect(loadKeys('ev1', store)).toMatchObject({ share: SHARE, participant: PART });
    });

    it('without a fragment just loads', () => {
        const store = memStore();
        saveKeys('ev1', { share: SHARE }, store);
        expect(absorbFragment('ev1', '', store)).toMatchObject({ keys: { share: SHARE }, newHash: null });
    });
});

describe('links and headers', () => {
    it('builds fragment links', () => {
        expect(shareLink('https://h', 'ev1', SHARE)).toBe(`https://h/wenfree/e/ev1#s=${SHARE}`);
        expect(personalLink('https://h', 'ev1', PART)).toBe(`https://h/wenfree/e/ev1#p=${PART}`);
    });

    it('sends the owner key over the share key, plus the participant key', () => {
        expect(authHeaders({})).toEqual({});
        expect(authHeaders({ share: SHARE })).toEqual({ Authorization: `Bearer ${SHARE}` });
        expect(authHeaders({ share: SHARE, owner: OWNER, participant: PART })).toEqual({
            Authorization: `Bearer ${OWNER}`,
            'X-Wenfree-Participant': PART,
        });
    });
});
