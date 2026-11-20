/**
 * The sign-in screen's background: a faint blueprint grid, two soft lights,
 * and — from `lg` — a line drawing of a water distribution network (reservoir,
 * mains, valves, service connections, a record sheet at the end of the line).
 *
 * It replaces the repeating hexagon wireframe, which read as a stock pattern
 * rather than as anything about this District's work. The drawing is the
 * "illustration" of the hero, but it is set as background on purpose: it sits
 * at ~16% ink, never behind a field, and never competes with the heading.
 *
 * Every colour is `currentColor` or a token (globals.css, "Sign-in screen"),
 * so both themes follow. Decorative: `aria-hidden`, no pointer events.
 */
export function BlueprintBackdrop() {
	return (
		<div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
			<div className="signin-glow absolute inset-0" />
			<div className="signin-grid absolute inset-0" />
			<NetworkDrawing className="absolute bottom-[-4rem] left-[-3rem] hidden w-[46rem] text-primary opacity-[0.16] lg:block dark:opacity-[0.2] xl:left-0" />
		</div>
	);
}

function Valve({ x, y, vertical = false }: { x: number; y: number; vertical?: boolean }) {
	// Gate valve: two triangles meeting at a point, with a stem.
	return (
		<g transform={`translate(${x} ${y}) rotate(${vertical ? 90 : 0})`}>
			<path d="M-9 -6 L0 0 L-9 6 Z M9 -6 L0 0 L9 6 Z" fill="none" />
			<path d="M0 0 V-11 M-4 -11 H4" />
		</g>
	);
}

function Node({ x, y, r = 4 }: { x: number; y: number; r?: number }) {
	return <circle cx={x} cy={y} r={r} fill="var(--background)" />;
}

function NetworkDrawing({ className }: { className?: string }) {
	return (
		<svg
			className={className}
			viewBox="0 0 720 480"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.5"
			strokeLinecap="round"
			strokeLinejoin="round"
			xmlns="http://www.w3.org/2000/svg"
			style={{
				maskImage: "radial-gradient(ellipse 75% 75% at 40% 55%, #000 45%, transparent 100%)",
			}}
		>
			{/* Reservoir */}
			<rect x="60" y="120" width="120" height="84" rx="6" />
			<path d="M60 150 Q75 144 90 150 T120 150 T150 150 T180 150" />
			<path d="M72 120 V108 H168 V120" />
			<path d="M84 222 V238 M156 222 V238" strokeDasharray="2 4" />
			{/* Dimension line under the reservoir */}
			<path d="M60 230 H180 M60 225 V235 M180 225 V235" strokeWidth="1" />

			{/* Main line out of the reservoir */}
			<path d="M180 180 H300 V300 H520 V400" />
			<path d="M300 300 V400 H420" />
			<path d="M300 180 H460 V120 H600" />
			<path d="M460 180 V240 H620" strokeDasharray="6 6" />

			<Valve x={240} y={180} />
			<Valve x={410} y={300} />
			<Valve x={300} y={250} vertical />
			<Valve x={540} y={120} />

			{/* Service connections */}
			<path d="M360 300 V340 M360 340 H344 V364 H376 V340 Z" />
			<path d="M470 300 V340 M470 340 H454 V364 H486 V340 Z" />
			<path d="M600 240 V276 M584 276 H616 V300 H584 Z" />

			{/* The record: a sheet at the end of the line */}
			<g transform="translate(600 72)">
				<path d="M0 0 H44 L60 16 V82 H0 Z" fill="var(--background)" />
				<path d="M44 0 V16 H60" />
				<path d="M10 32 H50 M10 44 H50 M10 56 H36" strokeWidth="1.25" />
			</g>
			<g transform="translate(520 400)">
				<path d="M0 0 H34 L46 12 V60 H0 Z" fill="var(--background)" />
				<path d="M34 0 V12 H46" />
				<path d="M8 24 H38 M8 34 H38 M8 44 H26" strokeWidth="1.25" />
			</g>

			{/* Junctions */}
			<Node x={180} y={180} />
			<Node x={300} y={180} r={5} />
			<Node x={300} y={300} r={5} />
			<Node x={460} y={180} />
			<Node x={460} y={120} />
			<Node x={360} y={300} />
			<Node x={470} y={300} />
			<Node x={520} y={300} />
			<Node x={420} y={400} />
			<Node x={600} y={240} />

			{/* Survey marks */}
			<path d="M640 360 h12 M646 354 v12" strokeWidth="1" />
			<path d="M120 300 h12 M126 294 v12" strokeWidth="1" />
			<circle cx="126" cy="300" r="10" strokeWidth="1" strokeDasharray="2 3" />
		</svg>
	);
}
