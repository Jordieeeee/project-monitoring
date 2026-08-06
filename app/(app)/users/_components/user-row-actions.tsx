"use client";

import type { UserRole } from "@prisma/client";
import { useActionState, useId, useState } from "react";

import { Field } from "@/components/field";
import { FormAlert } from "@/components/form-alert";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog";
import { ROLE_LABELS } from "@/lib/constants";
import {
	changeUserRole,
	deactivateUser,
	reactivateUser,
	resendInvite,
} from "@/lib/server/users/actions";
import type { UserListItem } from "@/lib/server/users/queries";
import { EMPTY_USER_ACTION_STATE } from "@/lib/types/users";

import { NativeSelect } from "./native-select";
import { useCloseOnSuccess } from "./use-close-on-success";

/**
 * The actions available on one account.
 *
 * ── WHY THESE ARE BUTTONS AND NOT A DROPDOWN MENU ─────────────────────────
 * This project's primitive set (`components/ui/`) has no menu component, and
 * CLAUDE.md §10 says not to introduce new design primitives for a screen like
 * this. A row here offers at most three actions, two of which open a dialog
 * anyway — so a menu would add a portal, a focus ring to manage and a second
 * interaction to reach every action, in exchange for narrower cells. Below
 * `md` the whole table is a `RecordCard` list where these render full width at
 * 44px, which a menu would have made worse rather than better.
 *
 * 🔴 WHAT IS RENDERED HERE IS DECIDED SERVER-SIDE. Each `can*` flag comes from
 * `listUsers`, which asks `ROLE_ASSIGNMENT_MATRIX` and the org policy. An
 * action the actor may not take does not render — and every one of these
 * actions re-derives the same decision before it does anything, so hiding the
 * button is a courtesy and the server is the boundary.
 */
export function UserRowActions({
	user,
	assignableRoles,
	layout = "row",
}: {
	user: UserListItem;
	assignableRoles: readonly UserRole[];
	/** `row` is the table cell; `card` is the mobile record card. */
	layout?: "row" | "card";
}) {
	const anything =
		user.canResendInvite ||
		user.canChangeRole ||
		user.canDeactivate ||
		user.canReactivate;

	if (!anything) {
		return layout === "row" ? (
			<span className="text-xs text-muted-foreground">
				{user.isSelf ? "Your account" : "—"}
			</span>
		) : null;
	}

	const wrapper =
		layout === "row"
			? "flex flex-wrap items-center justify-end gap-1.5"
			: "flex flex-col gap-2 [&>*]:w-full";

	return (
		<div className={wrapper}>
			{user.canResendInvite && <ResendButton user={user} layout={layout} />}
			{user.canChangeRole && (
				<ChangeRoleDialog user={user} assignableRoles={assignableRoles} layout={layout} />
			)}
			{user.canDeactivate && <DeactivateDialog user={user} layout={layout} />}
			{user.canReactivate && <ReactivateDialog user={user} layout={layout} />}
		</div>
	);
}

function buttonSize(layout: "row" | "card") {
	return layout === "row" ? ("sm" as const) : ("default" as const);
}

/* =============================================================================
   RESEND — no confirmation. Nothing is destroyed and nothing is irreversible.
   ========================================================================== */

function ResendButton({
	user,
	layout,
}: {
	user: UserListItem;
	layout: "row" | "card";
}) {
	const [state, formAction, pending] = useActionState(
		resendInvite.bind(null, user.id),
		EMPTY_USER_ACTION_STATE,
	);

	return (
		<form action={formAction} className={layout === "card" ? "w-full" : undefined}>
			<Button
				type="submit"
				variant="outline"
				size={buttonSize(layout)}
				disabled={pending}
				className={layout === "card" ? "h-11 w-full" : undefined}
			>
				{pending ? "Sending…" : "Resend invitation"}
			</Button>
			{/*
			  The throttle refusal and the send failure both land here, beside the
			  control that caused them, as a live region — the button returns to
			  its resting state on both, and without this the press looks like it
			  did nothing at all.
			*/}
			<p
				role="status"
				aria-live="polite"
				className="mt-1.5 text-xs leading-snug text-pretty empty:hidden"
			>
				{state.formError && (
					<span className="text-destructive">{state.formError}</span>
				)}
				{state.ok && state.message && (
					<span className="text-muted-foreground">{state.message}</span>
				)}
			</p>
		</form>
	);
}

/* =============================================================================
   CHANGE ROLE
   ========================================================================== */

function ChangeRoleDialog({
	user,
	assignableRoles,
	layout,
}: {
	user: UserListItem;
	assignableRoles: readonly UserRole[];
	layout: "row" | "card";
}) {
	const [state, formAction, pending] = useActionState(
		changeUserRole.bind(null, user.id),
		EMPTY_USER_ACTION_STATE,
	);
	const { open, setOpen } = useCloseOnSuccess(state);
	const formId = useId();

	const options = assignableRoles.filter((role) => role !== user.role);
	// `canChangeRole` already guarantees a non-empty list; the fallback keeps
	// the type honest rather than asserting it.
	const [next, setNext] = useState<UserRole>(options[0] ?? user.role);

	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger
				render={
					<Button
						variant="outline"
						size={buttonSize(layout)}
						className={layout === "card" ? "h-11 w-full" : undefined}
					/>
				}
			>
				Change role
			</DialogTrigger>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					{/* 🔴 The confirmation names the specific person. A dialog that
					    says "change this user's role" is a dialog that gets confirmed
					    against the wrong row. */}
					<DialogTitle>Change {user.name}&rsquo;s role?</DialogTitle>
					<DialogDescription>
						They are currently {ROLE_LABELS[user.role]}.
					</DialogDescription>
				</DialogHeader>

				<form id={formId} action={formAction} className="space-y-4">
					{state.formError && <FormAlert>{state.formError}</FormAlert>}

					{/*
					  `Field` rather than a hand-built label + control, so this
					  dropdown carries the same label treatment, spacing and error
					  wiring as every other control in the product.
					*/}
					<Field
						label="New role"
						htmlFor={`${formId}-role`}
						errors={state.fieldErrors?.role}
					>
						<NativeSelect
							id={`${formId}-role`}
							name="role"
							value={next}
							onChange={(event) => setNext(event.target.value as UserRole)}
							aria-invalid={Boolean(state.fieldErrors?.role) || undefined}
						>
							{options.map((role) => (
								<option key={role} value={role}>
									{ROLE_LABELS[role]}
								</option>
							))}
						</NativeSelect>
					</Field>

					<p className="text-sm leading-relaxed text-muted-foreground text-pretty">
						This changes what they can do from their next request onwards. Their
						past reports, decisions and audit entries are unchanged, and the
						change is recorded against your account.
					</p>
				</form>

				<DialogFooter>
					<Button
						type="button"
						variant="outline"
						onClick={() => setOpen(false)}
						disabled={pending}
					>
						Keep {ROLE_LABELS[user.role]}
					</Button>
					<Button type="submit" form={formId} disabled={pending}>
						{pending ? "Changing…" : "Change role"}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

/* =============================================================================
   DEACTIVATE
   ========================================================================== */

function DeactivateDialog({
	user,
	layout,
}: {
	user: UserListItem;
	layout: "row" | "card";
}) {
	const [state, formAction, pending] = useActionState(
		deactivateUser.bind(null, user.id),
		EMPTY_USER_ACTION_STATE,
	);
	const { open, setOpen } = useCloseOnSuccess(state);

	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger
				render={
					<Button
						variant="destructive"
						size={buttonSize(layout)}
						className={layout === "card" ? "h-11 w-full" : undefined}
					/>
				}
			>
				Deactivate
			</DialogTrigger>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>Deactivate {user.name}?</DialogTitle>
					<DialogDescription>
						{user.email} · {ROLE_LABELS[user.role]} · {user.orgName}
					</DialogDescription>
				</DialogHeader>

				<div className="space-y-4 text-sm">
					<div>
						<p className="font-medium">What happens</p>
						<ul className="mt-1.5 list-disc space-y-1.5 pl-5 leading-relaxed text-muted-foreground">
							{/*
							  🔴 THE SESSION SENTENCE IS REQUIRED, NOT REASSURANCE. An
							  administrator deactivating someone mid-incident needs to
							  know whether the person is out NOW or at the end of some
							  token lifetime, because the answer changes what they do
							  next. It is stated first for that reason.
							*/}
							<li>
								Any session they currently have ends immediately — including one
								open on another device.
							</li>
							<li>They cannot sign in until the account is reactivated.</li>
							<li>
								{user.status === "PENDING_ACTIVATION"
									? "Their outstanding invitation stops working."
									: "They stop appearing as an available account."}
							</li>
						</ul>
					</div>
					<div>
						<p className="font-medium">What does not happen</p>
						<ul className="mt-1.5 list-disc space-y-1.5 pl-5 leading-relaxed text-muted-foreground">
							<li>Nothing is deleted. The account is never removed.</li>
							<li>
								Their reports, review decisions and audit entries stay in the
								record permanently, still attributed to them.
							</li>
							<li>This can be reversed by reactivating the account.</li>
						</ul>
					</div>
				</div>

				{state.formError && <FormAlert>{state.formError}</FormAlert>}

				<DialogFooter>
					<Button
						type="button"
						variant="outline"
						onClick={() => setOpen(false)}
						disabled={pending}
					>
						Keep active
					</Button>
					<form action={formAction}>
						<Button type="submit" variant="destructive" disabled={pending}>
							{pending ? "Deactivating…" : "Deactivate account"}
						</Button>
					</form>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

/* =============================================================================
   REACTIVATE
   ========================================================================== */

function ReactivateDialog({
	user,
	layout,
}: {
	user: UserListItem;
	layout: "row" | "card";
}) {
	const [state, formAction, pending] = useActionState(
		reactivateUser.bind(null, user.id),
		EMPTY_USER_ACTION_STATE,
	);
	const { open, setOpen } = useCloseOnSuccess(state);

	// Somebody who never set a password comes back as an outstanding invitation,
	// not as a working account. Saying so here stops the administrator closing
	// the dialog believing the person can now sign in.
	const neverActivated = user.activatedAt === null;

	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger
				render={
					<Button
						variant="outline"
						size={buttonSize(layout)}
						className={layout === "card" ? "h-11 w-full" : undefined}
					/>
				}
			>
				Reactivate
			</DialogTrigger>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>Reactivate {user.name}?</DialogTitle>
					<DialogDescription>
						{user.email} · {ROLE_LABELS[user.role]} · {user.orgName}
					</DialogDescription>
				</DialogHeader>

				<p className="text-sm leading-relaxed text-muted-foreground text-pretty">
					{neverActivated
						? "This account was invited but never activated, so it comes back as an outstanding invitation rather than as a working account. You will need to resend the invitation before they can sign in."
						: "They will be able to sign in again with their existing password, as " +
							ROLE_LABELS[user.role] +
							". Their history has been attached to this account throughout."}
				</p>

				{state.formError && <FormAlert>{state.formError}</FormAlert>}

				<DialogFooter>
					<Button
						type="button"
						variant="outline"
						onClick={() => setOpen(false)}
						disabled={pending}
					>
						Leave deactivated
					</Button>
					<form action={formAction}>
						<Button type="submit" disabled={pending}>
							{pending ? "Reactivating…" : "Reactivate account"}
						</Button>
					</form>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
