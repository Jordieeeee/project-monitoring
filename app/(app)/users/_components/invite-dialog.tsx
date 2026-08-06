"use client";

import type { OrgType, UserRole } from "@prisma/client";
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
import { Input } from "@/components/ui/input";
import { ROLE_LABELS } from "@/lib/constants";
import { inviteUser } from "@/lib/server/users/actions";
import { EMPTY_USER_ACTION_STATE } from "@/lib/types/users";
import { ORG_TYPE_FOR_ROLE } from "@/lib/user-provisioning/policy";

import { ConflictNotice } from "./conflict-notice";
import { NativeSelect } from "./native-select";
import { useCloseOnSuccess } from "./use-close-on-success";

/**
 * Issue an account.
 *
 * 🔴 THE ROLE OPTIONS ARE PASSED IN FROM THE SERVER, DERIVED FROM
 * `ROLE_ASSIGNMENT_MATRIX`, AND ARE NEVER A LITERAL LIST IN THIS FILE. If the
 * client ever decides the General Manager should be able to invite viewers,
 * this dialog changes because the matrix changed — not because someone
 * remembered to edit it too. The server re-checks the same matrix, so a forged
 * POST carrying `role=ADMIN` from a GM is refused with a 403-equivalent rather
 * than a validation message.
 *
 * ── WHY THE ORGANISATION IS DERIVED, NOT CHOSEN FREELY ────────────────────
 * A role implies the kind of organisation it lives in: an Administrator, a
 * General Manager and a Viewer are TWD; a Submitter is South Luzon Water. The
 * organisation select therefore only ever offers organisations of the type the
 * chosen role requires, and re-selects itself when the role changes. The server
 * enforces the same pairing. Leaving it free would let an administrator create
 * a "General Manager" inside the organisation the General Manager approves,
 * which is not a preference — it is a contradiction.
 *
 * Both dropdowns render through `NativeSelect`, which is where the reasoning
 * about native-versus-primitive and the control's geometry lives.
 */
export function InviteDialog({
	assignableRoles,
	organizations,
}: {
	assignableRoles: readonly UserRole[];
	organizations: { id: string; name: string; type: OrgType }[];
}) {
	const [state, formAction, pending] = useActionState(
		inviteUser,
		EMPTY_USER_ACTION_STATE,
	);
	/*
	  A successful invitation closes the dialog; the list behind it has already
	  been revalidated by the action, and the success sentence is rendered by
	  the page. A REJECTED one stays open with the reason visible and the typed
	  values intact — closing a form on failure throws away the work and hides
	  the explanation in the same gesture.
	*/
	const { open, setOpen } = useCloseOnSuccess(state);

	const [role, setRole] = useState<UserRole>(assignableRoles[0] ?? "TWD_VIEWER");
	const formId = useId();

	const eligibleOrgs = organizations.filter(
		(org) => org.type === ORG_TYPE_FOR_ROLE[role],
	);

	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger render={<Button />}>Invite user</DialogTrigger>
			<DialogContent className="sm:max-w-lg">
				<DialogHeader>
					<DialogTitle>Invite a user</DialogTitle>
					<DialogDescription>
						They will be emailed a link to set their own password. Nobody at the
						District sets it for them, and it is never displayed here.
					</DialogDescription>
				</DialogHeader>

				<form id={formId} action={formAction} className="space-y-5">
					{state.formError && <FormAlert>{state.formError}</FormAlert>}
					{state.conflict && <ConflictNotice conflict={state.conflict} />}

					<Field
						label="Full name"
						htmlFor="invite-name"
						errors={state.fieldErrors?.name}
					>
						<Input
							id="invite-name"
							name="name"
							required
							autoComplete="off"
							aria-invalid={Boolean(state.fieldErrors?.name) || undefined}
						/>
					</Field>

					<Field
						label="Email address"
						htmlFor="invite-email"
						hint="The invitation goes here, and this becomes the address they sign in with."
						errors={state.fieldErrors?.email}
					>
						<Input
							id="invite-email"
							name="email"
							type="email"
							required
							autoComplete="off"
							autoCapitalize="none"
							autoCorrect="off"
							spellCheck={false}
							inputMode="email"
							aria-invalid={Boolean(state.fieldErrors?.email) || undefined}
						/>
					</Field>

					{/*
					  One column below `sm`, two above. Role and organisation are
					  read together — the second answers "and where" — so they sit
					  side by side wherever there is room for both labels.

					  🔴 THE ALIGNMENT FIX. `Field` stacks label → hint → control, so
					  when one column has a hint and the other does not — which is
					  exactly this row, since only the organisation explains itself —
					  the two dropdowns sat on different baselines and the row looked
					  broken. `grid-rows-subgrid` (via `Field`'s `subgrid` prop) makes
					  both Fields share THIS grid's row tracks instead of each
					  defining its own, so label lines up with label and control with
					  control however many lines a hint wraps to.

					  The parent must declare four rows — label, hint, control, error
					  — which is what `sm:grid-rows-[auto_auto_auto_auto]` is. Same
					  mechanism, same classes, as the start/target date row in
					  `project-form.tsx`; do not patch this with a min-height, which
					  drifts the first time someone edits a hint.
					*/}
					<div className="grid gap-5 sm:grid-cols-2 sm:grid-rows-[auto_auto_auto_auto]">
						<Field
							label="Role"
							htmlFor="invite-role"
							hint="What they will be able to do."
							errors={state.fieldErrors?.role}
							subgrid
						>
							<NativeSelect
								id="invite-role"
								name="role"
								value={role}
								onChange={(event) => setRole(event.target.value as UserRole)}
								aria-invalid={Boolean(state.fieldErrors?.role) || undefined}
							>
								{assignableRoles.map((option) => (
									<option key={option} value={option}>
										{ROLE_LABELS[option]}
									</option>
								))}
							</NativeSelect>
						</Field>

						<Field
							label="Organisation"
							htmlFor="invite-org"
							hint={`${ROLE_LABELS[role]} is a ${ORG_TYPE_FOR_ROLE[role]} role.`}
							errors={state.fieldErrors?.orgId}
							subgrid
						>
							<NativeSelect
								id="invite-org"
								name="orgId"
								/*
								  `key` forces a remount when the eligible set changes, so
								  the browser re-selects the first option instead of
								  leaving a now-invalid organisation selected under a new
								  role. Without it the field silently keeps a value the
								  server is about to reject.
								*/
								key={ORG_TYPE_FOR_ROLE[role]}
								aria-invalid={Boolean(state.fieldErrors?.orgId) || undefined}
							>
								{eligibleOrgs.map((org) => (
									<option key={org.id} value={org.id}>
										{org.name}
									</option>
								))}
							</NativeSelect>
						</Field>
					</div>

					<p className="border-t pt-4 text-xs leading-relaxed text-muted-foreground text-pretty">
						The invitation link works once and expires. If it is not used, resend
						it from this list rather than inviting the address again.
					</p>
				</form>

				<DialogFooter>
					<Button
						type="button"
						variant="outline"
						onClick={() => setOpen(false)}
						disabled={pending}
					>
						Cancel
					</Button>
					<Button type="submit" form={formId} disabled={pending}>
						{pending ? "Sending…" : "Send invitation"}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
