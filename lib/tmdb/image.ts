// The addresses of TMDB's images. Nothing secret is in here, so any file may use it.

const IMAGE_URL = "https://image.tmdb.org/t/p";

/** The full address of a TMDB image. The path comes from TMDB and starts with a slash. */
export function tmdbImageUrl(path: string, size: string): string {
  return `${IMAGE_URL}/${size}${path}`;
}
