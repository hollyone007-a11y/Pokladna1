import { ServiceWorker } from "@/components/ServiceWorker";
import { AdminClient } from "./AdminClient";

export const dynamic = "force-dynamic";

export default function AdminPage() {
  return (
    <>
      <ServiceWorker />
      <AdminClient />
    </>
  );
}
