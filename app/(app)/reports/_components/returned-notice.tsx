import { formatDate } from "@/lib/periods";

/**
 * The General Manager's reason for sending a report back. A returned report is
 * a task, so the comment leads — it is never behind a click.
 */
export function ReturnedNotice({
	comment,
	actedBy,
	actedAt,
	className,
}: {
	comment: string;
	actedBy: string;
	actedAt: Date;
	className?: string;
}) {
	return (
		<section
			aria-labelledby="returned-heading"
			className={`rounded-xl border border-status-returned-foreground/25 bg-status-returned p-5 text-status-returned-foreground ${className ?? ""}`}
		>
			<h2
				id="returned-heading"
				className="text-sm font-semibold tracking-tight"
			>
				Returned by TWD for correction
			</h2>
			<blockquote className="mt-3 border-l-2 border-current/30 pl-3.5 text-sm leading-relaxed whitespace-pre-line">
				{comment.trim() === ""
					? "No comment was recorded with the return."
					: comment}
			</blockquote>
			<p className="mt-3 text-xs opacity-80">
				{actedBy} · <span className="num">{formatDate(actedAt)}</span>
			</p>
		</section>
	);
}
