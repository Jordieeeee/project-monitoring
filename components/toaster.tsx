"use client";

import { Toast } from "@base-ui/react/toast";
import { CircleAlert, CircleCheck, X } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * Success and failure feedback that does not move the page (2026-11-19).
 *
 * Bottom-LEFT on wider screens because the bottom-right corner belongs to the
 * upload tray, which stays open while uploads run; on phones both sit at the
 * bottom and the tray is drawn above. Announced politely by Base UI, never as
 * the only record of an outcome that matters: form errors stay on the form.
 */
export function Toaster({ children }: { children: ReactNode }) {
	return (
		<Toast.Provider timeout={5000} limit={3}>
			{children}
			<Toast.Portal>
				<Toast.Viewport className="fixed bottom-4 left-4 z-[70] flex w-[min(24rem,calc(100vw-2rem))] flex-col-reverse gap-2 outline-none pb-safe">
					<ToastList />
				</Toast.Viewport>
			</Toast.Portal>
		</Toast.Provider>
	);
}

function ToastList() {
	const { toasts } = Toast.useToastManager();
	return toasts.map((toast) => (
		<Toast.Root
			key={toast.id}
			toast={toast}
			className={cn(
				"relative rounded-lg border bg-popover text-popover-foreground shadow-lg",
				"transition-[opacity,translate] duration-(--duration-enter) ease-(--ease-out)",
				"data-starting-style:translate-y-2 data-starting-style:opacity-0 data-ending-style:opacity-0 data-ending-style:duration-(--duration-exit)",
				toast.type === "error" && "border-destructive/50",
			)}
		>
			<Toast.Content className="flex items-start gap-3 p-3.5 pr-11">
				{toast.type === "error"
					? <CircleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-destructive" />
					: <CircleCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-status-completed-foreground" />}
				<div className="min-w-0 flex-1">
					<Toast.Title className="text-sm font-semibold" />
					<Toast.Description className="mt-0.5 text-sm leading-relaxed text-muted-foreground text-pretty" />
					{toast.actionProps && <Toast.Action className="mt-2 inline-flex h-8 items-center rounded-md border px-3 text-sm font-medium hover:bg-muted focus-visible:outline-3 focus-visible:outline-ring" />}
				</div>
			</Toast.Content>
			<Toast.Close aria-label="Dismiss" className="absolute top-2 right-2 inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-3 focus-visible:outline-ring">
				<X aria-hidden="true" className="size-4" />
			</Toast.Close>
		</Toast.Root>
	));
}

/** The manager itself, for a toast that must later be replaced in place (an Undo). */
export function useToasts() {
	return Toast.useToastManager();
}

/** `notify({ title, description, type: "error" })`. */
export function useNotify() {
	return Toast.useToastManager().add;
}
