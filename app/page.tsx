import Link from "next/link";

import { TwdSeal } from "@/components/brand";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * The root route, and the only public page besides `/login`.
 *
 * The proxy sends anonymous requests to `/login`, so in practice this is what a
 * signed-in user sees if they trim the URL back to the origin. It states what
 * the system is and points at the two doors — nothing else. Deliberately NOT a
 * redirect: routing behaviour is out of scope for a design pass.
 */
export default function Home() {
	return (
		<div className="flex flex-1 items-center justify-center px-6 py-16">
			<main className="w-full max-w-2xl space-y-8">
				<div className="space-y-3">
					<div className="flex items-center gap-3.5">
						<TwdSeal size={64} priority />
						<div className="leading-tight">
							<div className="eyebrow">Tanauan Water District</div>
							<div className="text-sm font-medium">Batangas, Philippines</div>
						</div>
					</div>
					<h1 className="text-3xl leading-tight font-semibold tracking-tight text-balance">
						Project Monitoring
					</h1>
					<p className="max-w-prose text-base leading-relaxed text-muted-foreground text-pretty">
						The monitoring record for the water infrastructure works carried out
						by South Luzon Water under its joint venture with the District.
						South Luzon Water files progress reports here; the General Manager
						reviews, approves and exports them. Every submission, decision and
						correction is recorded permanently.
					</p>
				</div>

				<dl className="grid gap-x-8 gap-y-5 border-t pt-6 sm:grid-cols-3">
					<div>
						<dt className="eyebrow">Submitted by</dt>
						<dd className="mt-1 text-sm">South Luzon Water</dd>
					</div>
					<div>
						<dt className="eyebrow">Reviewed by</dt>
						<dd className="mt-1 text-sm">
							The District&rsquo;s General Manager
						</dd>
					</div>
					<div>
						<dt className="eyebrow">Access</dt>
						<dd className="mt-1 text-sm">By issued account only</dd>
					</div>
				</dl>

				<div className="flex flex-wrap items-center gap-3">
					<Link
						href="/login"
						className={cn(buttonVariants({ size: "lg" }))}
					>
						Sign in
					</Link>
					<Link
						href="/dashboard"
						className={cn(buttonVariants({ variant: "outline", size: "lg" }))}
					>
						Go to monitoring
					</Link>
				</div>
			</main>
		</div>
	);
}
