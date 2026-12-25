import type { Metadata } from "next";
import { Suspense } from "react";
import { SeenHome, SeenLoading } from "@/components/seen-home";
import { getHomeReader } from "@/lib/home/seen-source";

export const metadata: Metadata = { title: "Seen any of these?" };

// "Seen any of these?" at an address of its own (#336). It is a new account's home page, and it stays here for a
// person whose home has become what the people they follow watched: the home page links to it.
export default function SeenPage() {
  return (
    <Suspense fallback={<SeenLoading />}>
      <Seen />
    </Suspense>
  );
}

async function Seen() {
  return <SeenHome reader={await getHomeReader()} atHome={false} />;
}
