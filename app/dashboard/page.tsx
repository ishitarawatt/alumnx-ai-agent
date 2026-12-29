import type { Metadata } from "next";
import { Dashboard } from "@/components/Dashboard";
import { getDashboard } from "@/lib/analytics";
import { isAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "Dashboard | Alumnx AI Agent", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function Page() {
  return <Dashboard initial={(await isAdmin()) ? JSON.parse(JSON.stringify(await getDashboard(7))) : null} />;
}
