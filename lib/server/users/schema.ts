import "server-only";

import type { UserRole } from "@prisma/client";
import { z } from "zod";

import { MAX_PASSWORD_LENGTH } from "@/lib/server/auth/password";
import { USERNAME_PATTERN, USERNAME_RULE } from "@/lib/usernames";
import { ROLE_ASSIGNMENT_MATRIX } from "@/lib/user-provisioning/policy";

/**
 * Input validation for the provisioning actions, in the shape
 * `lib/server/projects/schema.ts` established: a `ParseResult` discriminated
 * union, never a throw, so a mistyped field comes back as a message under the
 * field that caused it.
 *
 * 🔴 VALIDATION IS NOT AUTHORIZATION, AND THE TWO ARE ANSWERED SEPARATELY.
 * This file checks that a role is one of the four the enum defines — a shape
 * question. Whether the ACTOR may assign that role is a policy question, asked
 * of `ROLE_ASSIGNMENT_MATRIX` in the action and answered with a 403-equivalent
 * throw rather than a field error. Collapsing them would mean a GM attempting
 * to create an administrator got "please choose a valid role", which invites a
 * second attempt at something that will never be permitted.
 */

export type ParseFailure = {
	ok: false;
	formErrors: string[];
	fieldErrors: Record<string, string[]>;
};

export type ParseResult<T> = { ok: true; data: T } | ParseFailure;

export type InviteInput = {
	/** Trimmed and lowercased. The only form the rest of the code ever sees. */
	email: string;
	name: string;
	role: UserRole;
	orgId: string;
};

/** The four enum members, derived from the matrix so there is one list. */
const ROLE_VALUES = Object.keys(ROLE_ASSIGNMENT_MATRIX) as [
	UserRole,
	...UserRole[],
];

/**
 * Address handling, and why it is stricter than `z.email()` alone.
 *
 * Normalisation happens HERE rather than at each call site, because "the email
 * on the invite" and "the email in the profile row" and "the email GoTrue
 * lowercases on the way in" have to be one string. The database carries a
 * unique index on `lower(email)` as the version of this rule that survives a
 * script or a manual insert; this is the version that gives a person a sentence
 * instead of a constraint violation.
 */
const emailSchema = z
	.string()
	.trim()
	.min(1, "Email address is required.")
	.max(254, "Email address must be 254 characters or fewer.")
	.transform((value) => value.toLowerCase())
	.pipe(z.email("Enter a valid email address."));

const inviteSchema = z.object({
	email: emailSchema,
	name: z
		.string()
		.trim()
		.min(2, "Enter the person's full name.")
		.max(120, "Name must be 120 characters or fewer."),
	role: z.enum(ROLE_VALUES, { message: "Choose a role." }),
	orgId: z.string().trim().min(1, "Choose an organisation."),
});

const roleChangeSchema = z.object({
	role: z.enum(ROLE_VALUES, { message: "Choose a role." }),
});

function toFailure(error: z.ZodError): ParseFailure {
	const flattened = z.flattenError(error);
	return {
		ok: false,
		formErrors: flattened.formErrors,
		fieldErrors: flattened.fieldErrors as Record<string, string[]>,
	};
}

export function parseInvite(formData: FormData): ParseResult<InviteInput> {
	const parsed = inviteSchema.safeParse({
		email: formData.get("email") ?? "",
		name: formData.get("name") ?? "",
		role: formData.get("role") ?? "",
		orgId: formData.get("orgId") ?? "",
	});
	return parsed.success ? { ok: true, data: parsed.data } : toFailure(parsed.error);
}

export function parseRoleChange(
	formData: FormData,
): ParseResult<{ role: UserRole }> {
	const parsed = roleChangeSchema.safeParse({
		role: formData.get("role") ?? "",
	});
	return parsed.success ? { ok: true, data: parsed.data } : toFailure(parsed.error);
}

/** Shared by the actions and by `findAccountForRecovery`'s own copy. */
export function normaliseEmail(email: string): string {
	return email.trim().toLowerCase();
}

/* =============================================================================
   NEW USER / EDIT USER (2026-11-19)
   ========================================================================== */

const usernameSchema = z
	.string()
	.trim()
	.transform((value) => value.toLowerCase())
	.pipe(z.string().regex(USERNAME_PATTERN, `Use ${USERNAME_RULE.charAt(0).toLowerCase()}${USERNAME_RULE.slice(1)}`));

const nameSchema = z
	.string()
	.trim()
	.min(2, "Enter the person's full name.")
	.max(120, "Name must be 120 characters or fewer.");

export type UserDetailsInput = {
	name: string;
	username: string;
	email: string;
	role: UserRole;
	/** Present when a (new) temporary password was typed. Rules are checked by the action. */
	password: string | null;
};

const detailsSchema = z.object({
	name: nameSchema,
	username: usernameSchema,
	email: emailSchema,
	role: z.enum(ROLE_VALUES, { message: "Choose a role." }),
	password: z.string().max(MAX_PASSWORD_LENGTH, "That password is too long."),
});

/** `requirePassword` for a new account; an edit leaves the password alone when blank. */
export function parseUserDetails(formData: FormData, options: { requirePassword: boolean }): ParseResult<UserDetailsInput> {
	const parsed = detailsSchema.safeParse({
		name: formData.get("name") ?? "",
		username: formData.get("username") ?? "",
		email: formData.get("email") ?? "",
		role: formData.get("role") ?? "",
		password: formData.get("password") ?? "",
	});
	if (!parsed.success) return toFailure(parsed.error);
	const password = parsed.data.password === "" ? null : parsed.data.password;
	if (options.requirePassword && !password) {
		return { ok: false, formErrors: [], fieldErrors: { password: ["Enter a temporary password."] } };
	}
	return { ok: true, data: { ...parsed.data, password } };
}
