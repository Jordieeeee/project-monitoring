import type { UserRole } from "@prisma/client";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ACTIVITY_LABELS, ROLE_LABELS } from "@/lib/constants";
import { ENTITLEMENTS } from "@/lib/entitlements";
import { formatDate } from "@/lib/periods";
import {
	getAccountRecord,
	getMyActivity,
} from "@/lib/server/account/queries";

import { PageHeader, PageShell } from "../_components/page-shell";

export const metadata: Metadata = { title: "Your account" };

/**
 * The account screen — identity, entitlements and the reader's own audit trail.
 *
 * WHAT THIS IS FOR, AND WHY IT IS NOT A "PROFILE". Nothing here is
 * personalisation: there is no photo, no display name to edit, no bio. In a
 * system where every action is attributable and those attributions reach a
 * board, the account screen is an ACCOUNTABILITY surface, and it answers three
 * questions in order — who am I acting as, what am I entitled to do, and what
 * have I done.
 *
 * 🔴 EVERYTHING ON IT IS READ-ONLY, deliberately. The name printed here is the
 * name printed against every report this person has filed; letting them change
 * it would change how past actions read. Name, role, organisation and address
 * are changed by an administrator, which is a control rather than a
 * limitation — so the screen says so out loud instead of leaving the reader
 * hunting for an edit button that is not there.
 *
 * It needs no role check of its own beyond `getCurrentUser()`: every query is
 * scoped to the caller, there is no id in the URL, and no role widens the
 * result. Every role reaches it, because a submitter has the same need to see
 * what they filed as a General Manager has.
 */

/** One labelled fact. `dt`/`dd` because that is what these are. */
function Fact({
	term,
	children,
}: {
	term: string;
	children: ReactNode;
}) {
	return (
		<div className="grid gap-x-8 gap-y-1 border-b border-border py-3 last:border-0 sm:grid-cols-[11rem_1fr]">
			<dt className="text-sm leading-relaxed font-medium text-foreground">
				{term}
			</dt>
			<dd className="text-sm leading-relaxed text-muted-foreground text-pretty">
				{children}
			</dd>
		</div>
	);
}

/** A fact the system could not establish. Never blank, never a guess. */
function Unknown({ children }: { children: ReactNode }) {
	return <span className="text-muted-foreground italic">{children}</span>;
}

export default async function AccountPage() {
	const [record, activity] = await Promise.all([
		getAccountRecord(),
		getMyActivity(),
	]);

	const entitlements = ENTITLEMENTS[record.role as UserRole];

	return (
		<PageShell width="medium">
			<PageHeader
				title="Your account"
				description="Who this system has you as, what it will let you do, and what you have done with it."
			/>

			{/* ── Identity of record ───────────────────────────────────────── */}
			<Card>
				<CardHeader>
					<CardTitle>Account record</CardTitle>
				</CardHeader>
				<CardContent>
					<dl>
						<Fact term="Name">{record.name}</Fact>
						<Fact term="Role">{ROLE_LABELS[record.role as UserRole]}</Fact>
						<Fact term="Organisation">{record.orgName}</Fact>
						<Fact term="Sign-in address">
							{record.signInEmail ?? (
								<Unknown>
									Could not be read from your session. Ask an administrator.
								</Unknown>
							)}
						</Fact>
						<Fact term="Account issued">
							{record.invitedAt ? (
								<>
									<span className="num">{formatDate(record.invitedAt)}</span>
									{record.invitedByName ? ` by ${record.invitedByName}` : null}
								</>
							) : (
								<Unknown>
									Before this system recorded who issued an account.
								</Unknown>
							)}
						</Fact>
						<Fact term="Activated">
							{record.activatedAt ? (
								<span className="num">{formatDate(record.activatedAt)}</span>
							) : (
								<Unknown>Not recorded.</Unknown>
							)}
						</Fact>
						<Fact term="On the register since">
							<span className="num">{formatDate(record.createdAt)}</span>
						</Fact>
					</dl>

					<p className="mt-5 rounded-lg border border-border bg-muted/50 p-3.5 text-sm leading-relaxed text-foreground text-pretty">
						These details are not editable here. Your name appears on every
						report you have filed, so it is changed by a Tanauan Water District
						administrator rather than by you — which is what keeps the record
						and the person who made it in step.
					</p>
				</CardContent>
			</Card>

			{/* ── Entitlements ─────────────────────────────────────────────── */}
			<Card>
				<CardHeader>
					<CardTitle>What this account may do</CardTitle>
				</CardHeader>
				<CardContent className="space-y-5">
					<p className="text-sm leading-relaxed text-muted-foreground text-pretty">
						{entitlements.summary}
					</p>

					<div className="grid gap-5 sm:grid-cols-2">
						<section>
							<h3 className="eyebrow mb-2">You can</h3>
							<ul className="space-y-2">
								{entitlements.can.map((line) => (
									<li
										key={line}
										className="flex gap-2.5 text-sm leading-relaxed text-muted-foreground text-pretty"
									>
										<span
											aria-hidden="true"
											className="mt-2 size-1 shrink-0 rounded-full bg-muted-foreground"
										/>
										<span>{line}</span>
									</li>
								))}
							</ul>
						</section>

						<section>
							<h3 className="eyebrow mb-2">You cannot</h3>
							<ul className="space-y-2">
								{entitlements.cannot.map((line) => (
									<li
										key={line}
										className="flex gap-2.5 text-sm leading-relaxed text-muted-foreground text-pretty"
									>
										<span
											aria-hidden="true"
											className="mt-2 size-1 shrink-0 rounded-full bg-muted-foreground"
										/>
										<span>{line}</span>
									</li>
								))}
							</ul>
						</section>
					</div>
				</CardContent>
			</Card>

			{/* ── Security ─────────────────────────────────────────────────── */}
			<Card>
				<CardHeader>
					<CardTitle>Security</CardTitle>
				</CardHeader>
				<CardContent>
					<dl>
						<Fact term="Last sign-in">
							{record.lastSignInAt ? (
								<span className="num">{formatDate(record.lastSignInAt)}</span>
							) : (
								<Unknown>Not recorded.</Unknown>
							)}
						</Fact>
						<Fact term="Password">
							{/*
							  The emailed link, not an in-app change. Changing a password
							  while signed in should re-verify the current one first, and
							  that is a flow of its own rather than a field on this page —
							  so this points at the one that exists and works.
							*/}
							{/*
							  NOT `RESET_COPY.loginLink` ("Forgot password?"). That is the
							  right words on the sign-in screen, where the person is stuck;
							  someone here is deliberately rotating a password they know,
							  and the label has to describe what they came to do.
							*/}
							<Link
								href="/forgot-password"
								className="rounded-sm font-medium text-primary underline underline-offset-4 hover:no-underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
							>
								Change your password
							</Link>{" "}
							— we email a link to your sign-in address. Setting a new password
							signs you out everywhere, on every device.
						</Fact>
					</dl>
				</CardContent>
			</Card>

			{/* ── The reader's own audit trail ─────────────────────────────── */}
			<Card>
				<CardHeader>
					<CardTitle>Your recent activity</CardTitle>
				</CardHeader>
				<CardContent>
					{activity.length === 0 ? (
						<p className="text-sm leading-relaxed text-muted-foreground text-pretty">
							Nothing recorded against this account yet. Everything you submit,
							approve or change will be listed here.
						</p>
					) : (
						<>
							<ul>
								{activity.map((entry) => (
									<li
										key={entry.id}
										className="flex items-baseline justify-between gap-4 border-b border-border py-2.5 last:border-0"
									>
										<span className="text-sm leading-relaxed text-foreground text-pretty">
											{ACTIVITY_LABELS[entry.action] ?? entry.action}
										</span>
										<span className="num shrink-0 text-xs text-muted-foreground">
											{formatDate(entry.createdAt)}
										</span>
									</li>
								))}
							</ul>
							<p className="mt-4 text-xs leading-relaxed text-muted-foreground text-pretty">
								The twenty most recent entries. This is the same permanent
								record the District keeps — it cannot be edited or removed, by
								you or by anyone else.
							</p>
						</>
					)}
				</CardContent>
			</Card>
		</PageShell>
	);
}
