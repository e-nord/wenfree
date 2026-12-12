import { format } from 'date-fns';

export const toKey = (d: Date) => format(d, 'yyyy-MM-dd');

/** Parse a 'yyyy-MM-dd' key as a local date (not UTC midnight). */
export const fromKey = (key: string) => {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d);
};
