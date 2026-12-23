# MovieLens experiment: does taste matching beat a plain average?

The write-up for #11. The code and every number are in `research/movielens.ipynb`.

## The call

**Stop on the formula in section 5 of `docs/PROJECT.md`. Go, if Pranav agrees, with a layered score instead.**

- As written, the taste score covers fewer than 1 in 100 hidden ratings, even with 1,000 users.
- A layered score covers all of them and misses by 10 to 11% less than the film average. The bar was 5%.
- Most of that gain does not come from matching. Knowing how tough a grader someone is does most of the work.

## What we did

We took 100, 300 and 1,000 random people from MovieLens 1M, hid 20% of their ratings, and guessed them. Each size was run 10 times and averaged. "Miss" is how many stars a guess is off by, on average.

## The numbers

Each method is compared with the film average on the same ratings it managed to score.

| Method | | 100 users | 300 users | 1,000 users |
|---|---|---|---|---|
| Film average | Miss | 0.862 | 0.809 | 0.790 |
| Taste score, as in the brief | Coverage | 0.0% | 0.0% | 0.6% |
| | Against film average | too few to say | too few to say | too few to say |
| Taste score, never subtracting a person's average | Coverage | 54% | 81% | 92% |
| | Against film average | 1.0% worse | 0.4% worse | 0.1% better |
| Taste score, cutoff 0.1 instead of 0.5 | Coverage | 46% | 80% | 95% |
| | Against film average | 0.8% worse | 0.7% better | 1.6% better |
| Same, also subtracting when guessing | Coverage | 46% | 80% | 95% |
| | Against film average | 6.3% better | 7.7% better | 8.4% better |
| Simple baseline: film and person, no matching | Coverage | 100% | 100% | 100% |
| | Against film average | 10.0% better | 8.2% better | 7.8% better |
| **Layered score** | Coverage | 100% | 100% | 100% |
| | Against film average | **11.1% better** | **10.0% better** | **10.6% better** |
| | Against simple baseline | 1.2% better | 1.9% better | 3.1% better |

## Why the brief's formula struggles

1. **The cutoff is too high.** Two people with a strong correlation of 0.8 still need 34 films in common to reach 0.5. Then 5 such people must have rated the same film.
2. **It averages other people's raw stars.** If your matches are generous and you are not, the guess comes out too high for you. Subtracting averages when guessing fixes this, and it is the biggest single improvement to the formula.

## The layered score

`film's usual rating + how tough you are + a nudge from people like you`

The nudge is how much people with similar taste liked the film compared with what we expected from them. It is small when there is little evidence and grows as more people rate.

## What this means for the product

- **The score would mean something different.** It becomes "how you would probably rate this", not "what people like you think". The pitch is built on the second one, so this needs a decision.
- **Matching helps less with few users.** At 100 users it adds about 1% on top of the simple baseline. Matching may be worth more as a way to find people than as a way to predict ratings.
- **The 5% bar is too easy.** The simple baseline clears it with no matching at all. A fairer test for matching is whether it beats the simple baseline.

## Limits

- MovieLens 1M has whole stars only, and its people are not Letterboxd users. Check again on real imports (#47).
- The layered score's settings were picked on the small MovieLens dataset, not on this one.
- The simple baseline and the layered score are not in the ticket. They were added because the go or stop call is hard to read without them.

## License

The license that comes with the small dataset allows research use, with credit. It does not allow commercial use without permission from GroupLens. We only use MovieLens to test ideas. None of it goes in the app, and the data is not in this repo.

F. Maxwell Harper and Joseph A. Konstan. 2015. The MovieLens Datasets: History and Context. ACM Transactions on Interactive Intelligent Systems 5, 4: 19. https://doi.org/10.1145/2827872
