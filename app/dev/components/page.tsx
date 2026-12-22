import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isLiveSite } from "@/lib/env";
import { Showcase } from "./showcase";

export const metadata: Metadata = { title: "Components" };

// A page for the team: every base component in every state.
// It is shown on laptops and preview links, and is a 404 on the live site.
export default function ComponentsPage() {
  if (isLiveSite()) notFound();
  return <Showcase />;
}
