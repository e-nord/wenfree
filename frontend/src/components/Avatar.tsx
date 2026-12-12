import clsx from 'clsx';
import { getColorClass, getInitials } from '../utils/userColors';

interface AvatarProps {
    name: string;
    size?: 'sm' | 'md';
    className?: string;
}

export default function Avatar({ name, size = 'md', className }: AvatarProps) {
    return (
        <span
            aria-hidden="true"
            className={clsx(
                'inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold text-white',
                size === 'sm' ? 'h-6 w-6 text-[10px]' : 'h-8 w-8 text-xs',
                getColorClass(name),
                className
            )}
        >
            {getInitials(name)}
        </span>
    );
}
