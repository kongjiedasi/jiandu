import { createLowlight } from "lowlight";
import type { Root } from "hast";
import bash from "highlight.js/lib/languages/bash";
import c from "highlight.js/lib/languages/c";
import cpp from "highlight.js/lib/languages/cpp";
import csharp from "highlight.js/lib/languages/csharp";
import css from "highlight.js/lib/languages/css";
import dart from "highlight.js/lib/languages/dart";
import diff from "highlight.js/lib/languages/diff";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import go from "highlight.js/lib/languages/go";
import graphql from "highlight.js/lib/languages/graphql";
import java from "highlight.js/lib/languages/java";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import kotlin from "highlight.js/lib/languages/kotlin";
import less from "highlight.js/lib/languages/less";
import lua from "highlight.js/lib/languages/lua";
import makefile from "highlight.js/lib/languages/makefile";
import markdown from "highlight.js/lib/languages/markdown";
import objectivec from "highlight.js/lib/languages/objectivec";
import perl from "highlight.js/lib/languages/perl";
import php from "highlight.js/lib/languages/php";
import python from "highlight.js/lib/languages/python";
import r from "highlight.js/lib/languages/r";
import ruby from "highlight.js/lib/languages/ruby";
import rust from "highlight.js/lib/languages/rust";
import scss from "highlight.js/lib/languages/scss";
import sql from "highlight.js/lib/languages/sql";
import swift from "highlight.js/lib/languages/swift";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";

const lowlight = createLowlight({
  bash,
  c,
  cpp,
  csharp,
  css,
  dart,
  diff,
  dockerfile,
  go,
  graphql,
  java,
  javascript,
  json,
  kotlin,
  less,
  lua,
  makefile,
  markdown,
  objectivec,
  perl,
  php,
  python,
  r,
  ruby,
  rust,
  scss,
  sql,
  swift,
  typescript,
  xml,
  yaml,
});

export interface LanguageOption {
  value: string;
  label: string;
  aliases: string[];
}

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  { value: "plaintext", label: "纯文本", aliases: ["text", "txt", "pure"] },
  { value: "bash", label: "Bash", aliases: ["sh", "shell", "zsh"] },
  { value: "c", label: "C", aliases: [] },
  { value: "cpp", label: "C++", aliases: ["cplusplus", "cc"] },
  { value: "csharp", label: "C#", aliases: ["cs", "csharp"] },
  { value: "css", label: "CSS", aliases: [] },
  { value: "dart", label: "Dart", aliases: [] },
  { value: "diff", label: "Diff", aliases: ["patch"] },
  { value: "dockerfile", label: "Dockerfile", aliases: ["docker"] },
  { value: "go", label: "Go", aliases: ["golang"] },
  { value: "graphql", label: "GraphQL", aliases: ["gql"] },
  { value: "java", label: "Java", aliases: [] },
  { value: "javascript", label: "JavaScript", aliases: ["js", "ecmascript"] },
  { value: "json", label: "JSON", aliases: [] },
  { value: "kotlin", label: "Kotlin", aliases: ["kt"] },
  { value: "less", label: "Less", aliases: [] },
  { value: "lua", label: "Lua", aliases: [] },
  { value: "makefile", label: "Makefile", aliases: ["make", "mk"] },
  { value: "markdown", label: "Markdown", aliases: ["md"] },
  { value: "objectivec", label: "Objective-C", aliases: ["objc", "obj-c"] },
  { value: "perl", label: "Perl", aliases: [] },
  { value: "php", label: "PHP", aliases: [] },
  { value: "python", label: "Python", aliases: ["py"] },
  { value: "r", label: "R", aliases: [] },
  { value: "ruby", label: "Ruby", aliases: ["rb"] },
  { value: "rust", label: "Rust", aliases: ["rs"] },
  { value: "scss", label: "SCSS", aliases: ["sass"] },
  { value: "sql", label: "SQL", aliases: [] },
  { value: "swift", label: "Swift", aliases: [] },
  { value: "typescript", label: "TypeScript", aliases: ["ts"] },
  { value: "xml", label: "XML", aliases: ["html", "xhtml", "svg"] },
  { value: "yaml", label: "YAML", aliases: ["yml"] },
].sort((a, b) => a.label.localeCompare(b.label));

export function getLanguageLabel(value: string | null): string {
  if (!value) return "纯文本";
  const lang = SUPPORTED_LANGUAGES.find((l) => l.value === value);
  return lang ? lang.label : value;
}

export function highlightCode(
  language: string,
  code: string
): Root | null {
  try {
    if (!lowlight.registered(language)) return null;
    return lowlight.highlight(language, code);
  } catch {
    return null;
  }
}

export function detectLanguage(
  code: string
): { language: string; relevance: number } | null {
  if (!code.trim()) return null;
  try {
    const result = lowlight.highlightAuto(code);
    const language = result.data?.language;
    const relevance = result.data?.relevance ?? 0;
    if (language && relevance >= 2) {
      return { language, relevance };
    }
    return null;
  } catch {
    return null;
  }
}

interface HighlightRange {
  from: number;
  to: number;
  classes: string[];
}

export function hastToRanges(root: Root): HighlightRange[] {
  const ranges: HighlightRange[] = [];

  function traverse(node: unknown, pos: number): number {
    const n = node as Record<string, unknown>;

    if (n.type === "text" && typeof n.value === "string") {
      return pos + n.value.length;
    }

    if (n.type === "element") {
      const start = pos;
      const rawClasses = (n.properties as Record<string, unknown>)?.className;
      const classes = Array.isArray(rawClasses)
        ? rawClasses.map(String)
        : rawClasses != null
          ? [String(rawClasses)]
          : [];
      const children = (n.children as unknown[]) || [];

      let currentPos = pos;
      for (const child of children) {
        currentPos = traverse(child, currentPos);
      }

      if (classes.length > 0 && currentPos > start) {
        ranges.push({ from: start, to: currentPos, classes });
      }

      return currentPos;
    }

    if (n.type === "root") {
      const children = (n.children as unknown[]) || [];
      let currentPos = pos;
      for (const child of children) {
        currentPos = traverse(child, currentPos);
      }
      return currentPos;
    }

    return pos;
  }

  traverse(root, 0);

  ranges.sort((a, b) => {
    if (a.from !== b.from) return a.from - b.from;
    return b.to - a.to;
  });

  return ranges;
}

export function fuzzyMatchLanguages(query: string): LanguageOption[] {
  if (!query.trim()) return SUPPORTED_LANGUAGES;
  const q = query.toLowerCase().trim();
  return SUPPORTED_LANGUAGES.filter((lang) => {
    if (lang.value.toLowerCase().includes(q)) return true;
    if (lang.label.toLowerCase().includes(q)) return true;
    if (lang.aliases.some((a) => a.toLowerCase().startsWith(q))) return true;
    return false;
  });
}
