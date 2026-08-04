import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

import { APP_NAME } from "@/lib/constants";
import { THEME_BOOTSTRAP } from "@/lib/theme";

const geistSans = Geist({
	variable: "--font-geist-sans",
	subsets: ["latin"],
	display: "swap",
});

const geistMono = Geist_Mono({
	variable: "--font-geist-mono",
	subsets: ["latin"],
	display: "swap",
});

export const metadata: Metadata = {
	title: {
		default: APP_NAME,
		template: `%s · ${APP_NAME}`,
	},
	description:
		"Tanauan Water District's monitoring record for the water infrastructure works executed by South Luzon Water: progress reports, review decisions and the approved official record.",
	applicationName: APP_NAME,
	robots: { index: false, follow: false },
};

export default function RootLayout({
	children,
}: Readonly<{
	children: React.ReactNode;
}>) {
	return (
		<html
			lang="en"
			// The bootstrap script below sets `class` on this element before React
			// hydrates, which is a deliberate server/client mismatch.
			suppressHydrationWarning
			className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
		>
			<head>
				{/*
				  Applies the stored theme before first paint. Without this the page
				  renders light and then snaps to dark — a flash that reads as a
				  defect in a system whose whole claim is that it is precise.
				*/}
				<script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP }} />
			</head>
			<body className="flex min-h-full flex-col">{children}</body>
		</html>
	);
}
