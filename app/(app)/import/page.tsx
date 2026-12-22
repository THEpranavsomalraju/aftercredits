import type { Metadata } from "next";
import { ImportScreen } from "@/components/import-screen";

export const metadata: Metadata = { title: "Bring your films" };

// Where a person brings their films over from a Letterboxd export. Reached from the profile.
export default function ImportPage() {
  return <ImportScreen />;
}
