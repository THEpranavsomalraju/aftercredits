import type { Metadata } from "next";

export const metadata: Metadata = { title: "Profile" };

// Placeholder. The real page is built in its own ticket.
export default function ProfilePage() {
  return (
    <main className="mx-auto w-full max-w-[1120px] px-4 pt-7">
      <h1 className="text-4xl font-bold tracking-tight">Profile</h1>
      <p className="mt-2 text-soft">Nothing here yet. Your diary will live here.</p>
      <form action="/auth/sign-out" method="post" className="mt-6">
        <button type="submit" className="min-h-11 cursor-pointer rounded-button bg-raised px-5 font-semibold">
          Sign out
        </button>
      </form>
    </main>
  );
}
