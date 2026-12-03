import { createHmac, timingSafeEqual } from 'crypto';

export const SIGNATURE_HEADER = 'x-kreatix-signature';
export const SIGNATURE_TOLERANCE_SECONDS = 300;

export type SignatureFailure = 'missing' | 'malformed' | 'expired' | 'mismatch';

export interface SignatureCheck {
	valid: boolean;
	reason?: SignatureFailure;
}

export interface SignatureOptions {
	nowSeconds?: number;
	toleranceSeconds?: number;
}

/**
 * Builds the header Kreatix sends: "t=<unix seconds>,v1=<hex HMAC-SHA256 of `${t}.${rawBody}`>".
 */
export function signKreatixPayload(
	secret: string,
	rawBody: string | Buffer,
	timestampSeconds: number,
): string {
	const digest = createHmac('sha256', secret)
		.update(`${timestampSeconds}.`)
		.update(rawBody)
		.digest('hex');
	return `t=${timestampSeconds},v1=${digest}`;
}

/**
 * Checks the X-Kreatix-Signature header of a webhook call against the raw request body.
 * A call is refused when the header is missing or malformed, when its timestamp is more than
 * five minutes away from now, or when the HMAC does not match.
 */
export function verifyKreatixSignature(
	secret: string,
	rawBody: string | Buffer,
	header: string | string[] | undefined,
	options: SignatureOptions = {},
): SignatureCheck {
	const value = Array.isArray(header) ? header[0] : header;
	if (!secret || !value) return { valid: false, reason: 'missing' };

	const match = /^t=(\d{1,12}),v1=([0-9a-f]{64})$/.exec(String(value).trim());
	if (!match) return { valid: false, reason: 'malformed' };

	const timestamp = Number(match[1]);
	const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
	const tolerance = options.toleranceSeconds ?? SIGNATURE_TOLERANCE_SECONDS;
	if (Math.abs(now - timestamp) > tolerance) return { valid: false, reason: 'expired' };

	const expected = createHmac('sha256', secret)
		.update(`${timestamp}.`)
		.update(rawBody)
		.digest();
	const received = Buffer.from(match[2], 'hex');
	if (expected.length !== received.length || !timingSafeEqual(expected, received)) {
		return { valid: false, reason: 'mismatch' };
	}
	return { valid: true };
}
