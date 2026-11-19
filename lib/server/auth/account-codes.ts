import "server-only";

import type { AccountCodePurpose, Prisma } from "@prisma/client";

import {
	accountCodeExpiry,
	accountCodeLink,
	generateAccountCode,
	hashAccountCode,
	normaliseAccountCode,
} from "./account-code.mjs";

/**
 * Issuing and redeeming one-time account codes. Every function takes the
 * transaction it runs in, because a code is always issued or spent together
 * with the account change and audit row it belongs to.
 */

/** What an administrator is shown, once, after issuing a code. */
export type IssuedAccountCode = {
	code: string;
	purpose: AccountCodePurpose;
	expiresAt: Date;
	/** A ready-made link, or null when NEXT_PUBLIC_SITE_URL is not set. */
	link: string | null;
};

/**
 * Issues a fresh code and revokes every earlier unspent code of the same
 * purpose for that account, so only the newest code handed out works.
 */
export async function issueAccountCode(
	tx: Prisma.TransactionClient,
	input: { userId: string; purpose: AccountCodePurpose; issuedById: string; now?: Date },
): Promise<IssuedAccountCode> {
	const now = input.now ?? new Date();
	await tx.accountCode.updateMany({
		where: { userId: input.userId, purpose: input.purpose, usedAt: null, revokedAt: null },
		data: { revokedAt: now },
	});
	const code = generateAccountCode();
	const expiresAt = accountCodeExpiry(input.purpose, now);
	await tx.accountCode.create({
		data: {
			userId: input.userId,
			purpose: input.purpose,
			codeHash: hashAccountCode(normaliseAccountCode(code)!),
			expiresAt,
			issuedById: input.issuedById,
			createdAt: now,
		},
	});
	return { code, purpose: input.purpose, expiresAt, link: accountCodeLink(input.purpose, code) };
}

/** Withdraws every unspent code of one account, e.g. on deactivation. */
export async function revokeAccountCodes(
	tx: Prisma.TransactionClient,
	userId: string,
	now: Date = new Date(),
): Promise<void> {
	await tx.accountCode.updateMany({
		where: { userId, usedAt: null, revokedAt: null },
		data: { revokedAt: now },
	});
}

const CODE_ACCOUNT_SELECT = {
	id: true,
	name: true,
	email: true,
	status: true,
	role: true,
	orgId: true,
	org: { select: { type: true } },
} as const;

/**
 * The live code a person typed, with its account, or null. "Live" means: the
 * right purpose, not used, not revoked, not expired. Read only.
 *
 * With `lock`, the code row is locked FOR UPDATE first, so two submissions of
 * the same code serialise and the second finds it already used.
 */
export async function findLiveAccountCode(
	tx: Prisma.TransactionClient,
	input: string,
	purpose: AccountCodePurpose,
	options: { lock?: boolean; now?: Date } = {},
) {
	const normalised = normaliseAccountCode(input);
	if (!normalised) return null;
	const codeHash = hashAccountCode(normalised);
	if (options.lock) {
		const locked = await tx.$queryRaw<{ id: string }[]>`
			SELECT id FROM account_codes WHERE "codeHash" = ${codeHash} FOR UPDATE`;
		if (!locked.length) return null;
	}
	return tx.accountCode.findFirst({
		where: {
			codeHash,
			purpose,
			usedAt: null,
			revokedAt: null,
			expiresAt: { gt: options.now ?? new Date() },
		},
		select: { id: true, userId: true, user: { select: CODE_ACCOUNT_SELECT } },
	});
}
