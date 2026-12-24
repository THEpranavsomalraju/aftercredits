"use client";

import { useState } from "react";
import { Button } from "@/components/button";
import { SectionHead, sectionClass } from "@/components/profile-parts";
import { ReviewPreview } from "@/components/review-preview";
import { ask, refusal } from "@/lib/api/ask";
import { personReviewsAnswerSchema, type PersonReview } from "@/lib/people/shown";

type PersonReviewsProps = {
  /** Whose reviews these are. */
  username: string;
  /** The first of them, as the server read them for this reader, and what to ask for the rest with. */
  start: { reviews: PersonReview[]; next: string | null };
  /**
   * True on the public page a signed-out visitor gets. A film's page and a review's own page need an account,
   * so nothing links to them, and each review is read where it stands.
   */
  visitor?: boolean;
};

const NOT_LOADED = "More reviews didn’t load. Try again.";

/**
 * The reviews a person has published, on their profile: the newest few, each cut to four lines with a link to
 * the whole of it, and "Show more" for the next page (GET /api/v1/people/:username/reviews). One marked as a
 * spoiler stays covered until the reader asks. With none it draws nothing.
 *
 * How many they have written is never said: nobody here is measured by how much they wrote.
 */
export function PersonReviews({ username, start, visitor = false }: PersonReviewsProps) {
  const [reviews, setReviews] = useState(start.reviews);
  const [next, setNext] = useState(start.next);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  if (reviews.length === 0) return null;

  async function showMore() {
    if (next === null) return;
    setLoading(true);
    setProblem(null);
    const answer = await ask("GET", `/api/v1/people/${encodeURIComponent(username)}/reviews?after=${encodeURIComponent(next)}`);
    setLoading(false);
    const page = answer.answered && answer.ok ? personReviewsAnswerSchema.safeParse(answer.body) : null;
    if (!page?.success) return setProblem((answer.answered && refusal(answer.body)) || NOT_LOADED);
    // A review can move onto the next page while this one is read, so one already shown is not shown twice.
    setReviews((shown) => [...shown, ...page.data.reviews.filter((one) => !shown.some((other) => other.id === one.id))]);
    setNext(page.data.next);
  }

  return (
    <section aria-labelledby="person-reviews" className={sectionClass}>
      <SectionHead id="person-reviews" title="Reviews" />
      <div className="border-t border-line">
        {reviews.map((review) => (
          <ReviewPreview
            key={review.id}
            byline={false}
            inPlace={visitor}
            film={{ ...review.film, id: review.film.filmId }}
            review={{ ...review, filmId: review.film.filmId, author: username }}
          />
        ))}
      </div>
      {problem && (
        <p role="alert" className="mt-3 text-sm text-soft">
          {problem}
        </p>
      )}
      {next !== null && (
        <div className="mt-4">
          <Button variant="quiet" disabled={loading} onClick={() => void showMore()}>
            Show more
          </Button>
        </div>
      )}
    </section>
  );
}
