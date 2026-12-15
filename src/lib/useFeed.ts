import { useCallback, useEffect, useRef, useState } from "react";
import { fetchInventory } from "./feed";
import type { Feed } from "./schema";

export type FeedPhase = "loading" | "ready" | "error";

export function useInventoryFeed() {
  const [phase, setPhase] = useState<FeedPhase>("loading");
  const [feed, setFeed] = useState<Feed | null>(null);
  const [error, setError] = useState(false);
  const [example, setExample] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const lastGood = useRef<Feed | null>(null);
  const exampleRef = useRef(false);

  const load = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    try {
      const result = await fetchInventory();
      lastGood.current = result.feed;
      exampleRef.current = result.example;
      setFeed(result.feed);
      setExample(result.example);
      setError(result.feed.source.status === "error");
      setPhase("ready");
    } catch {
      if (lastGood.current) {
        setFeed(lastGood.current);
        setExample(exampleRef.current);
        setError(true);
        setPhase("ready");
      } else {
        setError(true);
        setPhase("error");
      }
    } finally {
      if (manual) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
    const poll = window.setInterval(() => void load(false), 60_000);
    const clock = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => {
      window.clearInterval(poll);
      window.clearInterval(clock);
    };
  }, [load]);

  const refresh = useCallback(() => load(true), [load]);
  return { phase, feed, error, example, refreshing, now, refresh };
}
