// The one place the site imports Preact + htm from. Every other module imports
// from here, so swapping or upgrading the vendored file touches a single line.
// html`<div>...</div>` is JSX-like templating with no build step.
export {
  h, html, render, Component, createContext,
  useState, useReducer, useEffect, useLayoutEffect, useRef, useMemo, useCallback, useContext,
} from "../../vendor/htm-preact-standalone.js";
