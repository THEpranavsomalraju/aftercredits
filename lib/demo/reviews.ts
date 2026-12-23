import type { Review } from "@/lib/films/types";

// The made-up reviews from design/demo.html, oldest first. For development only.
// Some say how the film was seen, the way a log can. None says who with: a review never carries that.
export const demoReviews: Review[] = [
  {
    id: "r0",
    filmId: "orbit",
    author: "marlowe",
    rating: 5,
    text:
      "Valdarno spends the first hour teaching you the station’s routine: the same corridor, the same three checks, the same dead radio. It feels slow until the routine breaks, and then one light in the wrong place is enough to scare you. The forty minutes without dialogue work because you already know what normal looks like. My one complaint is the flashback to her daughter, which explains a grief the performance had already made clear.",
    spoilers: true,
    watchedOn: "2025-10-04",
    howWatched: "70mm",
    where: "Prism Cinema",
  },
  {
    id: "r1",
    filmId: "orbit",
    author: "dollyzoom",
    rating: 2,
    text:
      "The film wants loneliness to build through repetition, but it repeats the same information each time. We see her check the radio nine times and learn nothing new after the third. Compare the airlock scene, where a loose glove tells us how careless she has become without a word. I wanted more choices like that one. The photography is beautiful, but the station never feels lived in, so I had no sense of what she was losing.",
    watchedOn: "2025-10-11",
  },
  {
    id: "r2",
    filmId: "orbit",
    author: "reelgrief",
    rating: 4.5,
    text:
      "This is built like a haunted house film, with the signal as the ghost. The sound design carries it: the hum of the station drops half a tone each time a message arrives, so your body reacts before the plot does. I also liked that the planet stays unexplained. The final call is slightly overwritten, and cutting its last two lines would have left a stronger question.",
    watchedOn: "2025-10-19",
    howWatched: "cinema",
    rewatch: true,
  },
  {
    id: "r3",
    filmId: "motel",
    author: "tessitura",
    rating: 4.5,
    text:
      "Oyelaran tells the family history through chores. The sisters fold sheets in perfect sync while arguing, which shows you a whole childhood of shared work and unshared feelings. The guest in room six could have been a gimmick, but he is written as someone they both need for different reasons. The pink light fades scene by scene as the week runs out, so the ending feels prepared instead of sudden.",
    spoilers: true,
    watchedOn: "2025-10-26",
    howWatched: "home",
  },
  {
    id: "r4",
    filmId: "motel",
    author: "ojas_k",
    rating: 4,
    text:
      "The first two acts are excellent at showing how a place keeps a family stuck. Every repair the sisters make uncovers another thing their father hid. The third act rushes the guest’s story into a single conversation, and it needed at least one earlier scene to earn that much weight. The performances cover most of the gap, especially the younger sister, who gets quieter as she gets angrier.",
    watchedOn: "2025-11-02",
  },
  {
    id: "r5",
    filmId: "halogen",
    author: "dollyzoom",
    rating: 4.5,
    text:
      "Lindqvist plants every lamp early and pays each one off, so the scares come from logic more than noise. The stairwell scene is the best example: you have already been shown which bulb is loose, and you spend two minutes waiting for him to notice. The electrician’s job matters to the plot instead of being a costume. I took off half a star for the police subplot, which only exists to delay him.",
    watchedOn: "2025-11-08",
    howWatched: "35mm",
    versionNote: "Archive print",
  },
  {
    id: "r6",
    filmId: "halogen",
    author: "marlowe",
    rating: 2.5,
    text:
      "The first hour is tense because we understand the pattern slightly before he does. Then a colleague explains the rule out loud, twice, and the dark stops being frightening. After that the film becomes a puzzle to finish instead of a threat to survive. The lighting design deserves better, since the red corridor says more about his guilt than any of the dialogue. A shorter cut that trusted the audience would be a great film.",
    watchedOn: "2025-11-13",
  },
  {
    id: "r7",
    filmId: "letters",
    author: "ojas_k",
    rating: 5,
    text:
      "Raghunath uses the monsoon as a reason for people to be stuck in rooms together, and the romance grows out of that waiting. The rain is mixed so loud that characters have to lean in to be heard, which makes ordinary talk feel private. The clerk’s letters start formal and loosen year by year, so you can track his feelings in his grammar. The blank final letter works because we already know what he would have written.",
    watchedOn: "2025-11-17",
  },
  {
    id: "r8",
    filmId: "letters",
    author: "tessitura",
    rating: 4.5,
    text:
      "What impressed me is how much the film gets from handwriting. We learn to recognize her letters by the slant before we ever see her face, so one envelope in the final act carries a full reveal. The middle section sags when the brother’s wedding takes over, though it does show what the clerk is giving up by waiting. Patient, specific, and never sentimental about the job itself.",
    watchedOn: "2025-11-22",
    howWatched: "cinema",
  },
  {
    id: "r9",
    filmId: "stairs",
    author: "reelgrief",
    rating: 4.5,
    text:
      "Horvath sets up one rule, ten stairs, and lets you do the counting. By the third climb I was counting along, so the extra step landed as something I found instead of something I was told. The single set helps, because you know every creak by the half hour mark. It also reads as a film about aging, with a woman who no longer trusts her own memory. The doctor’s visit states that theme too plainly.",
    watchedOn: "2025-11-26",
  },
  {
    id: "r10",
    filmId: "stairs",
    author: "nitrate",
    rating: 4,
    text:
      "The low budget shapes the style in useful ways. The staircase was built at a slight angle, so the actress has to correct her balance on every climb, and that discomfort reaches you before any scare does. Horvath also holds shots longer than most horror of the period, which makes you search the frame. The piano lessons are thinly written, but they give the house a daytime life for the attic to ruin.",
    watchedOn: "2025-11-30",
  },
  {
    id: "r11",
    filmId: "bus",
    author: "marlowe",
    rating: 4,
    text:
      "Nineteen passengers in seventy-nine minutes sounds thin, but the film links them through what the driver sees in his mirror. We only get the part of each life that fits in one trip, and the restraint makes the nurse’s birthday cake scene hit hard. Two of the later passengers repeat ideas from earlier ones. The sunrise ending earns its quiet because the driver finally turns around to look at the seats.",
    watchedOn: "2025-12-03",
    howWatched: "disc",
    cut: "restoration",
    rewatch: true,
  },
  {
    id: "r12",
    filmId: "pears",
    author: "ojas_k",
    rating: 3.5,
    text:
      "The comedy works when the paintings are a problem to solve, because each sibling’s method for finding the real one reveals what they think they were owed. The auction scene is the peak, with four people bluffing for different reasons at once. After that the script swaps jokes for speeches about family, and most of it repeats what the bluffing already showed. Strong cast, uneven last half hour.",
    watchedOn: "2025-12-06",
  },
  {
    id: "r13",
    filmId: "creek",
    author: "reelgrief",
    rating: 4,
    text:
      "Whitlock makes the dry creek more frightening than the house. It is the only path in, it shifts slightly between visits, and she never uses music to point that out. The map subplot is clumsy and takes too long to confirm what we guessed. The caretakers are drawn well enough that their bad decisions make sense, which is rare for a cabin film from this period. The last walk back is superb.",
    watchedOn: "2025-12-09",
  },
  {
    id: "r14",
    filmId: "kite",
    author: "tessitura",
    rating: 4,
    text:
      "Tanemura understands that childhood friendships often end through logistics. Nobody fights, the ferry stops running, and that is enough. The kite gives the four of them one task, so we learn who plans, who quits, and who lies about being fine. The adult narration is the weak point, since it tells us how to feel about scenes that already work. The final attempt is filmed from the wrong shore, which is a perfect choice.",
    watchedOn: "2025-12-12",
    howWatched: "home",
    rewatch: true,
  },
  {
    id: "r15",
    filmId: "swans",
    author: "nitrate",
    rating: 4,
    text:
      "The monthly votes are staged like funerals, with everyone in their best clothes and nobody making eye contact. Stanković uses the tower’s repeated windows to show how easily one household replaces another. At 143 minutes the pattern wears thin around the fifth vote. It recovers when the architect who designed the rules has to defend his own flat, and his polite language falls apart for the first time.",
    watchedOn: "2025-12-15",
  },
  {
    id: "r16",
    filmId: "static",
    author: "reelgrief",
    rating: 4,
    text:
      "The dread comes from format. We watch most of the film through the studio camera, so when the caller describes something behind the host, we have to search the same flat frame he does. The time loop has holes, especially around the second phone call. I forgave it because the film cares more about a lonely man enjoying the attention, and that idea holds together until the final broadcast.",
    watchedOn: "2025-12-17",
  },
  {
    id: "r17",
    filmId: "violin",
    author: "dollyzoom",
    rating: 4,
    text:
      "Brandt films the orchestra as a workplace, with seating charts, grudges, and sore shoulders. That makes the solo matter, because we know exactly what one bar costs in politics as well as skill. The performance scene plays in near real time and stays on her face instead of her hands. The rival soloist is written too simply as a villain, which weakens the final conversation between them.",
    watchedOn: "2025-12-20",
    howWatched: "cinema",
    cut: "restoration",
    versionNote: "Live score by a quartet",
  },
];
