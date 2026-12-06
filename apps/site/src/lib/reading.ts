// Reading time in minutes, rounded up, at least 1. Code blocks count less than prose.
const WORDS_PER_MINUTE = 220;

export function readingMinutes(markdown: string): number {
  const withoutCode = markdown.replace(/```[\s\S]*?```/g, (block) =>
    // A code block is skimmed: count a third of its words.
    " x".repeat(Math.ceil(block.split(/\s+/).length / 3)),
  );
  const words = withoutCode
    .replace(/<[^>]+>/g, " ")
    .replace(/[#>*_`~[\]()!-]/g, " ")
    .split(/\s+/)
    .filter(Boolean).length;
  return Math.max(1, Math.ceil(words / WORDS_PER_MINUTE));
}
