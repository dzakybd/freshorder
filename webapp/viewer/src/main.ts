import "@fontsource-variable/inter/wght.css";
import "./styles/base.css";
import "./styles/console.css";
import "./styles/business.css";
import "./styles/viz.css";
import { canonicalize } from "./router";

/** `/` is a small landing page; `/demo/*` and `/indo/*` are two apps that share the shell, the modes and the agent panel. */
const { app } = canonicalize();
if (app === "home") void import("./home").then((m) => m.mountHome());
else void import("./shell").then((m) => m.boot(app));
