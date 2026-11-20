"use client";

import { Popover } from "@base-ui/react/popover";
import { ChevronDown, KeyRound, LogOut } from "lucide-react";
import { useState } from "react";

import { ThemeSwitcher } from "@/components/theme-switcher";
import { Button } from "@/components/ui/button";
import { ChangePasswordDialog } from "./change-password-dialog";
import { SignOutDialog } from "./sign-out-button";

/**
 * The profile menu holds Appearance, Change password and Sign out
 * (2026-11-19; Change password added the same day the menu was cut to two). Who is signed in is already printed beside the trigger in the header,
 * and the account screen ("My account") was retired, so neither is repeated
 * here. Opens on hover AND on press/Enter/Space — it is a real button, so
 * touch and keyboard users are never left without sign-out.
 */
export function AccountMenu({ name, email }: { name: string; email: string }) {
	const [signOutOpen, setSignOutOpen] = useState(false);
	const [passwordOpen, setPasswordOpen] = useState(false);
	const [menuOpen, setMenuOpen] = useState(false);
	const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]?.toUpperCase()).join("") || "?";

	return <>
		<Popover.Root open={menuOpen} onOpenChange={setMenuOpen}>
			<Popover.Trigger openOnHover delay={120} closeDelay={200}
				render={<Button variant="secondary" className="group/account h-11 gap-1.5 rounded-full pr-2.5 pl-1.5 data-popup-open:border-primary" />}>
				<span aria-hidden="true" className="inline-flex size-8 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">{initials}</span>
				<ChevronDown aria-hidden="true" className="size-4 transition-transform duration-(--duration-fast) group-data-popup-open/account:rotate-180" />
				<span className="sr-only">{`Profile menu for ${name}`}</span>
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner sideOffset={8} align="end" collisionPadding={8} className="z-50">
					<Popover.Popup className="w-48 max-w-(--available-width) rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-lg">
						<Popover.Title className="sr-only">Profile menu</Popover.Title>
						<div className="flex flex-col items-center pt-2 pb-2.5">
							<p className="mb-2 text-center text-xs font-semibold text-muted-foreground">Appearance</p>
							<ThemeSwitcher surface="paper" />
						</div>
						<div className="space-y-0.5 border-t pt-1.5">
							<Button type="button" variant="ghost" className="w-full justify-start gap-2.5 px-3" onClick={() => { setMenuOpen(false); setPasswordOpen(true); }}>
								<KeyRound aria-hidden="true" />Change password
							</Button>
							<Button type="button" variant="ghost" className="w-full justify-start gap-2.5 px-3" onClick={() => { setMenuOpen(false); setSignOutOpen(true); }}>
								<LogOut aria-hidden="true" />Sign out
							</Button>
						</div>
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
		{/* Mounted beside the popover, which unmounts when focus moves into the dialog. */}
		<ChangePasswordDialog open={passwordOpen} onOpenChange={setPasswordOpen} email={email} />
		<SignOutDialog open={signOutOpen} onOpenChange={setSignOutOpen} userName={name} />
	</>;
}
