// Minimal hash router: the address looks like  http://localhost:8000/#/players
// Hash routes need no server configuration, so they also work on static hosting.
import { useEffect, useState } from "./preact.js";

/** "#/players?x=1" -> "players"; "" or "#/" -> "" */
export function currentRoute() {
  return location.hash.replace(/^#\/?/, "").split("?")[0].split("/")[0];
}

/** Re-renders the calling component whenever the route changes. */
export function useRoute() {
  const [route, setRoute] = useState(currentRoute());
  useEffect(() => {
    const onChange = () => { setRoute(currentRoute()); window.scrollTo(0, 0); };
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return route;
}
