import Link from "next/link";
import { Button } from "@/components/button";
import { NavLinks } from "@/components/nav-links";
import { APP_NAME } from "@/lib/config";

/** The bar at the top of every signed-in page. */
export function AppHeader() {
  return (
    <header className="relative z-10">
      <div className="mx-auto flex h-[68px] w-full max-w-[1120px] items-center gap-6 px-4">
        <Link href="/" className="mr-auto text-[21px] font-bold tracking-tight">
          {APP_NAME}
        </Link>
        <NavLinks />
        {/* The log window is built in its own ticket (#22). Until then this does nothing. */}
        <Button>Log a film</Button>
      </div>
    </header>
  );
}
