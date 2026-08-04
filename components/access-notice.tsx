import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

import { LinkButton } from "@/app/(app)/_components/link-button";

/**
 * Rendered when a signed-in user reaches a screen their role cannot use.
 * This is a courtesy message only — the real refusal happens in the server
 * action and the query scope.
 */
export function AccessNotice({
	title,
	body,
	backHref = "/projects",
	backLabel = "Back to projects",
}: {
	title: string;
	body: string;
	backHref?: string;
	backLabel?: string;
}) {
	return (
		<Card className="mx-auto max-w-lg">
			<CardHeader>
				<CardTitle>{title}</CardTitle>
			</CardHeader>
			<CardContent className="space-y-5">
				<p className="text-sm leading-relaxed text-muted-foreground text-pretty">
					{body}
				</p>
				<LinkButton href={backHref} variant="outline">
					{backLabel}
				</LinkButton>
			</CardContent>
		</Card>
	);
}
