// Which failed load a screen has to talk about (05-design §8).

export interface Loading {
  error: unknown;
  data: unknown;
  refetch(): unknown;
}

/** The first query that failed and has nothing to show. A failed REFRESH is not one: the loaded data stays (E17). */
export function failed(...queries: Loading[]): Loading | null {
  return queries.find((q) => q.error && q.data === undefined) ?? null;
}
