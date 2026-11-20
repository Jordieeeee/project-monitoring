"use client";

import { useEffect, useState } from "react";

import { cn } from "@/lib/utils";

type Status = "checking" | "online" | "offline";

const LABEL: Record<Status, string> = {
	checking: "Checking connection…",
	online: "Server reachable",
	offline: "Can't reach the server",
};

/**
 * The footer's system-status light — and it measures something real.
 *
 * The District's server is an office PC that other staff reach over the LAN
 * (deploy/windows). The likeliest reason sign-in "does nothing" from another
 * desk is that the PC is asleep or off the network, and the sign-in failure
 * message cannot say so. This asks the server for a static file every 30
 * seconds while the tab is visible, and on the browser's online/offline
 * events. It claims only what it checked: that the server answers. It says
 * nothing about the database, which the sign-in attempt itself reports.
 *
 * `favicon.ico` because the proxy's matcher excludes it, so the check costs a
 * static file read and never a session lookup.
 */
export function ConnectionStatus({ className }: { className?: string }) {
	const [status, setStatus] = useState<Status>("checking");

	useEffect(() => {
		let cancelled = false;

		async function check() {
			if (document.visibilityState !== "visible") return;
			if (!navigator.onLine) {
				setStatus("offline");
				return;
			}
			try {
				const controller = new AbortController();
				const timer = setTimeout(() => controller.abort(), 5000);
				const response = await fetch(`/favicon.ico?ping=${Date.now()}`, {
					method: "HEAD",
					cache: "no-store",
					signal: controller.signal,
				});
				clearTimeout(timer);
				if (!cancelled) setStatus(response.ok ? "online" : "offline");
			} catch {
				if (!cancelled) setStatus("offline");
			}
		}

		void check();
		const interval = setInterval(check, 30_000);
		const goOffline = () => setStatus("offline");
		window.addEventListener("online", check);
		window.addEventListener("offline", goOffline);
		document.addEventListener("visibilitychange", check);
		return () => {
			cancelled = true;
			clearInterval(interval);
			window.removeEventListener("online", check);
			window.removeEventListener("offline", goOffline);
			document.removeEventListener("visibilitychange", check);
		};
	}, []);

	return (
		<span role="status" className={cn("inline-flex items-center gap-2", className)}>
			<span aria-hidden="true" className="relative flex size-2">
				{status === "online" && (
					<span className="absolute inset-0 animate-ping rounded-full bg-status-completed-foreground opacity-40 [animation-duration:2.4s] [animation-iteration-count:3]" />
				)}
				<span
					className={cn(
						"relative size-2 rounded-full transition-colors duration-(--duration-fast)",
						status === "online" && "bg-status-completed-foreground",
						status === "offline" && "bg-attention",
						status === "checking" && "bg-muted-foreground/50",
					)}
				/>
			</span>
			{LABEL[status]}
		</span>
	);
}
