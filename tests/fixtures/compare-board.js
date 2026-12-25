// A fictional tea shop, for the current-vs-proposed view. Image and HTML sources
// point at compare/, which the specs serve from tests/fixtures/compare/.

const at = "2026-12-01T10:00:00.000Z";
const images = (side) => [
  { viewport: "desktop", src: `compare/${side}-desktop.png`, width: 960, height: side === "current" ? 594 : 914 },
  { viewport: "mobile", src: `compare/${side}-mobile.png`, width: 390, height: side === "current" ? 931 : 1891 },
];
const side = (name, content) => ({ source: name === "current" ? "https://example.com/" : "Draft 3", capturedAt: at, ...content });

export const comparisons = [
  {
    id: "hero-copy",
    title: "Hero headline and lead",
    kind: "text",
    current: side("current", { text: "Loose leaf tea for your home. We sell many kinds of tea from small farms. See products." }),
    proposed: side("proposed", { text: "Fresh tea, picked this season. Single-farm loose leaf, shipped within two days of packing. Shop this harvest." }),
    question: "q-web-90",
  },
  {
    id: "home-shot",
    title: "Home page",
    kind: "image",
    current: side("current", { images: images("current") }),
    proposed: side("proposed", { images: images("proposed") }),
    question: "q-web-90",
  },
  {
    id: "home-live",
    title: "Home page, live preview",
    kind: "html",
    current: side("current", { src: "compare/current.html" }),
    proposed: side("proposed", { src: "compare/proposed.html" }),
    question: "q-web-91",
  },
  {
    id: "gift-note",
    title: "Gift note under the basket",
    kind: "text",
    current: null,
    proposed: side("proposed", { text: "Add a handwritten note at no cost." }),
  },
];

export const questions = [
  {
    id: "q-web-90",
    item: "WEB-90",
    askedBy: "ari",
    prompt: "Which hero should ship?",
    options: [
      { id: "A", label: "Keep the current one" },
      { id: "B", label: "Ship the proposed one" },
    ],
  },
  {
    id: "q-web-91",
    item: "WEB-90",
    askedBy: "ari",
    prompt: "Is the new page layout approved?",
    options: [
      { id: "yes", label: "Approve it" },
      { id: "no", label: "Send it back" },
    ],
  },
];

export const item = {
  id: "WEB-90",
  kind: "decision",
  title: "Approve the new shop home page",
  status: "todo",
  sprint: "s-2026-12",
  lane: "web",
  question: "q-web-90",
  comparisons,
};
