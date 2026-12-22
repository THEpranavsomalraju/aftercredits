/** A film as the pages show it. */
export type Film = {
  id: string;
  title: string;
  director: string;
  year: number;
  /** Runtime in minutes. */
  runtime: number;
  genre: string;
  synopsis: string;
  /** The poster image address. Without one, the poster is a colored block with the title on it. */
  poster?: string;
  /** A wide still from the film, shown behind the top of its page. */
  backdrop?: string;
  /** The color taken from the poster. Film pages use it as their accent. */
  accent: string;
  /** The average of everyone's reviewed ratings. */
  everyoneScore: number;
  /** How many reviewed ratings that average is built from. */
  ratingCount: number;
};

/** A person as the pages show them. */
export type Person = {
  name: string;
  /** Their avatar color. */
  color: string;
};

/** One person's review of one film. */
export type Review = {
  id: string;
  filmId: string;
  /** The reviewer's username. */
  author: string;
  rating: number;
  text: string;
  /** How many people marked the review as helpful. */
  helpfulCount: number;
};
