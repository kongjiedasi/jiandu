import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNodeViewProps } from "@tiptap/react";
import { NodeViewWrapper, NodeViewContent } from "@tiptap/react";
import {
  getLanguageLabel,
  detectLanguage,
  fuzzyMatchLanguages,
} from "./codeBlockLanguages";

function CopyIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{
        transition: "transform 0.15s ease",
        transform: open ? "rotate(180deg)" : "rotate(0deg)",
      }}
    >
      <polyline points="6 9 12 15 18 9" />
    </svg>
  );
}

export default function CodeBlockView({
  node,
  updateAttributes,
}: ReactNodeViewProps) {
  const language = (node.attrs.language as string) || null;
  const codeText = node.textContent;
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const [langSearch, setLangSearch] = useState("");
  const [dropdownDirection, setDropdownDirection] = useState<"down" | "up">("down");
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">(
    "idle"
  );
  const langMenuRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const langSearchRef = useRef<HTMLInputElement>(null);
  const lineNumbersRef = useRef<HTMLDivElement>(null);
  const contentWrapperRef = useRef<HTMLDivElement>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const autoDetectDoneRef = useRef(false);

  const lineCount = useMemo(() => {
    if (!codeText) return 1;
    return codeText.split("\n").length;
  }, [codeText]);

  const filteredLanguages = useMemo(
    () => fuzzyMatchLanguages(langSearch),
    [langSearch]
  );

  useEffect(() => {
    if (!language && codeText.trim()) {
      if (!autoDetectDoneRef.current) {
        autoDetectDoneRef.current = true;
        const detected = detectLanguage(codeText);
        if (detected) {
          updateAttributes({ language: detected.language });
        } else {
          updateAttributes({ language: "plaintext" });
        }
      }
    } else if (language) {
      autoDetectDoneRef.current = false;
    }
  }, [codeText, language, updateAttributes]);

  useEffect(() => {
    if (langMenuOpen && langSearchRef.current) {
      langSearchRef.current.focus();
    }
  }, [langMenuOpen]);

  useLayoutEffect(() => {
    if (!langMenuOpen || !langMenuRef.current) return;
    const rect = langMenuRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const dropdownHeight = 290;
    if (spaceBelow < dropdownHeight && rect.top > dropdownHeight) {
      setDropdownDirection("up");
    } else {
      setDropdownDirection("down");
    }
  }, [langMenuOpen]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (
        langMenuRef.current &&
        !langMenuRef.current.contains(e.target as Node)
      ) {
        setLangMenuOpen(false);
        setLangSearch("");
      }
    }
    if (langMenuOpen) {
      document.addEventListener("mousedown", handleClickOutside);
      return () => document.removeEventListener("mousedown", handleClickOutside);
    }
  }, [langMenuOpen]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleScroll = useCallback(() => {
    if (contentWrapperRef.current && lineNumbersRef.current) {
      lineNumbersRef.current.scrollTop =
        contentWrapperRef.current.scrollTop;
    }
  }, []);

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(codeText);
      setCopyState("copied");
    } catch {
      try {
        const textarea = document.createElement("textarea");
        textarea.value = codeText;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand("copy");
        document.body.removeChild(textarea);
        setCopyState("copied");
      } catch {
        setCopyState("error");
      }
    }
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopyState("idle"), 2000);
  }, [codeText]);

  const handleLanguageSelect = useCallback(
    (value: string) => {
      updateAttributes({ language: value });
      setLangMenuOpen(false);
      setLangSearch("");
    },
    [updateAttributes]
  );

  const handleAutoDetect = useCallback(() => {
    const detected = detectLanguage(codeText);
    if (detected) {
      updateAttributes({ language: detected.language });
    } else {
      updateAttributes({ language: "plaintext" });
    }
    setLangMenuOpen(false);
    setLangSearch("");
  }, [codeText, updateAttributes]);

  return (
    <NodeViewWrapper as="div" className="code-block-wrapper">
      <div className="code-block-container">
        <div
          className="code-block-header"
          contentEditable={false}
        >
          <div className="code-block-lang-selector" ref={langMenuRef}>
            <button
              type="button"
              className="code-block-lang-button"
              onClick={() => setLangMenuOpen(!langMenuOpen)}
              title="选择语言"
            >
              <span>{getLanguageLabel(language)}</span>
              <ChevronIcon open={langMenuOpen} />
            </button>
            {langMenuOpen && (
              <div className={`code-block-lang-dropdown ${dropdownDirection === "up" ? "dropdown-up" : ""}`} ref={dropdownRef}>
                <div className="code-block-lang-search">
                  <input
                    ref={langSearchRef}
                    type="text"
                    value={langSearch}
                    onChange={(e) => setLangSearch(e.target.value)}
                    placeholder="搜索语言..."
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        setLangMenuOpen(false);
                        setLangSearch("");
                      }
                    }}
                  />
                </div>
                <div className="code-block-lang-list">
                  <button
                    type="button"
                    className="code-block-lang-item code-block-lang-auto"
                    onClick={handleAutoDetect}
                  >
                    🔍 自动检测
                  </button>
                  {filteredLanguages.map((lang) => (
                    <button
                      key={lang.value}
                      type="button"
                      className={`code-block-lang-item ${
                        (language || "plaintext") === lang.value
                          ? "active"
                          : ""
                      }`}
                      onClick={() => handleLanguageSelect(lang.value)}
                    >
                      {lang.label}
                    </button>
                  ))}
                  {filteredLanguages.length === 0 && (
                    <div className="code-block-lang-empty">
                      无匹配语言
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="code-block-actions">
            <button
              type="button"
              className={`code-block-copy-button ${
                copyState === "copied"
                  ? "copied"
                  : copyState === "error"
                    ? "error"
                    : ""
              }`}
              onClick={handleCopy}
              title={
                copyState === "copied"
                  ? "已复制"
                  : copyState === "error"
                    ? "复制失败"
                    : "复制代码"
              }
            >
              {copyState === "copied" ? <CheckIcon /> : <CopyIcon />}
              <span className="code-block-copy-text">
                {copyState === "copied"
                  ? "已复制"
                  : copyState === "error"
                    ? "失败"
                    : "复制"}
              </span>
            </button>
          </div>
        </div>

        <div className="code-block-body">
          <div
            className="code-block-line-numbers"
            ref={lineNumbersRef}
            contentEditable={false}
            aria-hidden="true"
          >
            {Array.from({ length: lineCount }, (_, i) => (
              <div key={i} className="code-block-line-number">
                {i + 1}
              </div>
            ))}
          </div>
          <div
            className="code-block-content-wrapper"
            ref={contentWrapperRef}
            onScroll={handleScroll}
          >
            <NodeViewContent
              as="div"
              className={`code-block-content${language ? ` language-${language}` : ""}`}
              style={{ whiteSpace: "pre" }}
            />
          </div>
        </div>
      </div>
    </NodeViewWrapper>
  );
}
