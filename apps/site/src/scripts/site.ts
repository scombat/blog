// Client-side behaviour, loaded on every page. Each module is a no-op when its
// elements are absent, and the site stays readable without JavaScript.
import { initTheme } from "./theme";
import { initHeader } from "./header";
import { initSearch } from "./search";
import { initProgress } from "./progress";
import { initToc } from "./toc";
import { initCopy } from "./copy";

initTheme();
initHeader();
initSearch();
initProgress();
initToc();
initCopy();
