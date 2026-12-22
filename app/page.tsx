import { APP_NAME } from "@/lib/config";

// Placeholder home page. The real one is built in its own ticket.
export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-3 px-4 text-center">
      <h1 className="text-4xl font-bold tracking-tight">{APP_NAME}</h1>
      <p className="text-soft">The app is running. Pick a ticket and start building.</p>
      <form action="/auth/sign-out" method="post">
        <button
          type="submit"
          className="min-h-11 cursor-pointer rounded-button bg-raised px-5 font-semibold"
        >
          Sign out
        </button>
      </form>
    </main>
  );
}
