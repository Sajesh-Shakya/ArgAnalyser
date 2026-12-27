import { hackernews } from "./hackernews";
import type { Adapter } from "./types";

const ADAPTERS: Adapter[] = [hackernews];

export const adapterFor = (url: string): Adapter | undefined => ADAPTERS.find((a) => a.matches(url));
