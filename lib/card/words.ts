import { formatCount } from "@/lib/format";

// The small words the "You on film" card is written with: numbers, stars, times and dates.
// Fixed lines with numbers from the log. Nothing here is generated prose.

const NUMBERS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** A small number as a word: 3 is "three". From thirteen up it is figures: "1,240". */
export function word(count: number): string {
  return NUMBERS[count] ?? formatCount(count);
}

/** "twice", "three times", "14 times". */
export function times(count: number): string {
  return count === 2 ? "twice" : `${word(count)} times`;
}

/** The same text with its first letter as a capital. */
export function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** A rating as a figure: "½", "1", "1½", "5". */
export function figure(rating: number): string {
  return Number.isInteger(rating) ? String(rating) : `${Math.floor(rating) || ""}½`;
}

/** A rating in words: "½ star", "1 star", "1½ stars", "5 stars". */
export function stars(rating: number): string {
  return `${figure(rating)} ${rating <= 1 ? "star" : "stars"}`;
}

/** A day written out: "2011-02-02" is "2 February 2011". */
export function longDate(day: string): string {
  return `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;
}

/** A day kept short: "2026-12-23" is "23 Dec 2026". */
export function shortDate(day: string): string {
  return `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1].slice(0, 3)} ${day.slice(0, 4)}`;
}

/** The decade a year is in: 1957 is 1950. */
export function decadeOf(year: number): number {
  return Math.floor(year / 10) * 10;
}

/** What the fixed line under the strip says about one film, after its title: ", 1953. 5 stars. Seen four times." */
export function aboutFilm(film: { year: number; rating: number | null; views: number }): string {
  const rated = film.rating === null ? "Not rated" : capital(stars(film.rating));
  return `, ${film.year}. ${rated}.${film.views > 1 ? ` Seen ${times(film.views)}.` : ""}`;
}
