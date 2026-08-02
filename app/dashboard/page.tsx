import { getCurrentUser } from "@/lib/auth";

export default async function DashboardPage() {
	const user = await getCurrentUser();

	return (
		<div className="p-8 space-y-2">
			<h1 className="text-xl font-semibold">Signed in</h1>
			<p>Name: {user.name}</p>
			<p>Role: {user.role}</p>
			<p>
				Organization: {user.org.name} ({user.org.type})
			</p>
		</div>
	);
}
