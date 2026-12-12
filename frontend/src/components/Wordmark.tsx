import { Link } from 'react-router-dom';

/** The wenfree wordmark: a lowercase word with a marigold "free day" dot. */
export default function Wordmark() {
    return (
        <Link
            to="/"
            className="inline-flex items-center gap-1.5 rounded-md font-display text-xl font-bold tracking-tight text-ink"
            aria-label="wenfree home"
        >
            <span
                aria-hidden="true"
                className="inline-block h-3 w-3 rounded-full bg-heat-full ring-[3px] ring-accent/25"
            />
            wenfree
        </Link>
    );
}
