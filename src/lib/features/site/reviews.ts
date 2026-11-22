// What customers said, restored from the previous site's home page. The words are theirs, so they
// stay in English on every locale (the page marks them `lang="en"`); only the heading around them
// is translated.
export interface SiteReview {
  quote: string;
  name: string;
  role: string;
  company: string;
}

export const SITE_REVIEWS: readonly SiteReview[] = [
  {
    quote:
      "We had three schema incidents in one month before Calyphant. Since switching, zero. The migration history alone is worth the price.",
    name: "Adaeze O.",
    role: "Engineering Lead",
    company: "Fintrac",
  },
  {
    quote:
      "I described a complex join to the AI assistant and it wrote it perfectly. I didn't even need to check it. That's never happened before.",
    name: "Kelechi M.",
    role: "Backend Developer",
    company: "Wovestack",
  },
  {
    quote:
      "Our non-technical ops team can now pull their own reports without asking engineering. That alone freed up 6 hours a week for me.",
    name: "Temi A.",
    role: "CTO",
    company: "Payvise",
  },
];

/** "Adaeze O." becomes "AO". */
export const initials = (name: string): string =>
  name
    .split(/\s+/)
    .map((part) => part[0] ?? "")
    .join("")
    .toUpperCase();
