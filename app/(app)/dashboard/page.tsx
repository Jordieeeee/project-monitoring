import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getCurrentUser } from "@/lib/auth";
import { ROLE_LABELS } from "@/lib/constants";

import { LinkButton } from "../_components/link-button";
import { PageHeader, PageShell } from "../_components/page-shell";

export const metadata = { title: "Dashboard" };

/**
 * Placeholder landing screen. The monitoring dashboard itself is a later
 * module; this only confirms who is signed in and points at what exists.
 */
export default async function DashboardPage() {
	const user = await getCurrentUser();

	return (
		<PageShell width="medium">
			<PageHeader
				title={`Welcome, ${user.name}`}
				description={`Signed in as ${ROLE_LABELS[user.role]} for ${user.org.name}.`}
			/>

			<Card>
				<CardHeader>
					<CardTitle>Project registry</CardTitle>
				</CardHeader>
				<CardContent className="space-y-4">
					<p className="text-sm text-muted-foreground">
						{user.role === "ADMIN"
							? "Register projects and set the planned baseline every progress report is measured against."
							: "Review the registered projects and their planned baselines."}
					</p>
					<LinkButton href="/projects" variant="outline">
						Open the registry
					</LinkButton>
				</CardContent>
			</Card>
		</PageShell>
	);
}
