// Real films for development. Each made-up demo film is paired with one real
// film on TMDB, in the same genre where TMDB has one, so laptops and preview
// links show real titles and posters. The number is the film's TMDB id.
//
// The demo film keeps its id, so the demo reviews and logs still point at it.
// Its made-up score and rating count are never served (see getDevFilms in
// lib/films/dev.ts). This list goes away when films are stored in the database (#4).
export const starterTmdbIds: Record<string, number> = {
  orbit: 335984, // Blade Runner 2049
  motel: 965150, // Aftersun
  halogen: 567, // Rear Window
  letters: 258480, // Carol
  stairs: 694, // The Shining
  bus: 376867, // Moonlight
  pears: 120467, // The Grand Budapest Hotel
  creek: 493922, // Hereditary
  kite: 391713, // Lady Bird
  swans: 389, // 12 Angry Men
  static: 77, // Memento
  violin: 244786, // Whiplash
};
