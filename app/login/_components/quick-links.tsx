"use client";

import { ShieldAlert } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import {
	Accordion,
	AccordionContent,
	AccordionItem,
	AccordionTrigger,
} from "@/components/ui/accordion";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

/**
 * The three Quick Links on the sign-in screen's institutional panel.
 *
 * WHY A MODAL AND NOT A PAGE. Everything these three answer is needed *while
 * someone is standing at the sign-in form* — what this system is, why their
 * password will not work, who issues accounts. Sending them to a route would
 * mean navigating away from a form they may have half-filled, and there is no
 * public content in this product for those routes to belong to (`/` is a
 * redirect, and the proxy sends anonymous requests to `/login`). A dialog
 * answers the question and returns them to the field they were in.
 *
 * 🔴 This is the opposite of the rule for password recovery, and deliberately
 * so. Those screens must be real URLs because they are the destination of a
 * link someone may have been sent, often opened on another device. Nothing
 * here is ever linked to from anywhere; it is read on the spot.
 *
 * THEME. The dialogs are the product's own `Dialog` primitive with no colour
 * overrides, so they render on `--popover` in whichever theme is resolved —
 * the same treatment as the sign-out, archive, approve/return and attachment
 * confirmations. They deliberately do NOT inherit the navy panel they are
 * opened from: a modal belongs to the viewport, not to its trigger, and this
 * is a wall of reading text where legibility beats matching the panel behind
 * it. The panel's colours are hard-coded hexes for the gradient it sits on;
 * repeating them here would put unmeasured text on an unmeasured surface.
 *
 * Each link is its own uncontrolled `Dialog`, rather than one dialog whose
 * content is swapped by state: Base UI then associates each popup with its own
 * trigger, so focus returns to the link that was pressed with nothing for this
 * file to get wrong, and the exit animation never plays against content that
 * has already been swapped out.
 *
 * ── The shape these three share ─────────────────────────────────────────────
 *
 * A MASTHEAD, A SCROLLING RECORD, A RULE AND ONE ACTION. Title and one line of
 * context sit above a full-bleed hairline and never move; the reading area
 * scrolls under it; the Close button sits on the footer band below a second
 * rule. That is the shape of a printed statement rather than of a chat bubble,
 * which is the register CLAUDE.md §10 asks for — and it is also what keeps the
 * close control reachable no matter how far someone has scrolled.
 *
 * 🔴 THE READING AREA SAYS WHEN IT IS CUT. Before this pass the body simply
 * ended mid-sentence against the footer rule, which reads as broken rather
 * than as scrollable — the single worst thing about the first version. A
 * 24px fade to `--popover` now appears at whichever edge has content beyond
 * it and at neither edge when everything fits, so the clipped line is
 * explained instead of just being clipped. It is opacity only, which the
 * global `prefers-reduced-motion` block keeps (it drops transforms, not
 * colour), and it is `aria-hidden` — the affordance is for the eye, while the
 * keyboard gets the focusable region and the screen reader gets the whole
 * text regardless.
 */

/*
  🟡 NO PUBLISHED CONTACT CHANNEL YET. TWD has not supplied an office email
  address or a phone number for account requests, so this file does not invent
  one — a fabricated support address on a government sign-in screen is worse
  than no address, because the person who follows it is left with silence and
  no idea their message went nowhere. The copy below directs people to the
  administrator at the main office and tells them exactly what to bring. When
  the District supplies the real channel it becomes one constant here and one
  line in the panel; nothing else changes.
*/

type QuickLink = {
	key: string;
	label: string;
	title: string;
	description: string;
	body: ReactNode;
};

/* ── Shared reading-surface pieces ───────────────────────────────────────── */

const PROSE = "text-sm leading-relaxed text-muted-foreground text-pretty";

/** A band within a dialog: an eyebrow label over its content. */
function Band({ title, children }: { title: string; children: ReactNode }) {
	return (
		<section>
			<h3 className="eyebrow mb-2">{title}</h3>
			{children}
		</section>
	);
}

/**
 * A term and what it means, as one row of a ruled list.
 *
 * The rule is what binds the pair. Two columns separated by a wide gutter and
 * nothing else — which is what this was — leaves the eye to guess which
 * description belongs to which term once a description wraps, and every one of
 * them wraps. The row rule is `--border`, the decorative hairline (§10), not a
 * control boundary, so 3:1 does not apply and a heavier line would build a
 * cage.
 */
function DefinitionList({ children }: { children: ReactNode }) {
	return <dl className="border-t border-border">{children}</dl>;
}

function Definition({ term, children }: { term: string; children: ReactNode }) {
	return (
		<div className="grid gap-x-8 gap-y-1 border-b border-border py-3 sm:grid-cols-[9.5rem_1fr]">
			<dt className="text-sm leading-relaxed font-medium text-foreground">
				{term}
			</dt>
			<dd className={PROSE}>{children}</dd>
		</div>
	);
}

/**
 * A numbered sequence with a rule running through the numerals.
 *
 * These are steps in one process, not a bag of bullets, and the connector is
 * the cheapest way to say so — the numerals alone leave four unrelated
 * paragraphs that happen to start with a digit. It stops at the last numeral
 * rather than trailing off, because the sequence genuinely ends there.
 */
function Steps({ items }: { items: string[] }) {
	return (
		<ol className="relative">
			{items.map((step, index) => (
				<li key={step} className="relative flex gap-3 pb-3.5 last:pb-0">
					{index < items.length - 1 && (
						<span
							aria-hidden="true"
							className="absolute top-6 bottom-0 left-[calc(0.625rem-0.5px)] w-px bg-border"
						/>
					)}
					<span
						aria-hidden="true"
						className="num relative z-10 mt-px flex size-5 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-medium text-secondary-foreground"
					>
						{index + 1}
					</span>
					<span className={PROSE}>{step}</span>
				</li>
			))}
		</ol>
	);
}

/** A closing statement that is not part of the list above it. */
function Note({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
	return (
		<div className="flex gap-3 rounded-lg border border-border bg-muted/50 p-3.5">
			{icon && (
				<span
					aria-hidden="true"
					className="mt-0.5 shrink-0 text-muted-foreground [&_svg]:size-4"
				>
					{icon}
				</span>
			)}
			<p className="text-sm leading-relaxed text-foreground text-pretty">
				{children}
			</p>
		</div>
	);
}

function DialogLink({ href, children }: { href: string; children: ReactNode }) {
	return (
		<Link
			href={href}
			className="rounded-sm font-medium text-primary underline underline-offset-4 hover:no-underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
		>
			{children}
		</Link>
	);
}

/**
 * The scrolling reading area, with a fade at whichever edge is cut.
 *
 * The measurement is done rather than assumed: a `scroll` listener for the
 * position and a `ResizeObserver` on the content for the height, because a web
 * font landing after first paint changes `scrollHeight` and a fade that was
 * decided once at mount would then be wrong. State is only set when a boolean
 * actually flips, so scrolling does not re-render on every frame.
 */
function ReadingArea({ label, children }: { label: string; children: ReactNode }) {
	const scrollerRef = useRef<HTMLDivElement>(null);
	const [cut, setCut] = useState({ top: false, bottom: false });

	const measure = useCallback(() => {
		const el = scrollerRef.current;
		if (!el) return;
		// 1px of slack: fractional scroll offsets on HiDPI displays would
		// otherwise leave a fade showing at a fully scrolled edge.
		const top = el.scrollTop > 1;
		const bottom = el.scrollTop + el.clientHeight < el.scrollHeight - 1;
		setCut((previous) =>
			previous.top === top && previous.bottom === bottom
				? previous
				: { top, bottom },
		);
	}, []);

	useEffect(() => {
		const el = scrollerRef.current;
		if (!el) return;

		measure();
		el.addEventListener("scroll", measure, { passive: true });

		const observer = new ResizeObserver(measure);
		observer.observe(el);
		for (const child of Array.from(el.children)) observer.observe(child);

		return () => {
			el.removeEventListener("scroll", measure);
			observer.disconnect();
		};
	}, [measure]);

	return (
		<div className="relative -mx-5 min-h-0">
			<div
				ref={scrollerRef}
				role="region"
				aria-label={label}
				tabIndex={0}
				className="h-full overflow-y-auto px-5 py-4 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none focus-visible:-outline-offset-2"
			>
				{children}
			</div>

			<div
				aria-hidden="true"
				className={cn(
					"pointer-events-none absolute inset-x-0 top-0 h-6 bg-linear-to-b from-popover to-transparent transition-opacity duration-(--duration-fast)",
					cut.top ? "opacity-100" : "opacity-0",
				)}
			/>
			<div
				aria-hidden="true"
				className={cn(
					"pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-linear-to-t from-popover to-transparent transition-opacity duration-(--duration-fast)",
					cut.bottom ? "opacity-100" : "opacity-0",
				)}
			/>
		</div>
	);
}

/* ── The three dialogs ───────────────────────────────────────────────────── */

const QUICK_LINKS: QuickLink[] = [
	{
		key: "guide",
		label: "User Guide",
		title: "Using this system",
		description:
			"Manage internal project records and documents securely.",
		body: (
			<div className="space-y-6">
				<Band title="Who does what">
					<DefinitionList>
						<Definition term="South Luzon Water">Provides project documents to TWD personnel.</Definition>
                        <Definition term="General Manager">Creates projects, uploads files, previews and downloads them, and manages accounts.</Definition>
                        <Definition term="Administrator">Everything the General Manager does, plus renaming, deleting and restoring files and projects.</Definition>
					</DefinitionList>
				</Band>

                <Band title="From project file to retained record"><Steps items={[
                  "An Administrator or the General Manager creates a project with a title and description.",
                  "They add the project's files — the documents received from SLW — when creating it or later.",
                  "The backend checks and centrally stores each file, then extracts a description for review.",
                  "Authorized personnel search, preview and download files. Replacements retain earlier versions and important actions are logged.",
                ]} /></Band>

				<Note>
					Every screen shows only what your account is entitled to, and every
					upload, replacement and deletion is recorded permanently against
					the person who made it. That is a property of the account, not of the
					screen.
				</Note>
			</div>
		),
	},
	{
		key: "faq",
		label: "FAQ",
		title: "Frequently asked questions",
		description: "Answers to what people ask most often at this screen.",
		/*
		  COLLAPSED, WITH BOTH OF THE OBJECTIONS TO IT ANSWERED (TWD, 2026-09-10).

		  This list was deliberately ruled-and-open before, on two grounds: an
		  accordion hides five answers behind a click, and it breaks the browser's
		  own find-in-page — on the one screen whose whole job is to unstick
		  somebody. Both are real, and neither is a reason to keep the wall of
		  text if they can be answered. They are, by two props:

		  🔴 `hiddenUntilFound` renders collapsed panels with `hidden="until-found"`
		  instead of unmounting them, so Ctrl+F still finds text inside a closed
		  answer AND the browser expands that answer to show the match. This is
		  the whole reason the accordion is Base UI's rather than hand-built —
		  the prop is why the second objection no longer applies.

		  🟡 ONE AT A TIME (TWD, 2026-09-10). This first shipped with `multiple`,
		  so every answer could be open at once and the first objection above was
		  softened too — a reader who wanted the old wall of text could still
		  have it. That is now given up: opening a question closes the one before
		  it. The list grew from six entries to ten in the same change, which is
		  what makes the trade a reasonable one rather than a plain loss — ten
		  open answers is not a page anybody reads straight through, while ten
		  collapsed questions is a list somebody can genuinely scan.
		  `hiddenUntilFound` is untouched, so the objection that mattered most —
		  find-in-page — stays answered whatever the open/close policy is.

		  What is given up either way is that the answers no longer read straight
		  through at a glance. The questions do, which is the scanning this
		  screen actually needs.
		*/
		body: (
			/*
			  No top rule on this list, unlike the definition lists: nothing labels
			  it, so its first rule would land 16px under the header's and read as a
			  doubled line. Each row still closes with one.
			*/
			<Accordion hiddenUntilFound>
				{[
					{
						q: "I have forgotten my password.",
						a: (
							<>
								Ask an administrator or the General Manager for a reset code. They
								issue it from the account register and give it to you directly.
								Then use{" "}
								<DialogLink href="/forgot-password">Forgot password?</DialogLink>{" "}
								on this screen, enter the code, and choose a new password. The code
								works once.
							</>
						),
					},
					{
						q: "My reset code is not accepted.",
						a: (
							<>
								Reset codes work once and expire after 24 hours, and a newer code
								replaces any older one. Check it for typos — letters and numbers
								that look alike are treated the same — and if it still fails, ask
								for a new code.
							</>
						),
					},
					{
						q: "Sign-in says my details are incorrect, but I am sure they are right.",
						a: (
							<>
								That one sentence covers several different causes on purpose, so
								this screen cannot be used to find out whose accounts exist.
								Check the username or address and the capitalisation of the password first;
								if it still fails, ask an administrator.
							</>
						),
					},
					{
						q: "What do I sign in with?",
						a: (
							<>
								Your username or the email address on your account — either works,
								with the password you were given. The username is shown under your
								name in User accounts. If you are unsure of either, an administrator
								can confirm them.
							</>
						),
					},
					{
						q: "I am told my account is not active.",
						a: (
							<>
								That message means access has been withdrawn, or an invitation
								was issued and never completed. The account still exists and
								nothing filed under it is affected. Only a Tanauan Water
								District administrator or the General Manager can restore it.
							</>
						),
					},
					{
						q: "I do not have an account.",
						a: (
							<>
								There is no sign-up. Accounts are issued by a Tanauan Water
								District administrator, and there are no shared logins — see{" "}
								<strong className="font-medium text-foreground">
									Contact Admin
								</strong>{" "}
								for what to send.
							</>
						),
					},
					{
						q: "I was told I have an account but have no password.",
						a: (
							<>
								New accounts start with a temporary password that the administrator
								who created the account gives you in person — nothing is sent
								automatically. Sign in with it and you will be asked to choose your
								own straight away.
							</>
						),
					},
					{
						q: "Can two of us share one login?",
						a: (
							<>
								No. Every upload, replacement and important change is recorded
								permanently against the person who made it, and a shared login
								would make that record wrong about who did what. Ask an
								administrator to issue an account for each person.
							</>
						),
					},
					{
						q: "Where are project documents stored?",
						a: <>Files are stored centrally on the backend PC. Administrators and the General Manager preview and download them from each project in Projects. The storage computer must be online.</>,
					},
					{
						q: "How do I correct a document or description?",
						a: <>Open the project in Projects and use the file’s ⋯ menu: Replace keeps the earlier file as a previous version, and Details &amp; versions is where its description is edited. Changes are recorded in the project activity history.</>,
					},
				].map((item) => (
					<AccordionItem key={item.q} value={item.q}>
						<AccordionTrigger>{item.q}</AccordionTrigger>
						<AccordionContent className={PROSE}>{item.a}</AccordionContent>
					</AccordionItem>
				))}
			</Accordion>
		),
	},
	{
		key: "contact",
		label: "Contact Admin",
		title: "Contacting the administrator",
		description:
			"Accounts, access and anything the screen will not let you do.",
		body: (
			<div className="space-y-6">
				<Band title="Who to ask">
					<DefinitionList>
						<Definition term="Accounts and access">
							The District administrator, at the Tanauan Water District main
							office — a new account, a role that is wrong, or an account that
							no longer signs in.
						</Definition>
						<Definition term="Figures and decisions">
							The Office of the General Manager. Nothing about an approved
							record is changed by a system administrator.
						</Definition>
					</DefinitionList>
				</Band>

				<Band title="What to include">
					<ul className="space-y-1.5">
						{[
							"Your full name and position.",
							"Your organisation — Tanauan Water District or South Luzon Water.",
							"Your username, or the email address the account was issued to.",
							"What you were trying to do, and exactly what the screen said.",
						].map((item) => (
							<li key={item} className={cn(PROSE, "flex gap-2.5")}>
								<span
									aria-hidden="true"
									className="mt-2 size-1 shrink-0 rounded-full bg-muted-foreground"
								/>
								<span>{item}</span>
							</li>
						))}
					</ul>
				</Band>

				<Note icon={<ShieldAlert />}>
					Never send your password to anyone, and never sign in on someone
					else&rsquo;s behalf. No one from the District will ask you for your
					password.
				</Note>
			</div>
		),
	},
];

export function QuickLinks() {
	return (
		<div>
			<h3 className="mb-3 text-sm font-bold text-foreground">Quick Links</h3>
			<ul className="flex flex-col gap-2 text-sm">
				{QUICK_LINKS.map((link) => (
					<li key={link.key}>
						<Dialog>
							<DialogTrigger
								render={
									<button
										type="button"
									className="rounded-sm text-left text-primary transition-colors duration-(--duration-fast) hover:text-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
									/>
								}
							>
								{link.label}
							</DialogTrigger>

							{/*
							  `gap-0`: the three bands set their own edges here — the header
							  carries its rule and padding, the reading area its own — so the
							  primitive's 4-unit grid gap would open a gap between a rule and
							  the thing it rules off.

							  Widened from `sm:max-w-lg` because both definition lists wrapped
							  every single description onto a second line at 512px. At 576px a
							  9.5rem term column still leaves the description ~53 characters,
							  which is inside the comfortable measure rather than under it.
							*/}
							{/*
							  ONE WAY OUT, NOT TWO: the footer `Close` is the only
							  dismissal control, and the header X is gone product-wide —
							  `DialogContent` now defaults `showCloseButton` to false, and
							  the reasoning lives there.
							*/}
							<DialogContent className="max-h-[85dvh] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 sm:max-w-xl">
								<DialogHeader className="-mx-5 border-b border-border px-5 pb-4">
									<DialogTitle>{link.title}</DialogTitle>
									<DialogDescription>{link.description}</DialogDescription>
								</DialogHeader>

								<ReadingArea label={link.title}>{link.body}</ReadingArea>

								<DialogFooter showCloseButton className="mt-0" />
							</DialogContent>
						</Dialog>
					</li>
				))}
			</ul>
		</div>
	);
}
