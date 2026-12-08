// Server-only module: never import from client components.
/**
 * Request-scoped "acting user" for callers that are not a browser session (the MCP connector,
 * authenticated by a personal access token). requireUser() reads it before falling back to the
 * Auth.js session, so every existing query and action keeps its workspace checks unchanged.
 */
import { AsyncLocalStorage } from "node:async_hooks";

export type Actor = {
  id: string;
  name: string | null;
  email: string | null;
  image: string | null;
  /** How the actor was authenticated (logged as `mcp` in activity where relevant). */
  via: "mcp";
};

const storage = new AsyncLocalStorage<Actor>();

export function runAsActor<T>(actor: Actor, fn: () => Promise<T>): Promise<T> {
  return storage.run(actor, fn);
}

export function currentActor(): Actor | undefined {
  return storage.getStore();
}
