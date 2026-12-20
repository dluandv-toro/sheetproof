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
  { tag: tags.keyword, color: "var(--cm-keyword)", fontWeight: "600" },
  {
    tag: [tags.string, tags.special(tags.string)],
    color: "var(--cm-string)",
  },
  { tag: [tags.number, tags.bool, tags.null], color: "var(--cm-number)" },
  { tag: tags.comment, color: "var(--cm-comment)", fontStyle: "italic" },
  {
    tag: [tags.function(tags.variableName), tags.standard(tags.name)],
    color: "var(--cm-fn)",
    fontWeight: "600",
  },
  { tag: tags.operator, color: "var(--cm-operator)" },
  { tag: tags.punctuation, color: "var(--cm-operator)" },
]);

export interface SqlEditorProps {
  value: string;
  onChange?: (next: string) => void;
  onRun?: () => void;
  readOnly?: boolean;
  borderless?: boolean;
  schema?: Record<string, string[]>;
  insertRequest?: { id: number; text: string } | null;
  minHeight?: string;
  ariaLabel?: string;
}

export function SqlEditor({
  value,
  onChange,
  onRun,
  readOnly = false,
  borderless = false,
  schema,
  insertRequest = null,
  minHeight = "200px",
  ariaLabel = "Trình soạn thảo SQL chỉ đọc",
}: SqlEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const onRunRef = useRef(onRun);
  const initialValueRef = useRef(value);
  const schemaRef = useRef(schema);
  const lastInsertIdRef = useRef<number | null>(null);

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
        borderRadius: borderless ? "0" : "6px",
        border: borderless ? "none" : "1px solid var(--border-hairline)",
        minHeight,
      },
      "&.cm-focused": {
        outline: borderless ? "none" : "2px solid var(--status-verified)",
        outlineOffset: "0px",
      },
      ".cm-scroller": {
        fontFamily: "var(--font-mono)",
        lineHeight: "1.65",
        minHeight,
        overflow: "auto",
      },
      ".cm-content": {
        padding: "14px 12px",
        caretColor: "var(--ink-primary)",
      },
      ".cm-gutters": {
        backgroundColor: borderless
          ? "var(--bg-surface-subtle)"
          : "var(--bg-recessed)",
        color: "var(--cm-gutter-text)",
        borderRight: "1px solid var(--border-subtle)",
        borderTopLeftRadius: borderless ? "0" : "6px",
        borderBottomLeftRadius: borderless ? "0" : "6px",
        minWidth: "2.5rem",
      },
      ".cm-lineNumbers .cm-gutterElement": {
        padding: "0 10px 0 8px",
        fontSize: "11px",
      },
      ".cm-activeLine": {
        backgroundColor: "var(--cm-active-line)",
      },
      ".cm-activeLineGutter": {
        backgroundColor: "var(--cm-active-gutter)",
        color: "var(--ink-primary)",
      },
      ".cm-selectionBackground, ::selection": {
        backgroundColor: "var(--cm-selection) !important",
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
  }, [ariaLabel, borderless, minHeight, readOnly]);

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

  useEffect(() => {
    const view = viewRef.current;
    if (!view || !insertRequest) return;
    if (lastInsertIdRef.current === insertRequest.id) return;
    lastInsertIdRef.current = insertRequest.id;
    const { from, to } = view.state.selection.main;
    view.dispatch({
      changes: { from, to, insert: insertRequest.text },
      selection: { anchor: from + insertRequest.text.length },
      userEvent: "input.paste",
    });
    view.focus();
  }, [insertRequest]);

  return <div ref={containerRef} className="w-full" />;
}
