"use client";

import { Popover } from "@base-ui/react/popover";
import { ChevronDown, IdCard, LogOut, UserRound } from "lucide-react";
import { useState } from "react";

import { LinkButton } from "@/components/link-button";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { Button } from "@/components/ui/button";
import { SignOutDialog } from "./sign-out-button";

function UserCircleIcon({ className }: { className?: string }) {
	return (
		<svg
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth={1.5}
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
			className={className}
		>
			<path d="M17.982 18.725A7.488 7.488 0 0 0 12 15.75a7.488 7.488 0 0 0-5.982 2.975m11.963 0a9 9 0 1 0-11.963 0m11.963 0A8.966 8.966 0 0 1 12 21a8.966 8.966 0 0 1-5.982-2.275M15 9.75a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
		</svg>
	);
}

export function AccountMenu({ name, roleLabel, orgName }: {
  name: string;
  roleLabel: string;
  orgName: string;
}) {
  const [signOutOpen, setSignOutOpen] = useState(false);

  return <>
    <Popover.Root>
      <Popover.Trigger openOnHover delay={120} closeDelay={200}
        render={<Button variant="secondary" className="group/account h-11 gap-1.5 px-2.5 data-popup-open:border-primary" />}>
        <UserCircleIcon className="size-6" />
        <ChevronDown aria-hidden="true" className="size-4 group-data-popup-open/account:rotate-180" />
        <span className="sr-only">{`Account: ${name}`}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={8} align="end" collisionPadding={8} className="z-50">
          <Popover.Popup className="max-h-(--available-height) w-72 max-w-(--available-width) overflow-y-auto rounded-lg border border-border bg-popover p-3 text-popover-foreground shadow-lg">
            <div className="min-w-0 border-b pb-3">
              <Popover.Title className="break-words text-sm font-semibold">{name}</Popover.Title>
              <Popover.Description className="mt-1 break-words text-xs text-muted-foreground">{roleLabel} · {orgName}</Popover.Description>
            </div>
            <div className="space-y-2 py-3">
              <LinkButton href="/account" variant="outline" className="w-full justify-start gap-2.5">
                <IdCard aria-hidden="true" />Account settings
              </LinkButton>
              <LinkButton href="/users" variant="outline" className="w-full justify-start gap-2.5">
                <UserRound aria-hidden="true" />Account management
              </LinkButton>
            </div>
            <div className="border-y py-3">
              <p className="mb-2 text-xs font-semibold text-muted-foreground">Appearance</p>
              <ThemeSwitcher surface="paper" className="mx-auto" />
            </div>
            <Button type="button" variant="destructive" className="mt-3 w-full justify-start gap-2.5" onClick={() => setSignOutOpen(true)}>
              <LogOut aria-hidden="true" />Sign out
            </Button>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
    {/* Keep the confirmation mounted when focus leaves and closes the popover. */}
    <SignOutDialog open={signOutOpen} onOpenChange={setSignOutOpen} userName={name} />
  </>;
}
