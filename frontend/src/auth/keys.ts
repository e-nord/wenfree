/**
 * Event keys held by this browser.
 *
 * Links carry keys in the URL fragment (#s= share, #o= owner, #p= personal),
 * which browsers never send to a server, so keys don't reach access logs or
 * Referer headers. On load the SPA moves them into localStorage and, for the
 * owner and personal keys, rewrites the address bar to the share link so
 * nobody copies a private link from it by accident.
 */

export interface EventKeys {
    /** Share key: view the event and join it. */
    share?: string;
    /** Owner (admin) key: manage the event. */
    owner?: string;
    /** This browser's participant key: mark days as one person. */
    participant?: string;
    /** Last known event name, for the "Your events" list. */
    name?: string;
    /** When this entry was last used (ms since epoch). */
    updatedAt?: number;
}

export type FragmentKeys = Pick<EventKeys, 'share' | 'owner' | 'participant'>;

export type Role = 'owner' | 'participant' | 'viewer';

export interface MyEvent {
    publicId: string;
    name: string;
    role: Role;
    updatedAt: number;
}

const PREFIX = 'wenfree:v2:';
const KEY_RE = /^[A-Za-z0-9_-]{16,128}$/;
const PUBLIC_ID_RE = /^[A-Za-z0-9_-]{1,32}$/;
const FRAGMENT_FIELDS: [string, keyof FragmentKeys][] = [['s', 'share'], ['o', 'owner'], ['p', 'participant']];

export const isKey = (v: unknown): v is string => typeof v === 'string' && KEY_RE.test(v);
export const isPublicId = (v: unknown): v is string => typeof v === 'string' && PUBLIC_ID_RE.test(v);

/** Storage that may be missing (private mode, disabled storage). */
export type KeyStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

const memory = new Map<string, string>();
const memoryStore: KeyStore = {
    getItem: k => memory.get(k) ?? null,
    setItem: (k, v) => { memory.set(k, v); },
    removeItem: k => { memory.delete(k); },
    key: i => [...memory.keys()][i] ?? null,
    get length() { return memory.size; },
};

/** localStorage, or an in-memory stand-in when it's unavailable. */
export function defaultStore(): KeyStore {
    try {
        const s = globalThis.localStorage;
        if (s) {
            const probe = `${PREFIX}probe`;
            s.setItem(probe, '1');
            s.removeItem(probe);
            return s;
        }
    } catch {
        // fall through
    }
    return memoryStore;
}

/** Keys from a URL fragment such as "#s=abc"; malformed values are dropped. */
export function parseFragment(hash: string): FragmentKeys {
    const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
    const out: FragmentKeys = {};
    for (const [param, field] of FRAGMENT_FIELDS) {
        const v = params.get(param);
        if (isKey(v)) out[field] = v;
    }
    return out;
}

function sanitize(raw: unknown): EventKeys {
    if (!raw || typeof raw !== 'object') return {};
    const r = raw as Record<string, unknown>;
    const out: EventKeys = {};
    if (isKey(r.share)) out.share = r.share;
    if (isKey(r.owner)) out.owner = r.owner;
    if (isKey(r.participant)) out.participant = r.participant;
    if (typeof r.name === 'string') out.name = r.name.slice(0, 100);
    if (typeof r.updatedAt === 'number') out.updatedAt = r.updatedAt;
    return out;
}

export function loadKeys(publicId: string, store: KeyStore = defaultStore()): EventKeys {
    try {
        const raw = store.getItem(PREFIX + publicId);
        return raw ? sanitize(JSON.parse(raw)) : {};
    } catch {
        return {};
    }
}

export function saveKeys(publicId: string, keys: EventKeys, store: KeyStore = defaultStore()): void {
    const clean = sanitize(keys);
    try {
        if (!clean.share && !clean.owner && !clean.participant) store.removeItem(PREFIX + publicId);
        else store.setItem(PREFIX + publicId, JSON.stringify({ ...clean, updatedAt: Date.now() }));
    } catch {
        // storage full or blocked: keys still work for this visit
    }
}

/** Merge a patch into the stored keys; `undefined` values remove a field. */
export function updateKeys(publicId: string, patch: Partial<EventKeys>, store: KeyStore = defaultStore()): EventKeys {
    const next: EventKeys = { ...loadKeys(publicId, store) };
    for (const [k, v] of Object.entries(patch) as [keyof EventKeys, EventKeys[keyof EventKeys]][]) {
        if (v === undefined) delete next[k];
        else (next as Record<string, unknown>)[k] = v;
    }
    saveKeys(publicId, next, store);
    return sanitize(next);
}

export function forgetEvent(publicId: string, store: KeyStore = defaultStore()): void {
    try {
        store.removeItem(PREFIX + publicId);
    } catch {
        // nothing to do
    }
}

export function roleOf(keys: EventKeys): Role | null {
    if (keys.owner) return 'owner';
    if (keys.participant) return 'participant';
    if (keys.share) return 'viewer';
    return null;
}

/** Events this browser holds keys for, most recently used first. */
export function listMyEvents(store: KeyStore = defaultStore()): MyEvent[] {
    const out: MyEvent[] = [];
    try {
        for (let i = 0; i < store.length; i++) {
            const k = store.key(i);
            if (!k?.startsWith(PREFIX)) continue;
            const publicId = k.slice(PREFIX.length);
            if (!isPublicId(publicId)) continue;
            const keys = loadKeys(publicId, store);
            const role = roleOf(keys);
            if (!role) continue;
            out.push({ publicId, name: keys.name || 'Untitled', role, updatedAt: keys.updatedAt ?? 0 });
        }
    } catch {
        return [];
    }
    return out.sort((a, b) => b.updatedAt - a.updatedAt);
}

/**
 * Store any keys found in the fragment. Returns the merged keys, and the
 * fragment the address bar should show instead (null: leave it as is).
 * Owner and personal keys are replaced by the share link (or nothing).
 */
export function absorbFragment(
    publicId: string,
    hash: string,
    store: KeyStore = defaultStore(),
): { keys: EventKeys; newHash: string | null } {
    const found = parseFragment(hash);
    if (!found.share && !found.owner && !found.participant) {
        return { keys: loadKeys(publicId, store), newHash: null };
    }
    const keys = updateKeys(publicId, found, store);
    const newHash = found.owner || found.participant ? (keys.share ? `#s=${keys.share}` : '') : null;
    return { keys, newHash };
}

export const eventPath = (publicId: string) => `/wenfree/e/${encodeURIComponent(publicId)}`;

const link = (origin: string, publicId: string, param: string, key: string) =>
    `${origin}${eventPath(publicId)}#${param}=${key}`;

export const shareLink = (origin: string, publicId: string, key: string) => link(origin, publicId, 's', key);
export const ownerLink = (origin: string, publicId: string, key: string) => link(origin, publicId, 'o', key);
export const personalLink = (origin: string, publicId: string, key: string) => link(origin, publicId, 'p', key);

/** Request headers for these keys. The owner key wins over the share key. */
export function authHeaders(keys: EventKeys): Record<string, string> {
    const h: Record<string, string> = {};
    const bearer = keys.owner ?? keys.share;
    if (bearer) h.Authorization = `Bearer ${bearer}`;
    if (keys.participant) h['X-Wenfree-Participant'] = keys.participant;
    return h;
}
