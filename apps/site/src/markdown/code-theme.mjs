// Code theme: Catppuccin (latte for light, mocha for dark), adjusted for the site.
// Validated by Steve on 2026-12-05 (see docs/design.md, "Code").
//
// Adjustments on top of the upstream themes:
// - functions use the site accent (violet);
// - HCL attribute names get their own colour (lavender), through a grammar injection;
// - GLSL directives (mauve) and globals (flamingo) get colours, through a grammar injection.
import catppuccinLatte from "@shikijs/themes/catppuccin-latte";
import catppuccinMocha from "@shikijs/themes/catppuccin-mocha";
import hcl from "@shikijs/langs/hcl";
import glsl from "@shikijs/langs/glsl";

/** Colours added on top of each upstream theme. */
export const themeAdjustments = {
  light: {
    attr: "#7287FD",
    directive: "#8839EF",
    global: "#DD7878",
    fn: "#7C3AED",
  },
  dark: {
    attr: "#B4BEFE",
    directive: "#CBA6F7",
    global: "#F2CDCD",
    fn: "#A78BFA",
  },
};

/** Code block backgrounds, shared with the site CSS (--code-bg). */
export const codeBackgrounds = { light: "#F1F1EF", dark: "#1B1B1B" };

function adjust(theme, name, c, background) {
  const t = structuredClone(theme);
  t.name = name;
  t.colors = { ...t.colors, "editor.background": background };
  t.tokenColors = [
    ...t.tokenColors,
    {
      scope: ["variable.other.property.hcl"],
      settings: { foreground: c.attr },
    },
    {
      scope: ["keyword.control.directive.glsl"],
      settings: { foreground: c.directive },
    },
    {
      scope: ["variable.other.global.glsl", "support.variable.builtin.glsl"],
      settings: { foreground: c.global },
    },
    {
      scope: ["entity.name.function", "support.function"],
      settings: { foreground: c.fn },
    },
  ];
  return t;
}

export const lightTheme = adjust(
  catppuccinLatte,
  "site-light",
  themeAdjustments.light,
  codeBackgrounds.light,
);
export const darkTheme = adjust(
  catppuccinMocha,
  "site-dark",
  themeAdjustments.dark,
  codeBackgrounds.dark,
);

/** Colours HCL attribute names (`name = value`) inside blocks. */
const hclAttributes = {
  name: "hcl-attributes",
  scopeName: "inject.hcl-attributes",
  injectionSelector: "L:meta.block.hcl -string -comment",
  injectTo: ["source.hcl"],
  patterns: [
    {
      match: "(?:^|(?<=\\{))\\s*([A-Za-z_][\\w-]*)\\s*(?==(?!=))",
      captures: { 1: { name: "variable.other.property.hcl" } },
    },
  ],
};

/** Colours GLSL preprocessor directives, global declarations and gl_* built-ins. */
const glslExtras = {
  name: "glsl-extras",
  scopeName: "inject.glsl-extras",
  injectionSelector: "L:source.glsl -comment -string",
  injectTo: ["source.glsl"],
  patterns: [
    {
      match:
        "^\\s*(#\\s*(?:version|extension|define|undef|if|ifdef|ifndef|else|elif|endif|pragma|include|line|error))\\b",
      captures: { 1: { name: "keyword.control.directive.glsl" } },
    },
    {
      match:
        "\\b(uniform|in|out|inout|varying|attribute|const)\\s+(\\w+)\\s+(\\w+)",
      captures: {
        1: { name: "storage.modifier.glsl" },
        2: { name: "storage.type.glsl" },
        3: { name: "variable.other.global.glsl" },
      },
    },
    { match: "\\bgl_\\w+\\b", name: "support.variable.builtin.glsl" },
  ],
};

/** Grammars that must be loaded together with their injections. */
export const extraLanguages = [...hcl, ...glsl, hclAttributes, glslExtras];

/**
 * Languages loaded up front: every language of Steve's ~/work inventory (framing doc v2),
 * plus the usual web and config formats. Unknown languages fail the build (see rehype-code).
 */
export const languages = [
  "bash",
  "shellscript",
  "console",
  "rust",
  "python",
  "perl",
  "haskell",
  "go",
  "c",
  "cpp",
  "java",
  "kotlin",
  "javascript",
  "typescript",
  "tsx",
  "jsx",
  "astro",
  "html",
  "css",
  "json",
  "jsonc",
  "yaml",
  "toml",
  "ini",
  "xml",
  "markdown",
  "mdx",
  "sql",
  "dockerfile",
  "make",
  "nix",
  "lua",
  "ruby",
  "php",
  "powershell",
  "diff",
  "regex",
  "graphql",
  "proto",
  "wgsl",
];

/** Aliases for languages that Shiki does not ship (framing doc v2: Helm and Ansible). */
export const languageAliases = {
  terraform: "hcl",
  tf: "hcl",
  ansible: "yaml",
  helm: "yaml",
  sh: "bash",
  shell: "bash",
  zsh: "bash",
  cuda: "cpp",
  frag: "glsl",
  vert: "glsl",
};
