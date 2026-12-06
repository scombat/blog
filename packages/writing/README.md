# @blog/writing

Writing checks of the published prose: spelling (cspell), house style (Vale) and a grammar report
(LanguageTool). How to use them while writing: [`docs/authoring.md`](../../docs/authoring.md#writing-checks).

| Check    | Tool         | Configuration                           | Session (lot 4) | Commit (Lefthook) | CI                   |
| -------- | ------------ | --------------------------------------- | --------------- | ----------------- | -------------------- |
| Spelling | cspell       | `cspell.config.yaml`, `dictionary/`     | Warning         | Blocks            | Blocks               |
| Style    | Vale         | `.vale.ini`, `vale/styles/`             | Warning         | Errors block      | Errors block         |
| Grammar  | LanguageTool | `src/languagetool.mjs`, `languagetool/` | Not run         | Not run           | Report, never blocks |

The configurations sit at the repo root (`.vale.ini`, `cspell.config.yaml`) so that editor
extensions find them. Every check reads `apps/site/src/content/<format>/<fr|en>/*.md(x)` only.

## Layout

| Path                            | Content                                                                 |
| ------------------------------- | ----------------------------------------------------------------------- |
| `bin/`                          | The `pnpm` tasks: `check:spelling`, `check:style`, `check:grammar`, ... |
| `vale/styles/House/`            | House rules of the French prose, written by hand                        |
| `vale/styles/Glossary/`         | French rules generated from the glossary (`ProductCase` also for EN)    |
| `vale/styles/GlossaryEN/`       | English spelling rules generated from the glossary                      |
| `dictionary/glossary-words.txt` | Words of the glossary accepted by cspell (generated)                    |
| `dictionary/project-words.txt`  | Other words of the project, added by hand                               |
| `languagetool/pom.xml`          | LanguageTool server version (official artifacts, Maven Central)         |
| `test/fixtures/`                | Examples each rule must flag, or leave alone                            |

## House rules

The sixteen rules of the editorial line (decision 6 of the writing method). Code, inline code,
URLs and math are never read.

| #   | Rule                                   | Vale check                                | Level          |
| --- | -------------------------------------- | ----------------------------------------- | -------------- |
| 1   | No "tu" for the reader                 | `House.Tutoiement`                        | error          |
| 2   | "Vous" to justify                      | `House.Vouvoiement`                       | warning        |
| 3   | Product case                           | `Glossary.ProductCase`                    | error          |
| 4   | Glossary terms                         | `Glossary.Terms`, `.TermsError`, `.Verbs` | glossary level |
| 5   | Filler phrases                         | `House.Filler`                            | error          |
| 6   | Promotional vocabulary                 | `House.Promotional`                       | warning        |
| 7   | Adverbs that play down difficulty      | `House.Minimizers`                        | warning        |
| 8   | Vague time references                  | `House.VagueTime`                         | warning        |
| 9   | Non-descriptive link text              | `House.LinkText`                          | error          |
| 10  | Word typed twice                       | `House.Repetition`                        | error          |
| 11  | Sentence over 35 words                 | `House.SentenceLength`                    | warning        |
| 12  | Straight quotes in prose               | `House.StraightQuotes`                    | warning        |
| 13  | Missing space before `; : ! ?`         | `House.SpaceBeforePunctuation`            | warning        |
| 14  | Unaccented capital                     | `House.AccentedCapitals`                  | warning        |
| 15  | Number glued to its unit, English unit | `House.Units`                             | warning        |
| 16  | Em dashes in series                    | `House.Dashes`                            | warning        |

English prose gets only `GlossaryEN.Spelling` (American and technical spellings, error) and
`Glossary.ProductCase`.

## Generated from the glossary

`pnpm writing:generate` rebuilds `vale/styles/Glossary/`, `vale/styles/GlossaryEN/` and
`dictionary/glossary-words.txt` from `packages/glossary/data`. Never edit them by hand: the
tests fail when they differ from the glossary.

- `terminology.yaml`: each `rejected` variant becomes a suggestion of the French term, at the
  entry's level (`warning` → `Glossary.Terms`, `error` → `Glossary.TermsError`, `reference` →
  nothing). A verb replaced by a verb (`crypter` → `chiffrer`) is flagged in all its forms.
- Contextual terms (`contextual-terms.yaml`) never generate a rule, and a rejected word inside a
  kept phrase is left alone (`request` is flagged, `pull request` is not).
- `verbs.yaml`: every conjugated form, except the forms that are kept terms (`merge`, `rebase`)
  and the infinitive of a homonym verb (`logger`).
- `products.yaml` (`misspellings`): wrong spellings, outside domains and paths (`github.com`).
- `spelling.yaml`: American and technical spellings, for the English prose.
- `anglicisms.yaml` (`avoid`) generates no rule: those renderings are legitimate out of context.
- Spelling words: every name, term, rejected variant, acronym, tag and verb form of the
  glossary. Vale reports the rejected variants with their level; cspell must not turn a
  glossary warning into a blocking error.

## Changing a rule

1. Edit the rule in `vale/styles/House/` (or the glossary, then `pnpm writing:generate`).
2. Add an example to `test/fixtures/vale/articles/<lang>/*.md`: a line that must be flagged ends
   with `<!-- expect: House.Rule -->`; every other line must stay silent.
3. `pnpm --filter @blog/writing test` (needs Vale, pinned in `.mise.toml`).
4. Open a PR: a house rule is an editorial decision, approved by Steve.

## Grammar report

`pnpm check:grammar` sends the prose of each file to a LanguageTool server as annotated text
(frontmatter, code, URLs and math are markup), so the findings point at source lines. Spelling,
typography and style categories are left to cspell and Vale, and so is the French no-break
space rule (the site sets those spaces). The public LanguageTool API is not used: its terms
forbid automated requests.

`pnpm languagetool:start` builds the server from the official artifacts on Maven Central
(`languagetool/pom.xml`, kept up to date by Renovate) and starts it on port 8081; it needs
Java 17+ and Maven (the GitHub runners have both). `LANGUAGETOOL_URL` points
`check:grammar` at another server.
