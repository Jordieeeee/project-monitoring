"use client";

import type { UserRole } from "@prisma/client";
import { KeyRound, Pencil, UserPlus, WandSparkles } from "lucide-react";
import { useActionState, useEffect, useId, useState } from "react";

import { Field } from "@/components/field";
import { FormAlert } from "@/components/form-alert";
import { PasswordInput } from "@/components/password-input";
import { PasswordRequirements } from "@/components/password-requirements";
import { useNotify } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { FormSelect } from "@/components/ui/form-select";
import { Input } from "@/components/ui/input";
import { ROLE_LABELS } from "@/lib/constants";
import { allRulesMet } from "@/lib/password-reset";
import { createUser, updateUser } from "@/lib/server/users/actions";
import { EMPTY_USER_ACTION_STATE, type UserActionState } from "@/lib/types/users";
import { suggestUsername, USERNAME_RULE } from "@/lib/usernames";

export type EditableUser = { id: string; name: string; username: string; email: string; role: UserRole; isSelf: boolean };

/** Readable when handed over in person: no 0/O, 1/l/I. Groups of four. */
function generatePassword(): string {
	const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
	const bytes = crypto.getRandomValues(new Uint8Array(15));
	const chars = Array.from(bytes, (byte) => alphabet[byte % alphabet.length]);
	chars[4] = String(2 + (bytes[4] % 8)); // guarantee a digit
	return [chars.slice(0, 5), chars.slice(5, 10), chars.slice(10, 15)].map((group) => group.join("")).join("-");
}

/**
 * "+ New user" and "Edit" are one form (2026-11-19), so the two can never
 * disagree about a field's rules. The form lives in an inner component that
 * unmounts with the dialog, so every opening starts clean; a refusal keeps the
 * dialog open with what was typed and the reason under the field.
 */
export function UserFormDialog({ user, assignableRoles }: { user?: EditableUser; assignableRoles: readonly UserRole[] }) {
	const [open, setOpen] = useState(false);
	const notify = useNotify();
	const editing = Boolean(user);

	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger
				render={editing
					? <Button variant="ghost" size="sm" aria-label={`Edit ${user!.name}`} />
					: <Button />}
			>
				{editing ? <><Pencil aria-hidden="true" />Edit</> : <><UserPlus aria-hidden="true" />New user</>}
			</DialogTrigger>
			<DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
				<DialogHeader>
					<DialogTitle>{editing ? `Edit ${user!.name}` : "New user"}</DialogTitle>
					<DialogDescription>
						{editing
							? "Change their details or role. Setting a temporary password signs them out everywhere."
							: "They sign in with the username or email and the temporary password below, then choose their own password."}
					</DialogDescription>
				</DialogHeader>
				<UserForm
					user={user}
					assignableRoles={assignableRoles}
					onSaved={(message) => {
						setOpen(false);
						notify({ title: editing ? "Changes saved" : "User created", description: message });
					}}
				/>
			</DialogContent>
		</Dialog>
	);
}

function UserForm({ user, assignableRoles, onSaved }: { user?: EditableUser; assignableRoles: readonly UserRole[]; onSaved: (message: string) => void }) {
	const action = user ? updateUser.bind(null, user.id) : createUser;
	const [state, submit, pending] = useActionState<UserActionState, FormData>(action, EMPTY_USER_ACTION_STATE);
	const id = useId();
	const [name, setName] = useState(user?.name ?? "");
	const [username, setUsername] = useState(user?.username ?? "");
	const [showPassword, setShowPassword] = useState(false);
	const [usernameTouched, setUsernameTouched] = useState(Boolean(user));
	const [email, setEmail] = useState(user?.email ?? "");
	const [setPassword, setSetPassword] = useState(!user);
	const [password, setPasswordValue] = useState("");
	const errors = state.fieldErrors ?? {};
	const roleOptions = (user && !assignableRoles.includes(user.role) ? [user.role, ...assignableRoles] : assignableRoles)
		.map((role) => ({ value: role, label: ROLE_LABELS[role] }));

	useEffect(() => {
		if (state.ok && state.message) onSaved(state.message);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [state]);

	const passwordBlocked = setPassword && !allRulesMet(password, email);

	return (
		<form action={submit} className="space-y-5" noValidate>
			{state.formError && <FormAlert>{state.formError}</FormAlert>}
			<fieldset disabled={pending} className="space-y-5">
				<Field label="Name" htmlFor={`${id}-name`} errors={errors.name}>
					<Input
						id={`${id}-name`}
						name="name"
						required
						maxLength={120}
						autoComplete="off"
						autoFocus={!user}
						value={name}
						aria-invalid={errors.name ? true : undefined}
						onChange={(event) => {
							setName(event.target.value);
							if (!usernameTouched) setUsername(suggestUsername(event.target.value));
						}}
					/>
				</Field>
				{/* subgrid: the username's two-line rule would otherwise push its input below the Role select. */}
				<div className="grid gap-x-5 gap-y-5 sm:grid-cols-2 sm:grid-rows-[auto_auto_auto_auto] sm:gap-y-0">
					<Field subgrid label="Username" htmlFor={`${id}-username`} hint={errors.username ? undefined : USERNAME_RULE} errors={errors.username}>
						<Input
							id={`${id}-username`}
							name="username"
							required
							maxLength={32}
							autoComplete="off"
							autoCapitalize="none"
							spellCheck={false}
							value={username}
							aria-invalid={errors.username ? true : undefined}
							onChange={(event) => { setUsernameTouched(true); setUsername(event.target.value.toLowerCase()); }}
						/>
					</Field>
					<Field subgrid label="Role" htmlFor={`${id}-role`} errors={errors.role}>
						<FormSelect
							id={`${id}-role`}
							name="role"
							required
							defaultValue={user?.role ?? assignableRoles.find((role) => role === "GM") ?? assignableRoles[0]}
							options={roleOptions}
							disabled={user?.isSelf}
						/>
					</Field>
				</div>
				{user?.isSelf && <input type="hidden" name="role" value={user.role} />}
				<Field label="Email" htmlFor={`${id}-email`} errors={errors.email}>
					<Input
						id={`${id}-email`}
						name="email"
						type="email"
						required
						maxLength={254}
						autoComplete="off"
						autoCapitalize="none"
						spellCheck={false}
						value={email}
						aria-invalid={errors.email ? true : undefined}
						onChange={(event) => setEmail(event.target.value)}
					/>
				</Field>

				{setPassword ? (
					<div className="space-y-3 rounded-lg border bg-muted/40 p-4">
						<Field
							label={user ? "New temporary password" : "Temporary password"}
							htmlFor={`${id}-password`}
							errors={errors.password}
							action={
								<Button type="button" variant="ghost" size="sm" className="-my-1 h-7 px-2" onClick={() => { setPasswordValue(generatePassword()); setShowPassword(true); }}>
									<WandSparkles aria-hidden="true" />Generate
								</Button>
							}
						>
							<PasswordInput
								id={`${id}-password`}
								name="password"
								value={password}
								onChange={setPasswordValue}
								// A generated password is shown at once: the administrator has to
								// read it out or write it down, and a field of dots they never
								// revealed sent a working password nobody had seen.
								visible={showPassword}
								onVisibleChange={setShowPassword}
								autoComplete="new-password"
								required
								invalid={Boolean(errors.password)}
								aria-describedby={`${id}-rules`}
							/>
						</Field>
						<PasswordRequirements id={`${id}-rules`} password={password} email={email} forSomeoneElse />
						<p className="text-xs leading-relaxed text-muted-foreground text-pretty">
							Give it to them in person. They must replace it with their own the first time they sign in.
						</p>
					</div>
				) : (
					!user?.isSelf && (
						<Button type="button" variant="outline" size="sm" onClick={() => setSetPassword(true)}>
							<KeyRound aria-hidden="true" />Set a temporary password
						</Button>
					)
				)}
			</fieldset>
			<DialogFooter>
				<DialogClose render={<Button type="button" variant="outline" disabled={pending} />}>Cancel</DialogClose>
				<Button type="submit" disabled={pending || passwordBlocked} aria-busy={pending}>
					{pending ? "Saving…" : user ? "Save changes" : "Create user"}
				</Button>
			</DialogFooter>
		</form>
	);
}
