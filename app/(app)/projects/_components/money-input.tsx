"use client";

import { useState } from "react";

import { Input } from "@/components/ui/input";
import { formatPesoInput } from "@/lib/money";

/**
 * Peso amount input. Groups thousands as the admin types and submits the
 * grouped string as-is — the server normalises and validates it. The value is
 * never parsed into a JavaScript number anywhere in this component.
 */
export function MoneyInput({
	id,
	name,
	defaultValue,
	invalid,
}: {
	id: string;
	name: string;
	defaultValue?: string;
	invalid?: boolean;
}) {
	const [value, setValue] = useState(() =>
		defaultValue ? formatPesoInput(defaultValue) : "",
	);

	return (
		<div className="relative">
			<span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground">
				₱
			</span>
			<Input
				id={id}
				name={name}
				value={value}
				onChange={(event) => setValue(formatPesoInput(event.target.value))}
				inputMode="decimal"
				autoComplete="off"
				placeholder="1,250,000.00"
				aria-invalid={invalid || undefined}
				className="pl-7 font-mono tabular-nums"
			/>
		</div>
	);
}
