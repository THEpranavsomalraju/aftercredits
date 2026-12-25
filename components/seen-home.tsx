import { MeOnFilm } from "@/components/me-on-film";
import { SeenScreen } from "@/components/seen-screen";
import { getMyCard } from "@/lib/card/source";
import { thisMoment } from "@/lib/films/layers";
import { getSeenRows, type ReaderAtHome } from "@/lib/home/seen-source";
import { seenStage } from "@/lib/home/which";
import { logsKeptInAccount } from "@/lib/logs/source";

/**
 * "Seen any of these?" for one person (#336): the rows without what they have logged, and their card's button
 * once it is printed. `atHome` is false at /seen, where a person whose home is their own page still finds it.
 *
 * The card is only ever the person's own, from the logs in their account. The made-up log a laptop shows has a
 * card too, and it is never shown here.
 */
export async function SeenHome({ reader, atHome }: { reader: ReaderAtHome; atHome: boolean }) {
  const stage = seenStage(reader.logged.films);
  const [{ rows }, mine] = await Promise.all([
    thisMoment().then((moment) => getSeenRows(moment, reader.logged)),
    stage === "printed" && logsKeptInAccount() ? getMyCard() : null,
  ]);
  const card = mine?.card && !mine.standIn ? { owner: mine.owner, button: <MeOnFilm card={mine.card} still={mine.still} stillIsCard={mine.stillIsCard} standIn={false} owner={mine.owner} /> } : undefined;

  return <SeenScreen rows={rows} stage={stage} card={card} atHome={atHome} films={reader.logged.films} follows={reader.following > 0} />;
}

/** Gray boxes in the same places as the real page, so nothing jumps when it arrives. */
export function SeenLoading() {
  return (
    <main aria-busy="true" aria-label="Loading films" className="mx-auto w-full max-w-[1120px] px-4 pt-7 pb-16 sm:pt-10">
      <div className="grid gap-x-10 gap-y-5 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-end">
        <div>
          <div className="h-[clamp(38px,6vw,60px)] w-[min(100%,460px)] rounded-button bg-raised" />
          {/* The line under the heading, which a person with enough films does not get. */}
          <div className="mt-4 h-6" />
        </div>
        <div className="grid gap-2.5">
          <div className="h-11 rounded-button bg-raised" />
          <div className="h-5" />
        </div>
      </div>
      {[0, 1].map((row) => (
        <div key={row} className="seen-row">
          <div className="seen-row-head">
            <div className="h-6 w-28 rounded-button bg-raised" />
          </div>
          <ul className="seen-wall">
            {Array.from({ length: 14 }, (_, box) => (
              <li key={box} className="aspect-[2/3] rounded-poster bg-raised" />
            ))}
          </ul>
        </div>
      ))}
    </main>
  );
}
