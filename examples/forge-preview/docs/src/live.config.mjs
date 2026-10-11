import { defineLiveCollection } from "astro:content";
import { fernOperationLiveLoader } from "astro-fern/live";

/**
 * Loads generated operation artifacts when an endpoint page is requested.
 */
export const collections = {
  apiOperations: defineLiveCollection({ loader: fernOperationLiveLoader() }),
};
