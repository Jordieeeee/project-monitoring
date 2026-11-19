import "server-only";

import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";

/**
 * Password hashing for local sign-in. scrypt from Node's own crypto module, so
 * no dependency: a memory-hard function, recommended by OWASP for password
 * storage, with a random 16-byte salt per password.
 *
 * Stored self-describing — `scrypt$N$r$p$salt$key` — so the cost can be raised
 * later and old hashes still verify (`needsRehash` says when to upgrade one).
 *
 * At these parameters one hash takes roughly 50–100 ms and 32 MiB, which is
 * negligible for a handful of sign-ins and expensive for anyone trying millions
 * of guesses against a stolen copy of the users table.
 */

const COST = 2 ** 15;
const BLOCK_SIZE = 8;
const PARALLELISM = 1;
const KEY_LENGTH = 64;
/** scrypt needs 128 · N · r bytes (32 MiB here); Node's default ceiling is exactly that. */
const MAX_MEMORY = 64 * 1024 * 1024;
/** Longer input only costs hashing time; nobody types a 256-character password. */
export const MAX_PASSWORD_LENGTH = 256;

type Parsed = { cost: number; blockSize: number; parallelism: number; salt: Buffer; key: Buffer };

function derive(password: string, salt: Buffer, keyLength: number, cost: number, blockSize: number, parallelism: number): Promise<Buffer> {
	return new Promise((resolve, reject) => {
		// NFKC so the same password typed on two keyboards hashes the same way.
		scryptCallback(password.normalize("NFKC"), salt, keyLength, { N: cost, r: blockSize, p: parallelism, maxmem: MAX_MEMORY }, (error, key) =>
			error ? reject(error) : resolve(key),
		);
	});
}

function parse(stored: string | null | undefined): Parsed | null {
	const parts = (stored ?? "").split("$");
	if (parts.length !== 6 || parts[0] !== "scrypt") return null;
	const [cost, blockSize, parallelism] = parts.slice(1, 4).map(Number);
	const salt = Buffer.from(parts[4], "base64url");
	const key = Buffer.from(parts[5], "base64url");
	if (![cost, blockSize, parallelism].every(Number.isSafeInteger) || salt.length < 16 || key.length < 32) return null;
	return { cost, blockSize, parallelism, salt, key };
}

export async function hashPassword(password: string): Promise<string> {
	const salt = randomBytes(16);
	const key = await derive(password, salt, KEY_LENGTH, COST, BLOCK_SIZE, PARALLELISM);
	return ["scrypt", COST, BLOCK_SIZE, PARALLELISM, salt.toString("base64url"), key.toString("base64url")].join("$");
}

/**
 * True only when `stored` is a valid hash of `password`.
 *
 * 🔴 It does the full scrypt work even when there is no stored hash (unknown
 * address, account with no password yet). Returning early would make "no such
 * account" measurably faster than "wrong password", and the sign-in form would
 * become a way to test which addresses have accounts.
 */
export async function verifyPassword(password: string, stored: string | null | undefined): Promise<boolean> {
	const parsed = parse(stored);
	const reference = parsed ?? { cost: COST, blockSize: BLOCK_SIZE, parallelism: PARALLELISM, salt: randomBytes(16), key: Buffer.alloc(KEY_LENGTH) };
	const candidate = await derive(password.slice(0, MAX_PASSWORD_LENGTH), reference.salt, reference.key.length, reference.cost, reference.blockSize, reference.parallelism);
	return timingSafeEqual(candidate, reference.key) && parsed !== null && password.length <= MAX_PASSWORD_LENGTH;
}

/** Whether a stored hash was made with weaker parameters than today's. */
export function needsRehash(stored: string | null | undefined): boolean {
	const parsed = parse(stored);
	return !parsed || parsed.cost < COST || parsed.blockSize !== BLOCK_SIZE || parsed.parallelism !== PARALLELISM || parsed.key.length !== KEY_LENGTH;
}
