"use client";

import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import { PostgreSQL, sql } from "@codemirror/lang-sql";
import {
  bracketMatching,
  HighlightStyle,
  syntaxHighlighting,
} from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import {
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { useEffect, useRef } from "react";

const paperLedgerHighlight = HighlightStyle.define([
  { tag: tags.keyword, color: "#1d4ed8", fontWeight: "600" },
  { tag: [tags.string, tags.special(tags.string)], color: "#0f766e" },
  { tag: [tags.number, tags.bool, tags.null], color: "#b45309" },
  { tag: tags.comment, color: "#6c767c", fontStyle: "italic" },
  {
    tag: [tags.function(tags.variableName), tags.standard(tags.name)],
    color: "#132a2e",
    fontWeight: "600",
  },
  { tag: tags.operator, color: "#525b60" },
  { tag: tags.punctuation, color: "#525b60" },
]);

export interface SqlEditorProps {
  value: string;
  onChange?: (next: string) => void;
  onRun?: () => void;
  readOnly?: boolean;
  schema?: Record<string, string[]>;
  minHeight?: string;
  ariaLabel?: string;
}

export function SqlEditor({
  value,
  onChange,
  onRun,
  readOnly = false,
  schema,
  minHeight = "180px",
  ariaLabel = "Trình soạn thảo SQL chỉ đọc",
}: SqlEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const onRunRef = useRef(onRun);
  const initialValueRef = useRef(value);
  const schemaRef = useRef(schema);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    onRunRef.current = onRun;
  }, [onRun]);

  useEffect(() => {
    const parent = containerRef.current;
    if (!parent) return;

    const theme = EditorView.theme({
      "&": {
        backgroundColor: "var(--bg-surface)",
        color: "var(--ink-primary)",
        fontSize: "13px",
        fontFamily: "var(--font-mono)",
        borderRadius: "6px",
        border: "1px solid var(--border-hairline)",
        minHeight,
      },
      "&.cm-focused": {
        outline: "2px solid var(--status-verified)",
        outlineOffset: "0px",
      },
      ".cm-scroller": {
        fontFamily: "var(--font-mono)",
        lineHeight: "1.6",
        minHeight,
        overflow: "auto",
      },
      ".cm-content": {
        padding: "12px 10px",
        caretColor: "var(--ink-primary)",
      },
      ".cm-gutters": {
        backgroundColor: "var(--bg-recessed)",
        color: "var(--ink-muted)",
        borderRight: "1px solid var(--border-hairline)",
        borderTopLeftRadius: "6px",
        borderBottomLeftRadius: "6px",
        minWidth: "2.4rem",
      },
      ".cm-lineNumbers .cm-gutterElement": {
        padding: "0 8px 0 6px",
      },
      ".cm-activeLine": {
        backgroundColor: "rgb(240 239 234 / 0.45)",
      },
      ".cm-activeLineGutter": {
        backgroundColor: "rgb(221 220 214 / 0.5)",
      },
      ".cm-selectionBackground, ::selection": {
        backgroundColor: "#bfdbfe !important",
      },
    });

    const extensions = [
      lineNumbers(),
      highlightActiveLineGutter(),
      highlightActiveLine(),
      history(),
      bracketMatching(),
      sql({
        dialect: PostgreSQL,
        schema: schemaRef.current,
        upperCaseKeywords: true,
      }),
      syntaxHighlighting(paperLedgerHighlight),
      theme,
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({ "aria-label": ariaLabel }),
      EditorState.readOnly.of(readOnly),
      EditorView.editable.of(!readOnly),
      keymap.of([
        {
          key: "Mod-Enter",
          run: () => {
            if (onRunRef.current) {
              onRunRef.current();
              return true;
            }
            return false;
          },
        },
        indentWithTab,
        ...defaultKeymap,
        ...historyKeymap,
      ]),
      EditorView.updateListener.of((update) => {
        if (update.docChanged && onChangeRef.current) {
          onChangeRef.current(update.state.doc.toString());
        }
      }),
    ];

    const state = EditorState.create({
      doc: initialValueRef.current,
      extensions,
    });
    const view = new EditorView({ state, parent });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [ariaLabel, minHeight, readOnly]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (value !== current) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
      });
    }
  }, [value]);

  return <div ref={containerRef} className="w-full" />;
}
