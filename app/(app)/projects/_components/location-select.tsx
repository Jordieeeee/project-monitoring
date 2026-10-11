"use client";

import { Check, ChevronsUpDown } from "lucide-react";
import { Combobox } from "@base-ui/react/combobox";
import { useMemo, useState } from "react";

import {
	BARANGAY_OPTIONS,
	CITY_SUFFIX,
	matchesBarangay,
} from "@/lib/tanauan";
import { cn } from "@/lib/utils";

/**
 * The project location, chosen from the 48 barangays of Tanauan City.
 *
 * WHY A LIST INSTEAD OF A TEXT BOX. The live registry contains "Brgy. Boot
 * Tanauna City", "Brgy.Ople, Tanauan City Batangas" and "Brgy. Bsu" — a
 * misspelt city, an inconsistent format, and a barangay that does not exist.
 * Location is grouped and printed in the board and transparency outputs, so
 * four spellings of one barangay is a reporting defect, not a tidiness one.
 *
 * SEARCHABLE, because 48 options is past the point where scanning a list beats
 * typing. Matching is accent- and order-insensitive (`matchesBarangay`), so
 * "montana" finds Montaña and "pob 3" finds Poblacion Barangay 3.
 *
 * 🔴 A VALUE ALREADY IN THE DATABASE IS NEVER DISCARDED. Existing projects
 * hold free text that is not in the list; if this component dropped it, opening
 * such a project and saving it would silently rewrite its location. So an
 * unrecognised stored value is added to the options as a clearly-labelled
 * legacy entry and stays selected until someone deliberately changes it.
 *
 * The posted field name and value shape are unchanged — a plain string under
 * `location` — so `lib/server/projects/schema.ts` is untouched.
 */
export function LocationSelect({
	id,
	name = "location",
	defaultValue,
	invalid,
	"aria-describedby": describedBy,
}: {
	id: string;
	name?: string;
	defaultValue: string;
	invalid?: boolean;
	"aria-describedby"?: string;
}) {
	const [value, setValue] = useState(defaultValue ?? "");
	const [query, setQuery] = useState("");

	const options = useMemo(() => {
		const known = BARANGAY_OPTIONS.map((option) => ({
			value: option.value,
			label: `Brgy. ${option.barangay}`,
			legacy: false,
		}));
		const stored = (defaultValue ?? "").trim();
		if (stored && !known.some((option) => option.value === stored)) {
			// Kept at the top so it is obvious what the record currently says.
			return [{ value: stored, label: stored, legacy: true }, ...known];
		}
		return known;
	}, [defaultValue]);

	const filtered = useMemo(
		() => options.filter((option) => matchesBarangay(option.value, query)),
		[options, query],
	);

	return (
		<>
			<input type="hidden" name={name} value={value} readOnly />

			<Combobox.Root
				items={filtered}
				/*
				  🔴 Base UI filters `items` itself by default, and its matcher is
				  contiguous — so it re-filtered the list this component had already
				  filtered and threw away the multi-term hits. "pob 3" found nothing
				  because "Poblacion Barangay 3" does not contain the literal string
				  "pob 3". `filter={null}` hands filtering entirely to
				  `matchesBarangay`, which is order- and accent-insensitive.
				*/
				filter={null}
				value={value ? options.find((o) => o.value === value) ?? null : null}
				onValueChange={(item) => setValue(item ? item.value : "")}
				onInputValueChange={setQuery}
				itemToStringLabel={(item) => item?.label ?? ""}
			>
				<Combobox.InputGroup className="relative">
					<Combobox.Input
						id={id}
						placeholder="Search a barangay…"
						aria-invalid={invalid || undefined}
						aria-describedby={describedBy}
						autoComplete="off"
						className={cn(
							"h-11 w-full rounded-lg border border-input bg-card pr-10 pl-3 text-base outline-none md:h-10 md:text-sm",
							"transition-[color,background-color,border-color,box-shadow] duration-(--duration-fast) ease-out",
							"placeholder:text-muted-foreground",
							"focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
							"aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20",
						)}
					/>
					<Combobox.Trigger
						aria-label="Show all barangays"
						className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-lg border-l border-input bg-secondary text-secondary-foreground transition-colors duration-(--duration-fast) hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
					>
						<ChevronsUpDown aria-hidden="true" className="size-4" />
					</Combobox.Trigger>
				</Combobox.InputGroup>

				<Combobox.Portal>
					<Combobox.Positioner sideOffset={6} align="start" collisionPadding={8} className="z-50">
						<Combobox.Popup
							className={cn(
								"max-h-[min(20rem,var(--available-height))] w-[var(--anchor-width)] max-w-[var(--available-width)] overflow-y-auto overscroll-contain",
								"origin-(--transform-origin) rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg shadow-primary/10",
								"transition-[transform,opacity] duration-(--duration-enter) ease-out",
								"data-starting-style:scale-[0.97] data-starting-style:opacity-0",
								"data-ending-style:scale-[0.97] data-ending-style:opacity-0 data-ending-style:duration-(--duration-exit)",
							)}
						>
							{/*
							  🔴 `Combobox.Empty` MUST STAY MOUNTED — it is the live
							  region that announces "no matches" to a screen reader, and
							  Base UI only swaps its CHILDREN in and out. So any padding
							  put on the element itself is padding that is still there
							  when there ARE matches: `px-3 py-6` left a blank 48px band
							  above the results, which is the gap this had. The spacing
							  belongs on the inner div, which is what actually unmounts.
							*/}
							<Combobox.Empty>
								<p className="px-3 py-6 text-center text-sm text-muted-foreground text-pretty">
									No barangay of {CITY_SUFFIX} matches that.
								</p>
							</Combobox.Empty>

							<Combobox.List>
								{(item: (typeof options)[number]) => (
									<Combobox.Item
										key={item.value}
										value={item}
										className={cn(
											"grid min-h-11 cursor-pointer grid-cols-[1fr_1rem] items-center gap-3 rounded-md px-3 py-2 text-sm md:min-h-10 outline-none select-none",
											"data-highlighted:bg-accent data-highlighted:text-accent-foreground",
											"data-selected:bg-secondary data-selected:font-semibold data-selected:text-secondary-foreground",
										)}
									>
										<Combobox.ItemIndicator className="col-start-2 row-start-1">
											<Check aria-hidden="true" className="size-4" />
										</Combobox.ItemIndicator>
										<span className="col-start-1 row-start-1 min-w-0">
											<span className="block truncate">{item.label}</span>
											{item.legacy && (
												<span className="block text-xs text-muted-foreground">
													Currently recorded — not a listed barangay
												</span>
											)}
										</span>
									</Combobox.Item>
								)}
							</Combobox.List>
						</Combobox.Popup>
					</Combobox.Positioner>
				</Combobox.Portal>
			</Combobox.Root>
		</>
	);
}
