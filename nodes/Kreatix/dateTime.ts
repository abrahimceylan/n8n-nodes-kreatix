/**
 * Kreatix takes times as ISO 8601 with a UTC offset, for example 2026-12-03T18:00:00+03:00.
 * n8n date fields often give a local time without an offset, so these helpers add the offset
 * of the workflow time zone. No library is used: n8n Cloud does not allow runtime dependencies.
 */

const WITH_OFFSET = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?)\s*(Z|[+-]\d{2}:?\d{2})$/i;
const LOCAL = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?$/;

const pad = (n: number) => String(n).padStart(2, '0');

/** Minutes the zone is ahead of UTC at the given instant (180 for Europe/Istanbul). */
export function zoneOffsetMinutes(instantMs: number, timeZone: string): number {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone,
		hourCycle: 'h23',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
	}).formatToParts(new Date(instantMs));
	const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
	const wallAsUtc = Date.UTC(
		get('year'),
		get('month') - 1,
		get('day'),
		get('hour') % 24,
		get('minute'),
		get('second'),
	);
	return Math.round((wallAsUtc - Math.floor(instantMs / 1000) * 1000) / 60000);
}

function formatOffset(minutes: number): string {
	const sign = minutes < 0 ? '-' : '+';
	const abs = Math.abs(minutes);
	return `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/**
 * Turns a date field value into an ISO 8601 string with a UTC offset.
 * A value that already has an offset (or Z) is kept. A value without one is read as a wall
 * clock time in `timeZone`. Throws an Error with a plain message when the value is not a time.
 */
export function toIsoWithOffset(value: unknown, timeZone: string): string {
	if (value instanceof Date) {
		if (Number.isNaN(value.getTime())) throw new Error('The date is not valid.');
		return value.toISOString();
	}
	if (value && typeof value === 'object' && typeof (value as { toISO?: unknown }).toISO === 'function') {
		const iso = (value as { toISO: () => string | null }).toISO();
		if (!iso) throw new Error('The date is not valid.');
		return toIsoWithOffset(iso, timeZone);
	}

	const text = String(value ?? '').trim();
	if (!text) throw new Error('A date and time is needed.');

	const withOffset = WITH_OFFSET.exec(text);
	if (withOffset) {
		const iso = `${withOffset[1]}T${withOffset[2]}${withOffset[3].toUpperCase()}`;
		if (Number.isNaN(new Date(iso).getTime())) throw new Error(`"${text}" is not a valid date and time.`);
		return iso;
	}

	const local = LOCAL.exec(text);
	if (!local) {
		const parsed = new Date(text);
		if (Number.isNaN(parsed.getTime())) {
			throw new Error(
				`"${text}" is not a valid date and time. Use ISO 8601, for example 2026-12-03T18:00:00+03:00.`,
			);
		}
		return parsed.toISOString();
	}

	const [year, month, day, hour, minute, second] = local.slice(1).map((part) => Number(part ?? 0));
	const wallAsUtc = Date.UTC(year, month - 1, day, hour, minute, second);
	const check = new Date(wallAsUtc);
	if (
		check.getUTCMonth() !== month - 1 ||
		check.getUTCDate() !== day ||
		hour > 23 ||
		minute > 59 ||
		second > 59
	) {
		throw new Error(`"${text}" is not a valid date and time.`);
	}

	// The offset depends on the instant, and the instant depends on the offset: two passes settle
	// it, also on the days the clocks change.
	let offset = zoneOffsetMinutes(wallAsUtc, timeZone);
	const settled = zoneOffsetMinutes(wallAsUtc - offset * 60000, timeZone);
	if (settled !== offset) offset = settled;

	return `${local[1]}-${local[2]}-${local[3]}T${pad(hour)}:${pad(minute)}:${pad(second)}${formatOffset(offset)}`;
}
