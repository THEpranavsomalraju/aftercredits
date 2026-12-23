import type { Metadata } from "next";
import { TryScreen } from "@/components/try-screen";
import { APP_NAME } from "@/lib/config";

export const metadata: Metadata = {
  title: `See your film history: ${APP_NAME}`,
  description: "Choose your Letterboxd export or your IMDb ratings and see your film history. The file is read in your browser, and no account is needed.",
};

// A public page: signed-out visitors can open it (see lib/auth/paths.ts).
// A signed-in person is sent on to the import screen by proxy.ts.
export default function TryPage() {
  return <TryScreen />;
}
