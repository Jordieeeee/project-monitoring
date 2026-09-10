/**
 * The two props that make the FAQ accordion defensible.
 *
 * The sign-in FAQ was deliberately ruled-and-open for two reasons on record in
 * CLAUDE.md §4: an accordion hides five answers behind a click, and it breaks
 * the browser's find-in-page — on the one screen whose whole job is to unstick
 * somebody who is already stuck. TWD asked for the accordion on 2026-09-10, and
 * it is only a defensible reversal BECAUSE `hiddenUntilFound` and `multiple`
 * answer those two objections.
 *
 * That makes them load-bearing rather than decorative: dropping either — in a
 * refactor, or by regenerating the component — silently reintroduces the exact
 * harm the original decision was protecting against, and nothing on screen
 * would look wrong. Hence a structural test rather than a note in a comment.
 *
 * Comments are stripped before matching, for the same reason as
 * `password-reset.test.ts`: the file discusses these props at length, so raw
 * text matching would pass on the prose that explains them.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

function codeOf(relativePath: string): string {
	return readFileSync(
		fileURLToPath(new URL(relativePath, import.meta.url)),
		"utf8",
	)
		.replace(/\/\*[\s\S]*?\*\//g, "")
		.replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
		.replace(/(^|[^:])\/\/.*$/gm, "$1");
}

describe("the sign-in FAQ accordion", () => {
	const source = codeOf("../../app/login/_components/quick-links.tsx");

	it("keeps collapsed answers findable by the browser's own search", () => {
		// 🔴 `hidden="until-found"` rather than unmounting: Ctrl+F still matches
		// text inside a closed answer, and the browser expands that answer to
		// show the match. Without it the accordion is a regression, not a
		// redesign.
		expect(source).toMatch(/hiddenUntilFound/);
	});

	it("opens one answer at a time", () => {
		// 🟡 TWD asked for one-at-a-time on 2026-09-10, giving up the `multiple`
		// mitigation. Pinned in the direction it now runs so that flipping it
		// back is a deliberate edit with a reason, not a drift: the two policies
		// read identically on screen until you click a second question.
		expect(source).not.toMatch(/<Accordion[^>]*\bmultiple\b/);
	});

	it("asks enough questions to be worth collapsing", () => {
		/*
		  The length IS the argument for one-at-a-time. Six open answers was a
		  page somebody could read straight through, which is why this list was
		  ruled and open to begin with; ten is not, and ten collapsed questions
		  is a list somebody can scan. If this ever falls back to a handful,
		  re-open the question of whether it should collapse at all.
		*/
		const questions = source.match(/\n\t{6}q: "/g) ?? [];
		expect(questions.length).toBeGreaterThanOrEqual(10);
	});

	it("still renders one item per question, from the same single list", () => {
		// The questions stayed one array mapped once; a second hand-written copy
		// is how a list like this drifts out of step with itself.
		expect(source.match(/<AccordionItem/g)).toHaveLength(1);
		expect(source.match(/\.map\(\(item\) => \(/g)?.length).toBeGreaterThan(0);
	});
});

describe("the accordion primitive", () => {
	const source = codeOf("../../components/ui/accordion.tsx");

	it("imports cn from this project, not from the npm package called cn", () => {
		// 🔴 `npx shadcn add accordion` emitted `from "cn"` and npm installed an
		// unrelated registry package to satisfy it. This is the assertion that
		// catches it if the primitive is ever regenerated.
		expect(source).toMatch(/import \{ cn \} from "@\/lib\/utils"/);
		expect(source).not.toMatch(/from "cn"/);
	});

	it("animates height on the panel, where Base UI sets the attributes", () => {
		// Tailwind's `data-*` variants compile to `&[data-…]`, matching the
		// element they are written on. Base UI sets `data-starting-style`,
		// `data-ending-style` and `--accordion-panel-height` on the Panel, so
		// these classes only work there — the generated version had them on an
		// inner div, where they can never match.
		const panel = source.slice(source.indexOf("AccordionPrimitive.Panel"));
		expect(panel).toMatch(/h-\(--accordion-panel-height\)/);
		expect(panel).toMatch(/data-starting-style:h-0/);
		expect(panel).toMatch(/data-ending-style:h-0/);
	});

	it("uses this product's motion tokens and no invented keyframes", () => {
		expect(source).toMatch(/duration-\(--duration-enter\)/);
		// Exits are faster than entrances everywhere in this product (§10).
		expect(source).toMatch(/data-ending-style:duration-\(--duration-exit\)/);
		// The CLI referenced two keyframes that do not exist in globals.css.
		expect(source).not.toMatch(/animate-accordion/);
	});
});
