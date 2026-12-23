import type { Log } from "@/lib/films/types";

// The signed-in person's made-up log from design/demo.html. For development only.
// It has all three kinds of log: a full review, a short private note, and a rating alone.
// Three of them also say how the film was watched, which cut, or both.
// Two also carry the written details: a note on the version, where it was seen, and on one, who with.
// One is a film they did not finish, and one is kept private.
export const demoLogs: Log[] = [
  {
    id: "l0",
    filmId: "orbit",
    rating: 5,
    watchedOn: "2025-12-19",
    howWatched: "70mm",
    cut: "directors",
    versionNote: "New print, with an interval",
    where: "Prism Cinema",
    watchedWith: "Maya",
    text:
      "The station’s routine is the real story here. Once I knew the order of her checks, I noticed every skipped one, and that told me how far gone she was before she said it. The long quiet stretch lost me for a few minutes around the second repair, but the payoff on the radio needs that patience. The planet staying silent to the end was the right call.",
  },
  {
    id: "l1",
    filmId: "letters",
    rating: 4.5,
    watchedOn: "2025-12-14",
    howWatched: "cinema",
    text: "",
  },
  {
    id: "l2",
    filmId: "halogen",
    rating: 2,
    watchedOn: "2025-12-09",
    text:
      "I liked the setup, where a man who fixes lights starts to fear them, but the film explains its rule three separate times. Each explanation lowers the tension it spent an hour building. The red corridor sequence shows what this could have been, since nobody speaks and the bulbs do the work. The ending depends on a police character who had barely appeared.",
  },
  {
    id: "l6",
    filmId: "motel",
    watchedOn: "2025-12-05",
    howWatched: "home",
    didNotFinish: true,
    text: "Stopped after the second check-in. Might try again.",
  },
  {
    id: "l3",
    filmId: "bus",
    rating: 4,
    watchedOn: "2025-12-02",
    text: "The last stop made me tear up a bit.",
  },
  {
    id: "l4",
    filmId: "violin",
    rating: 3,
    watchedOn: "2025-11-27",
    cut: "restoration",
    versionNote: "Live score by a quartet",
    where: "Lantern Film Club",
    onlyMe: true,
    text: "",
  },
  {
    id: "l5",
    filmId: "stairs",
    rating: 4.5,
    watchedOn: "2025-11-21",
    text:
      "The best idea is making the audience count. Because the first climbs are shown in full, I knew the number was wrong before she reacted, and the scare felt like my own mistake. The fixed camera at the bottom of the stairs also hides the top step every time. I wanted a little more of her life outside the house, so her isolation felt chosen instead of convenient.",
  },
];

/**
 * What readers said about the demo person's two reviews, by log id. Made up, like the rest of
 * the demo. Only the writer ever sees these. See lib/appreciations/source.ts.
 */
export const demoSaidAboutLogs: Record<string, { changed: number; noticed: number }> = {
  l0: { changed: 2, noticed: 1 },
  l2: { changed: 0, noticed: 1 },
};
