import { ServiceWorker } from "@/components/ServiceWorker";
import { DashboardClient } from "./DashboardClient";

export const dynamic = "force-dynamic";

export default function DashboardPage() {
  return (
    <>
      <ServiceWorker />
      <DashboardClient />
    </>
  );
}
