"use client"; // Error pages must be Client Components

import { useEffect } from "react";
import { Button } from "@/components/button";

// Shown when any signed-in page fails to load.
export default function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="mx-auto flex w-full max-w-[1120px] flex-1 flex-col items-center justify-center gap-3 px-4 text-center">
      <h1 className="text-4xl leading-tight font-bold tracking-tight">This page did not load</h1>
      <p className="max-w-[46ch] text-soft">Something went wrong on our side. Your films and reviews are safe.</p>
      <Button onClick={() => retry()}>Try again</Button>
    </main>
  );
}
