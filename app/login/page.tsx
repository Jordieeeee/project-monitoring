import { FolderKanban, History, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";

import { TwdSeal } from "@/components/brand";
import packageJson from "@/package.json";

import { BlueprintBackdrop } from "./_components/blueprint-backdrop";
import { ConnectionStatus } from "./_components/connection-status";
import { SignInForm } from "./_components/sign-in-form";

export const metadata: Metadata = { title: "Sign in" };

/*
  Every claim here is true of this code, not marketing: uploads are scanned by
  ClamAV before they are kept (`scanStagedFile`) and live on the District's own
  server, files are filed under their project, and every write is audited in
  the same transaction as the change.
*/
const FEATURES = [
	{
		icon: ShieldCheck,
		title: "Secure file storage",
		body: "Every upload is virus-scanned and kept on the District's own server.",
	},
	{
		icon: FolderKanban,
		title: "Centralized project records",
		body: "Contracts, plans, reports and site photos, filed under their project.",
	},
	{
		icon: History,
		title: "Permanent audit trail",
		body: "Each upload, edit and decision is recorded against the person who made it.",
	},
] as const;

/**
 * The sign-in screen — the first screen anyone sees, and the only one outside
 * the app shell. Redesigned 2026-11-20 (the user's brief).
 *
 * READING ORDER is the design: who this belongs to (seal and name), what it is
 * (one heading), what it holds (one sentence), why it can be trusted (three
 * facts), then the form, then the footer. One background for the whole page —
 * the old split gave the institution and the form two different surfaces and
 * the eye a seam to cross.
 *
 * GRID. `lg` and up: twelve columns, hero and facts in 1–6, the card in 8–12
 * spanning both rows so it sits level with the reading column rather than
 * under it. Below `lg` it is one column, and the DOM order — hero, card,
 * facts — is what a phone shows: the form comes before the explanation on a
 * screen where scrolling to reach it would be the first friction. That is also
 * the keyboard and screen-reader order at every width.
 *
 * This file is a SERVER component; only the form, and the footer's
 * connection light, are client code. `package.json` is read here so the
 * version reaches the page without shipping the dependency list to the
 * browser.
 */
export default function LoginPage() {
	const year = new Intl.DateTimeFormat("en-PH", {
		year: "numeric",
		timeZone: "Asia/Manila",
	}).format(new Date());

	return (
		/*
		  `min-h-dvh`, not `min-h-screen`: `vh` on mobile Safari is the largest
		  viewport and pushes the button under the URL bar.
		*/
		<div className="relative isolate flex min-h-dvh flex-col bg-background">
			<BlueprintBackdrop />

			<header className="relative mx-auto w-full max-w-xl page-gutter pt-6 sm:pt-8 lg:max-w-7xl lg:pt-10">
				<div className="flex items-center gap-4 animate-in fade-in duration-[240ms] ease-out sm:gap-5 lg:gap-6">
					<TwdSeal size={64} priority className="sm:hidden" />
					<TwdSeal size={84} priority className="hidden sm:block lg:hidden" />
					<TwdSeal size={112} priority className="hidden lg:block" />
					<div className="min-w-0 leading-tight">
						<p className="text-lg font-semibold tracking-tight text-foreground sm:text-2xl lg:text-[1.875rem]">
							Tanauan Water District
						</p>
						<p className="mt-1 text-sm text-muted-foreground sm:text-base lg:text-lg">Batangas, Philippines</p>
					</div>
				</div>
			</header>

			<main className="relative mx-auto grid w-full max-w-xl flex-1 grid-cols-1 content-center gap-y-8 page-gutter py-8 sm:py-12 lg:max-w-7xl lg:grid-cols-12 lg:gap-x-12 lg:gap-y-10 lg:py-14">
				{/* ── Hero ─────────────────────────────────────────────── */}
				<section
					aria-labelledby="signin-title"
					className="lg:col-span-6 lg:row-start-1 lg:self-end animate-in fade-in slide-in-from-bottom-2 duration-[240ms] ease-out"
				>
					<p className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/10 px-3 py-1 text-[0.6875rem] font-semibold tracking-[0.08em] text-primary uppercase">
						<span aria-hidden="true" className="size-1.5 rounded-full bg-primary" />
						Project Monitoring System
					</p>
					<h1
						id="signin-title"
						className="mt-5 text-[1.75rem] leading-[1.15] font-semibold tracking-tight text-balance text-foreground sm:text-4xl lg:text-[2.625rem] xl:text-5xl"
					>
						Secure project documentation and{" "}
						<span className="text-primary">infrastructure monitoring</span>
					</h1>
					<p className="mt-5 hidden max-w-xl text-base leading-relaxed text-pretty text-muted-foreground sm:block">
						Store, organize and find the engineering documents, project reports,
						contracts, plans and site photos of every District project, in one
						central system.
					</p>
				</section>

				{/* ── Sign-in card ─────────────────────────────────────── */}
				<div className="lg:col-span-5 lg:col-start-8 lg:row-span-2 lg:row-start-1 lg:self-center animate-in fade-in slide-in-from-bottom-4 duration-[280ms] ease-out [animation-delay:60ms] [animation-fill-mode:both]">
					<div className="signin-card rounded-3xl border border-border/80 p-6 sm:p-10">
						<SignInForm />
					</div>
				</div>

				{/* ── What the system guarantees ───────────────────────── */}
				<section
					aria-labelledby="signin-about"
					className="lg:col-span-6 lg:row-start-2 lg:self-start animate-in fade-in duration-[280ms] ease-out [animation-delay:120ms] [animation-fill-mode:both]"
				>
					<h2 id="signin-about" className="sr-only">
						About this system
					</h2>
					<ul className="grid gap-3 sm:grid-cols-3 lg:max-w-xl lg:grid-cols-1">
						{FEATURES.map(({ icon: Icon, title, body }) => (
							<li
								key={title}
								className="group flex gap-4 rounded-2xl border border-border/80 bg-card/60 p-4 backdrop-blur-sm transition-colors duration-200 ease-out hover:border-primary/40 hover:bg-card/90 sm:flex-col sm:gap-3 lg:flex-row lg:items-center lg:gap-4"
							>
								<span
									aria-hidden="true"
									className="grid size-10 shrink-0 place-items-center rounded-xl border border-primary/15 bg-primary/10 text-primary transition-colors duration-200 group-hover:bg-primary/15"
								>
									<Icon className="size-5" />
								</span>
								<div className="min-w-0">
									<h3 className="text-sm font-semibold text-foreground">{title}</h3>
									<p className="mt-0.5 text-sm leading-relaxed text-pretty text-muted-foreground">
										{body}
									</p>
								</div>
							</li>
						))}
					</ul>
				</section>
			</main>

			<footer className="relative border-t border-border/70 bg-background/70 backdrop-blur-sm">
				<div className="mx-auto flex w-full max-w-7xl flex-col gap-3 page-gutter pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-xs text-muted-foreground md:flex-row md:items-center md:justify-between">
					<p className="text-pretty">
						<span className="font-medium text-foreground">Official record system</span>
						{" · "}Tanauan Water District, Batangas, Philippines
					</p>
					<div className="flex flex-wrap items-center gap-x-4 gap-y-2">
						<ConnectionStatus />
						<span aria-hidden="true" className="hidden h-3 w-px bg-border sm:block" />
						<span>
							Version {packageJson.version}
						</span>
						<span aria-hidden="true" className="hidden h-3 w-px bg-border sm:block" />
						<span>
							&copy; <span className="num">{year}</span> Tanauan Water District
						</span>
					</div>
				</div>
			</footer>
		</div>
	);
}
