import { TwdSeal } from "@/components/brand";

/**
 * The footer of every authenticated screen.
 *
 * WHAT A FOOTER IS FOR HERE. Not navigation — the header already has that, and
 * duplicating it would be the SaaS reflex this product is explicitly not. Not
 * links either: there is no public content to link to, and an outbound link
 * from a government record system is a referrer leak. What it is for is
 * ATTRIBUTION: whose system this is, what the records in it are, and the fact
 * that they are attributable. Someone printing a screen for a board folder
 * should have the institution on the page.
 *
 * Three bands, in decreasing weight:
 *
 *  1. The seal, the District, and one line naming what the system holds.
 *  2. A definition list of the three facts a reader of a record needs: who
 *     files, who decides, and what makes a figure official. These are the
 *     product's actual rules, stated once where they cannot be missed.
 *  3. A hairline with the ownership statement and the confidentiality note.
 *
 * Restraint is deliberate: no gradient, no columns of links, no social row, no
 * newsletter. It should read like the foot of a printed statement.
 *
 * The year is rendered on the server. That is fine — it changes once a year and
 * an off-by-one at the stroke of midnight in a different timezone is not worth
 * a client component to prevent.
 */
export function AppFooter() {
	const year = new Date().getFullYear();

	return (
		<footer className="mt-10 border-t bg-muted/25">
			{/* `pb-safe` keeps the ownership line clear of the iOS home indicator. */}
			<div className="mx-auto max-w-7xl px-4 px-safe py-8 pb-safe sm:px-6 lg:px-8">
				<div className="flex flex-col gap-8 lg:flex-row lg:items-start lg:justify-between lg:gap-12">
					{/* ── Institution ─────────────────────────────────────────── */}
					<div className="flex items-start gap-3.5">
						<TwdSeal size={40} />
						<div className="min-w-0 space-y-1">
							<p className="text-sm leading-tight font-semibold tracking-tight">
								Tanauan Water District
							</p>
							<p className="text-xs leading-tight text-muted-foreground">
								Batangas, Philippines
							</p>
							<p className="max-w-xs pt-1 text-xs leading-relaxed text-muted-foreground text-pretty">
								Monitoring record of the water infrastructure works carried out
								by South Luzon Water under their joint venture.
							</p>
						</div>
					</div>

					{/* ── The three rules, stated plainly ─────────────────────── */}
					<dl className="grid gap-x-10 gap-y-5 sm:grid-cols-3 lg:gap-x-12">
						<div className="space-y-1">
							<dt className="eyebrow">Reports filed by</dt>
							<dd className="text-sm text-pretty">South Luzon Water</dd>
						</div>
						<div className="space-y-1">
							<dt className="eyebrow">Reviewed by</dt>
							<dd className="text-sm text-pretty">
								The District&rsquo;s General Manager
							</dd>
						</div>
						<div className="space-y-1">
							<dt className="eyebrow">Official record</dt>
							<dd className="text-sm text-pretty">
								Approved figures only
							</dd>
						</div>
					</dl>
				</div>

				{/* ── Ownership line ──────────────────────────────────────── */}
				<div className="mt-8 flex flex-col gap-2 border-t pt-5 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
					<p className="text-pretty">
						<span className="num">&copy; {year}</span> Tanauan Water District.
						Official system of record.
					</p>
					<p className="text-pretty">
						Every submission, decision and correction is recorded against the
						person who made it.
					</p>
				</div>
			</div>
		</footer>
	);
}
