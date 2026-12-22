import type { Metadata } from "next";
import { Button } from "@/components/button";

export const metadata: Metadata = { title: "Profile" };

// Placeholder. The real page is built in its own ticket.
export default function ProfilePage() {
  return (
    <main className="mx-auto w-full max-w-[1120px] px-4 pt-7">
      <h1 className="text-4xl font-bold tracking-tight">Profile</h1>
      <p className="mt-2 text-soft">Nothing here yet. Your diary will live here.</p>
      <form action="/auth/sign-out" method="post" className="mt-6">
        <Button type="submit" variant="quiet">
          Sign out
        </Button>
      </form>
    </main>
  );
}
