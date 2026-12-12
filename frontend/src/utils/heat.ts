export type HeatLevel = '0' | '1' | '2' | '3' | '4' | 'full';

/**
 * Bucket a day's free count into a heat level. "full" (everyone free) is only
 * used once at least two people have joined, so a lone participant's picks
 * don't all light up as the best day.
 */
export function heatLevel(count: number, total: number): HeatLevel {
    if (count <= 0 || total <= 0) return '0';
    if (count >= total && total >= 2) return 'full';
    const level = Math.min(4, Math.max(1, Math.ceil((count / total) * 4)));
    return String(level) as HeatLevel;
}
