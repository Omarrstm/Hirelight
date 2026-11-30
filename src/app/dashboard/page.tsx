import { redirect } from "next/navigation";

// The Profile screen is the app's home (design: Main = Profile).
export default function DashboardPage() {
  redirect("/dashboard/profile");
}
