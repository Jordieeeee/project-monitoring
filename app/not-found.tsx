import { AuthScreen } from "@/components/auth-screen";
import { LinkButton } from "@/components/link-button";

/** An address that matches no screen. Outside the shell, so it works signed in or not. */
export default function NotFound() {
	return (
		<AuthScreen showThemeSwitcher={false}>
			<div className="space-y-4">
				<h1 className="text-2xl font-semibold tracking-tight">Page not found</h1>
				<p className="text-sm leading-relaxed text-muted-foreground text-pretty">
					There is no page at this address. Check the link, or start again from the dashboard.
				</p>
				<LinkButton href="/">Go to the dashboard</LinkButton>
			</div>
		</AuthScreen>
	);
}
