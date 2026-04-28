// src/lib/utils/format.ts
/**
 * Formatting utilities
 *
 * Pure functions — no side effects, no imports from app code.
 * Covers: bytes, numbers, dates, durations, SQL cell values, row counts.
 */

// ── Bytes ─────────────────────────────────────────────────────────────────────

const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'] as const;

/**
 * Format a byte count into a human-readable string.
 * @example formatBytes(1536) → "1.5 KB"
 */
export function formatBytes(bytes: number, decimals = 1): string {
	if (bytes === 0) return '0 B';
	if (bytes < 0)   return `−${formatBytes(-bytes, decimals)}`;

	const k    = 1024;
	const i    = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), BYTE_UNITS.length - 1);
	const val  = bytes / Math.pow(k, i);
	const unit = BYTE_UNITS[i];

	return `${val % 1 === 0 ? val : val.toFixed(decimals)} ${unit}`;
}

// ── Numbers ───────────────────────────────────────────────────────────────────

/**
 * Compact number: 1_200 → "1.2K", 1_500_000 → "1.5M"
 */
export function formatCompactNumber(n: number): string {
	if (n < 1_000)       return String(n);
	if (n < 1_000_000)   return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
	if (n < 1_000_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
	return `${(n / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}B`;
}

/**
 * Format a row count with locale separators.
 * @example formatRowCount(1234567) → "1,234,567 rows"
 */
export function formatRowCount(count: number, singular = 'row', plural = 'rows'): string {
	const formatted = count.toLocaleString('en-US');
	return `${formatted} ${count === 1 ? singular : plural}`;
}

/**
 * Format a percentage with a fixed number of decimal places.
 * @example formatPercent(0.9876) → "98.76%"
 */
export function formatPercent(ratio: number, decimals = 1): string {
	return `${(ratio * 100).toFixed(decimals)}%`;
}

/**
 * Clamp a number between min and max.
 */
export function clamp(value: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, value));
}

// ── Duration / Time ───────────────────────────────────────────────────────────

/**
 * Format a duration in milliseconds to a human-readable string.
 * @example formatDurationMs(1234) → "1.23s"
 * @example formatDurationMs(65000) → "1m 5s"
 */
export function formatDurationMs(ms: number): string {
	if (ms < 1)       return '<1ms';
	if (ms < 1_000)   return `${Math.round(ms)}ms`;
	if (ms < 60_000)  return `${(ms / 1_000).toFixed(2).replace(/\.?0+$/, '')}s`;

	const minutes = Math.floor(ms / 60_000);
	const seconds = Math.round((ms % 60_000) / 1_000);
	return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
}

/**
 * Relative time from now. "2 minutes ago", "in 3 hours", etc.
 */
export function formatRelativeTime(date: Date | string | number): string {
	const d = date instanceof Date ? date : new Date(date);
	const diff = Date.now() - d.getTime(); // positive = past
	const abs  = Math.abs(diff);
	const past = diff > 0;

	const MINUTE = 60_000;
	const HOUR   = 3_600_000;
	const DAY    = 86_400_000;
	const WEEK   = 604_800_000;

	let label: string;
	if (abs < 45_000)         label = 'just now';
	else if (abs < HOUR)      label = `${Math.round(abs / MINUTE)} min`;
	else if (abs < DAY)       label = `${Math.round(abs / HOUR)} hr`;
	else if (abs < WEEK)      label = `${Math.round(abs / DAY)} day`;
	else                      label = `${Math.round(abs / WEEK)} wk`;

	if (label === 'just now') return label;
	return past ? `${label} ago` : `in ${label}`;
}

/**
 * Format an ISO date string to a short local datetime.
 * @example formatDateTime('2024-06-15T10:30:00Z') → "Jun 15, 10:30"
 */
export function formatDateTime(date: Date | string | number, options?: Intl.DateTimeFormatOptions): string {
	const d = date instanceof Date ? date : new Date(date);
	return d.toLocaleString('en-US', {
		month: 'short',
		day:   'numeric',
		hour:  '2-digit',
		minute: '2-digit',
		...options,
	});
}

/**
 * Format to date only: "Jun 15, 2024"
 */
export function formatDate(date: Date | string | number): string {
	const d = date instanceof Date ? date : new Date(date);
	return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/**
 * ISO 8601 → "Jun 15" (no year if current year)
 */
export function formatShortDate(date: Date | string | number): string {
	const d    = date instanceof Date ? date : new Date(date);
	const now  = new Date();
	const opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };
	if (d.getFullYear() !== now.getFullYear()) opts.year = 'numeric';
	return d.toLocaleDateString('en-US', opts);
}

// ── SQL / Cell value display ──────────────────────────────────────────────────

/**
 * Format a raw database cell value for display in the table grid.
 * Returns a string representation, or a special sentinel for nulls.
 */
export function formatCellValue(value: unknown): { text: string; isNull: boolean; isJson: boolean } {
	if (value === null || value === undefined) {
		return { text: 'NULL', isNull: true, isJson: false };
	}

	if (typeof value === 'boolean') {
		return { text: value ? 'true' : 'false', isNull: false, isJson: false };
	}

	if (typeof value === 'object') {
		try {
			const str = JSON.stringify(value);
			return { text: str.length > 2500 ? str.slice(0, 2500) + '...' : str, isNull: false, isJson: true };
		} catch {
			const str = String(value);
			return { text: str.length > 2500 ? str.slice(0, 2500) + '...' : str, isNull: false, isJson: false };
		}
	}

	const str = String(value);
	return { text: str.length > 2500 ? str.slice(0, 2500) + '...' : str, isNull: false, isJson: false };
}

/**
 * Truncate a string for display, adding ellipsis.
 */
export function truncate(str: string, maxLength: number): string {
	if (str.length <= maxLength) return str;
	return str.slice(0, maxLength - 1) + '…';
}

/**
 * Format a PostgreSQL data type name for display.
 * "character varying" → "varchar", "timestamp without time zone" → "timestamp"
 */
export function formatPgType(type: string): string {
	const map: Record<string, string> = {
		'character varying':                'varchar',
		'character':                        'char',
		'timestamp without time zone':      'timestamp',
		'timestamp with time zone':         'timestamptz',
		'time without time zone':           'time',
		'time with time zone':              'timetz',
		'double precision':                 'float8',
		'integer':                          'int4',
		'bigint':                           'int8',
		'smallint':                         'int2',
		'boolean':                          'bool',
	};
	return map[type.toLowerCase()] ?? type;
}

// ── Cron ──────────────────────────────────────────────────────────────────────

/**
 * Human-readable cron expression summary.
 * Only handles common cases (daily, hourly, weekly, monthly).
 */
export function formatCron(cron: string): string {
	const parts = cron.trim().split(/\s+/);
	if (parts.length !== 5) return cron;

	const [min, hour, dom, month, dow] = parts;

	if (dom === '*' && month === '*' && dow === '*') {
		if (hour === '*')  return `Every hour at :${min.padStart(2, '0')}`;
		if (min === '0')   return `Daily at ${formatHour(Number(hour))}`;
		return `Daily at ${formatHour(Number(hour))}:${min.padStart(2, '0')}`;
	}

	if (dom === '*' && month === '*' && dow !== '*') {
		const days = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
		const day  = days[Number(dow)] ?? dow;
		return `Weekly on ${day} at ${formatHour(Number(hour))}`;
	}

	if (dom !== '*' && month === '*' && dow === '*') {
		return `Monthly on day ${dom} at ${formatHour(Number(hour))}`;
	}

	return cron;
}

function formatHour(h: number): string {
	if (isNaN(h)) return String(h);
	const suffix = h >= 12 ? 'PM' : 'AM';
	const display = h % 12 || 12;
	return `${display}:00 ${suffix}`;
}
