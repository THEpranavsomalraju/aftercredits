import type { Metadata } from "next";
import { Suspense } from "react";
import { WelcomeScreen } from "@/components/welcome-screen";
import { APP_NAME } from "@/lib/config";

export const metadata: Metadata = { title: `Welcome to ${APP_NAME}` };

// Where sign-in ends for a new person: they choose a username and a name.
// Like the join page it sits outside the signed-in shell, so it has no header. It still needs sign-in (proxy.ts).
export default function WelcomePage() {
  return (
    // The screen reads the page address, which is only known per request.
    <Suspense fallback={<main className="flex-1" />}>
      <WelcomeScreen />
    </Suspense>
  );
}
