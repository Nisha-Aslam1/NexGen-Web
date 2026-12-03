import React, { useEffect, useRef, useState } from 'react';
import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  List,
  ListOrdered,
  Quote,
  Heading2,
  Heading3,
  Pilcrow,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Link2,
  Unlink,
  Undo2,
  Redo2,
  RemoveFormatting,
  MousePointerClick,
  Check,
  X
} from 'lucide-react';
import {
  plainTextToRichHtml,
  sanitizeRichHtmlClient,
  sanitizeSafeUrl,
  stripRichTextToPlain
} from '../../lib/richText.ts';

export interface RichTextVariable {
  token: string;
  label: string;
}

export interface RichTextButtonPreset {
  label: string;
  url?: string;
  style?: 'primary' | 'gold' | 'outline';
}

interface RichTextEditorProps {
  value: string;
  onChange: (htmlValue: string) => void;
  placeholder?: string;
  minHeightClass?: string;
  variables?: RichTextVariable[];
  buttonPresets?: RichTextButtonPreset[];
}

export const RichTextEditor: React.FC<RichTextEditorProps> = ({
  value,
  onChange,
  placeholder = 'Write event agenda, highlights, speakers, and key details...',
  minHeightClass = 'min-h-[170px]',
  variables,
  buttonPresets
}) => {
  const editorRef = useRef<HTMLDivElement>(null);
  const savedSelectionRef = useRef<Range | null>(null);
  const lastEmittedRef = useRef<string>('');
  const [isFocused, setIsFocused] = useState(false);
  const [showLinkInput, setShowLinkInput] = useState(false);
  const [linkUrl, setLinkUrl] = useState('https://');
  const [linkError, setLinkError] = useState<string | null>(null);
  const [showButtonInput, setShowButtonInput] = useState(false);
  const [btnLabel, setBtnLabel] = useState('Apply Now');
  const [btnUrl, setBtnUrl] = useState('https://');
  const [btnStyle, setBtnStyle] = useState<'primary' | 'gold' | 'outline'>('primary');
  const [btnError, setBtnError] = useState<string | null>(null);
  const [activeFormats, setActiveFormats] = useState<{
    bold: boolean;
    italic: boolean;
    underline: boolean;
    strike: boolean;
    ul: boolean;
    ol: boolean;
    block: string;
  }>({
    bold: false,
    italic: false,
    underline: false,
    strike: false,
    ul: false,
    ol: false,
    block: 'p'
  });

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    if (value === lastEmittedRef.current) return;
    const html = plainTextToRichHtml(value);
    if (editor.innerHTML !== html) {
      editor.innerHTML = html;
    }
    lastEmittedRef.current = value;
  }, [value]);

  const refreshActiveStates = () => {
    try {
      const blockRaw = String(document.queryCommandValue('formatBlock') || 'p')
        .replace(/[<>]/g, '')
        .toLowerCase();
      setActiveFormats({
        bold: document.queryCommandState('bold'),
        italic: document.queryCommandState('italic'),
        underline: document.queryCommandState('underline'),
        strike: document.queryCommandState('strikeThrough'),
        ul: document.queryCommandState('insertUnorderedList'),
        ol: document.queryCommandState('insertOrderedList'),
        block: blockRaw || 'p'
      });
    } catch {
      // ignore unsupported browser state queries
    }
  };

  const saveSelection = () => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (editorRef.current?.contains(range.commonAncestorContainer)) {
      savedSelectionRef.current = range.cloneRange();
    }
  };

  const restoreSelection = () => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();
    const sel = window.getSelection();
    if (sel && savedSelectionRef.current) {
      sel.removeAllRanges();
      sel.addRange(savedSelectionRef.current);
    }
  };

  const emitChange = () => {
    const editor = editorRef.current;
    if (!editor) return;
    const raw = editor.innerHTML;
    const cleaned = sanitizeRichHtmlClient(raw);
    lastEmittedRef.current = cleaned;
    onChange(cleaned);
    refreshActiveStates();
  };

  const execFormat = (command: string, commandVal?: string) => {
    restoreSelection();
    try {
      document.execCommand(command, false, commandVal);
    } catch {
      // ignore
    }
    saveSelection();
    emitChange();
  };

  const insertVariableToken = (token: string) => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();
    const sel = window.getSelection();
    if (sel && savedSelectionRef.current) {
      sel.removeAllRanges();
      sel.addRange(savedSelectionRef.current);
    } else if (sel) {
      const range = document.createRange();
      range.selectNodeContents(editor);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
    }
    try {
      const inserted = document.execCommand('insertText', false, token);
      if (!inserted && sel && sel.rangeCount > 0) {
        const range = sel.getRangeAt(0);
        range.deleteContents();
        const node = document.createTextNode(token);
        range.insertNode(node);
        range.setStartAfter(node);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
      }
    } catch {
      if (sel && sel.rangeCount > 0) {
        const range = sel.getRangeAt(0);
        range.deleteContents();
        const node = document.createTextNode(token);
        range.insertNode(node);
        range.setStartAfter(node);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
      }
    }
    saveSelection();
    emitChange();
  };

  const handleOpenLinkPopover = () => {
    saveSelection();
    setLinkError(null);
    setLinkUrl('https://');
    setShowButtonInput(false);
    setShowLinkInput(prev => !prev);
  };

  const handleOpenButtonPopover = () => {
    saveSelection();
    setBtnError(null);
    setShowLinkInput(false);
    setShowButtonInput(prev => !prev);
  };

  const handleApplyButton = (
    overrideLabel?: string,
    overrideUrl?: string,
    overrideStyle?: 'primary' | 'gold' | 'outline'
  ) => {
    const cleanLabel = (overrideLabel !== undefined ? overrideLabel : btnLabel).trim();
    if (!cleanLabel) {
      setBtnError('Enter a button label (e.g. Apply Now or Register for Event).');
      return;
    }
    const rawTarget = overrideUrl !== undefined ? overrideUrl : btnUrl;
    const safe = sanitizeSafeUrl(rawTarget);
    if (!safe) {
      setBtnError('Enter a valid link (https://, /page, or #section).');
      return;
    }
    const style = overrideStyle || btnStyle;
    restoreSelection();
    const editor = editorRef.current;
    const sel = window.getSelection();
    const anchor = document.createElement('a');
    anchor.href = safe;
    anchor.setAttribute('data-cta-btn', style);
    if (!safe.startsWith('/') && !safe.startsWith('#')) {
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
    }
    anchor.textContent = cleanLabel;

    const spaceNode = document.createTextNode('\u00A0');
    if (sel && sel.rangeCount > 0) {
      const range = sel.getRangeAt(0);
      range.deleteContents();
      range.insertNode(spaceNode);
      range.insertNode(anchor);
      range.setStartAfter(spaceNode);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
    } else if (editor) {
      editor.appendChild(anchor);
      editor.appendChild(spaceNode);
    }

    setShowButtonInput(false);
    setBtnError(null);
    saveSelection();
    emitChange();
  };

  const handleApplyLink = () => {
    const safe = sanitizeSafeUrl(linkUrl);
    if (!safe) {
      setLinkError('Enter a valid https://, http://, mailto:, or / link.');
      return;
    }
    restoreSelection();
    const sel = window.getSelection();
    if (sel && sel.isCollapsed) {
      const anchor = document.createElement('a');
      anchor.href = safe;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.textContent = safe.replace(/^https?:\/\//i, '');
      const range = sel.getRangeAt(0);
      range.insertNode(anchor);
      range.setStartAfter(anchor);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
    } else {
      document.execCommand('createLink', false, safe);
    }
    setShowLinkInput(false);
    setLinkError(null);
    emitChange();
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const html = e.clipboardData.getData('text/html');
    const plain = e.clipboardData.getData('text/plain');
    if (html) {
      e.preventDefault();
      const sanitized = sanitizeRichHtmlClient(html);
      if (sanitized) {
        document.execCommand('insertHTML', false, sanitized);
      } else if (plain) {
        document.execCommand('insertText', false, plain);
      }
      emitChange();
    }
  };

  const isEmpty = !stripRichTextToPlain(value);

  const toolbarBtnClass = (active = false) =>
    `p-1.5 rounded-lg border text-xs transition-colors cursor-pointer flex items-center justify-center ${
      active
        ? 'bg-indigo-950 border-indigo-950 text-white shadow-xs'
        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100 hover:text-slate-900'
    }`;

  return (
    <div
      className={`rounded-xl border transition-all bg-white overflow-hidden ${
        isFocused ? 'border-indigo-500 ring-2 ring-indigo-200' : 'border-slate-300'
      }`}
    >
      {/* Formatting Toolbar */}
      <div className="bg-slate-50 border-b border-slate-200 px-2.5 py-2 flex flex-wrap items-center gap-1">
        <button
          type="button"
          onMouseDown={e => {
            e.preventDefault();
            execFormat('bold');
          }}
          className={toolbarBtnClass(activeFormats.bold)}
          title="Bold (Ctrl+B)"
          aria-label="Bold"
        >
          <Bold className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onMouseDown={e => {
            e.preventDefault();
            execFormat('italic');
          }}
          className={toolbarBtnClass(activeFormats.italic)}
          title="Italic (Ctrl+I)"
          aria-label="Italic"
        >
          <Italic className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onMouseDown={e => {
            e.preventDefault();
            execFormat('underline');
          }}
          className={toolbarBtnClass(activeFormats.underline)}
          title="Underline (Ctrl+U)"
          aria-label="Underline"
        >
          <Underline className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onMouseDown={e => {
            e.preventDefault();
            execFormat('strikeThrough');
          }}
          className={toolbarBtnClass(activeFormats.strike)}
          title="Strikethrough"
          aria-label="Strikethrough"
        >
          <Strikethrough className="w-3.5 h-3.5" />
        </button>

        <span className="w-px h-5 bg-slate-300 mx-1" aria-hidden="true" />

        <button
          type="button"
          onMouseDown={e => {
            e.preventDefault();
            execFormat('formatBlock', 'p');
          }}
          className={toolbarBtnClass(activeFormats.block === 'p' || activeFormats.block === 'div')}
          title="Normal Paragraph"
          aria-label="Normal Paragraph"
        >
          <Pilcrow className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onMouseDown={e => {
            e.preventDefault();
            execFormat('formatBlock', activeFormats.block === 'h2' ? 'p' : 'h2');
          }}
          className={toolbarBtnClass(activeFormats.block === 'h2')}
          title="Section Heading"
          aria-label="Section Heading"
        >
          <Heading2 className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onMouseDown={e => {
            e.preventDefault();
            execFormat('formatBlock', activeFormats.block === 'h3' ? 'p' : 'h3');
          }}
          className={toolbarBtnClass(activeFormats.block === 'h3')}
          title="Subheading"
          aria-label="Subheading"
        >
          <Heading3 className="w-3.5 h-3.5" />
        </button>

        <span className="w-px h-5 bg-slate-300 mx-1" aria-hidden="true" />

        <button
          type="button"
          onMouseDown={e => {
            e.preventDefault();
            execFormat('insertUnorderedList');
          }}
          className={toolbarBtnClass(activeFormats.ul)}
          title="Bullet List"
          aria-label="Bullet List"
        >
          <List className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onMouseDown={e => {
            e.preventDefault();
            execFormat('insertOrderedList');
          }}
          className={toolbarBtnClass(activeFormats.ol)}
          title="Numbered List"
          aria-label="Numbered List"
        >
          <ListOrdered className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onMouseDown={e => {
            e.preventDefault();
            execFormat('formatBlock', activeFormats.block === 'blockquote' ? 'p' : 'blockquote');
          }}
          className={toolbarBtnClass(activeFormats.block === 'blockquote')}
          title="Quote Block"
          aria-label="Quote Block"
        >
          <Quote className="w-3.5 h-3.5" />
        </button>

        <span className="w-px h-5 bg-slate-300 mx-1" aria-hidden="true" />

        <button
          type="button"
          onMouseDown={e => {
            e.preventDefault();
            execFormat('justifyLeft');
          }}
          className={toolbarBtnClass()}
          title="Align Left"
          aria-label="Align Left"
        >
          <AlignLeft className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onMouseDown={e => {
            e.preventDefault();
            execFormat('justifyCenter');
          }}
          className={toolbarBtnClass()}
          title="Align Center"
          aria-label="Align Center"
        >
          <AlignCenter className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onMouseDown={e => {
            e.preventDefault();
            execFormat('justifyRight');
          }}
          className={toolbarBtnClass()}
          title="Align Right"
          aria-label="Align Right"
        >
          <AlignRight className="w-3.5 h-3.5" />
        </button>

        <span className="w-px h-5 bg-slate-300 mx-1" aria-hidden="true" />

        <button
          type="button"
          onMouseDown={e => {
            e.preventDefault();
            handleOpenLinkPopover();
          }}
          className={toolbarBtnClass(showLinkInput)}
          title="Insert Link"
          aria-label="Insert Link"
        >
          <Link2 className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onMouseDown={e => {
            e.preventDefault();
            handleOpenButtonPopover();
          }}
          className={`px-2 py-1 rounded-lg border text-xs font-semibold transition-all cursor-pointer inline-flex items-center gap-1.5 ${
            showButtonInput
              ? 'bg-amber-600 border-amber-600 text-white shadow-xs'
              : 'bg-amber-50 border-amber-300 text-amber-950 hover:bg-amber-100 hover:border-amber-400'
          }`}
          title="Insert Clickable Action Button (Navy, Gold, or Outline)"
          aria-label="Insert Action Button"
        >
          <MousePointerClick className="w-3.5 h-3.5 text-amber-700" />
          <span>+ Add Button</span>
        </button>

        <button
          type="button"
          onMouseDown={e => {
            e.preventDefault();
            execFormat('unlink');
          }}
          className={toolbarBtnClass()}
          title="Remove Link"
          aria-label="Remove Link"
        >
          <Unlink className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onMouseDown={e => {
            e.preventDefault();
            execFormat('removeFormat');
          }}
          className={toolbarBtnClass()}
          title="Clear Formatting"
          aria-label="Clear Formatting"
        >
          <RemoveFormatting className="w-3.5 h-3.5" />
        </button>

        <span className="w-px h-5 bg-slate-300 mx-1" aria-hidden="true" />

        <button
          type="button"
          onMouseDown={e => {
            e.preventDefault();
            execFormat('undo');
          }}
          className={toolbarBtnClass()}
          title="Undo"
          aria-label="Undo"
        >
          <Undo2 className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onMouseDown={e => {
            e.preventDefault();
            execFormat('redo');
          }}
          className={toolbarBtnClass()}
          title="Redo"
          aria-label="Redo"
        >
          <Redo2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Optional Variable / Placeholder Quick-Insert Bar */}
      {variables && variables.length > 0 && (
        <div className="bg-amber-50/70 border-b border-slate-200 px-2.5 py-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="font-semibold text-slate-600 mr-0.5">Insert Variable:</span>
          {variables.map(v => (
            <button
              key={v.token}
              type="button"
              onMouseDown={e => {
                e.preventDefault();
                insertVariableToken(v.token);
              }}
              className="px-2 py-0.5 rounded-md bg-white border border-amber-300/80 hover:border-indigo-400 hover:bg-indigo-50 text-slate-800 font-medium inline-flex items-center gap-1 cursor-pointer transition-colors"
              title={`Insert ${v.token} (${v.label})`}
            >
              <code className="font-mono text-[10px] font-bold text-indigo-900">{v.token}</code>
              <span className="text-slate-500">{v.label}</span>
            </button>
          ))}
        </div>
      )}

      {/* Inline Safe Link Input Bar */}
      {showLinkInput && (
        <div className="bg-indigo-50/70 border-b border-indigo-200 px-3 py-2 flex flex-wrap items-center gap-2 text-xs">
          <input
            type="url"
            value={linkUrl}
            onChange={e => {
              setLinkUrl(e.target.value);
              setLinkError(null);
            }}
            placeholder="https://nexgencouncil.bond/..."
            className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-indigo-300"
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleApplyLink();
              }
            }}
          />
          <button
            type="button"
            onClick={handleApplyLink}
            className="px-2.5 py-1.5 rounded-lg bg-indigo-950 text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Apply</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowLinkInput(false);
              setLinkError(null);
            }}
            className="p-1.5 rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-100 cursor-pointer"
            aria-label="Cancel link"
          >
            <X className="w-3.5 h-3.5" />
          </button>
          {linkError && <p className="w-full text-[11px] text-rose-700 font-medium">{linkError}</p>}
        </div>
      )}

      {/* Inline Safe Button Builder Bar */}
      {showButtonInput && (
        <div className="bg-amber-50/90 border-b border-amber-300 p-3 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 pb-2">
            <div className="flex items-center gap-1.5 font-bold text-amber-950">
              <MousePointerClick className="w-4 h-4 text-amber-700" />
              <span>Insert Action CTA Button</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-slate-500 hidden sm:inline">Preview:</span>
              <span
                className={`inline-flex items-center px-3 py-1 rounded-lg text-xs font-bold transition-all ${
                  btnStyle === 'gold'
                    ? 'bg-amber-500 text-slate-950 shadow-2xs'
                    : btnStyle === 'outline'
                    ? 'border border-indigo-300 bg-indigo-50 text-indigo-950'
                    : 'bg-indigo-950 text-white shadow-2xs'
                }`}
              >
                {btnLabel.trim() || 'Button Preview'}
              </span>
            </div>
          </div>

          {/* Quick preset chips */}
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="font-semibold text-amber-900 mr-0.5">Quick Presets:</span>
            {(
              buttonPresets || [
                { label: 'Register Now', url: '#registration-section', style: 'primary' },
                { label: 'Join Virtual Session', url: 'https://', style: 'gold' },
                { label: 'Apply Online', url: '/programs', style: 'primary' },
                { label: 'Download Document', url: 'https://', style: 'outline' },
                { label: 'Read Full Report', url: '/news', style: 'outline' }
              ]
            ).map((preset, pIdx) => (
              <button
                key={`${preset.label}-${pIdx}`}
                type="button"
                onClick={() => {
                  setBtnLabel(preset.label);
                  if (preset.url) setBtnUrl(preset.url);
                  if (preset.style) setBtnStyle(preset.style);
                  setBtnError(null);
                }}
                className="px-2 py-0.5 rounded-md bg-white border border-amber-300/80 hover:bg-amber-100 text-amber-950 font-medium transition-colors cursor-pointer"
                title={`Use preset: ${preset.label}`}
              >
                + {preset.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="w-full sm:w-44">
              <input
                type="text"
                value={btnLabel}
                onChange={e => {
                  setBtnLabel(e.target.value);
                  setBtnError(null);
                }}
                placeholder="Button text (e.g. Register Now)"
                className="w-full px-2.5 py-1.5 rounded-lg border border-amber-300 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-amber-400 font-medium text-slate-900"
              />
            </div>
            <div className="flex-1 min-w-[200px]">
              <input
                type="text"
                value={btnUrl}
                onChange={e => {
                  setBtnUrl(e.target.value);
                  setBtnError(null);
                }}
                placeholder="https://..., /events/..., or #registration-section"
                className="w-full px-2.5 py-1.5 rounded-lg border border-amber-300 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-amber-400 text-slate-900 font-mono text-[11px]"
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleApplyButton();
                  }
                }}
              />
            </div>
            <select
              value={btnStyle}
              onChange={e => setBtnStyle(e.target.value as 'primary' | 'gold' | 'outline')}
              className="px-2.5 py-1.5 rounded-lg border border-amber-300 bg-white text-xs font-semibold text-slate-800"
            >
              <option value="primary">Navy Button (Solid)</option>
              <option value="gold">Gold Button (Accent)</option>
              <option value="outline">Outline Button</option>
            </select>
            <button
              type="button"
              onClick={() => handleApplyButton()}
              className="px-3.5 py-1.5 rounded-lg bg-indigo-950 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs hover:bg-indigo-900 transition-colors"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Insert Button</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setShowButtonInput(false);
                setBtnError(null);
              }}
              className="p-1.5 rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-100 cursor-pointer"
              aria-label="Cancel button"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          {btnError && <p className="text-[11px] text-rose-700 font-medium">{btnError}</p>}
        </div>
      )}

      {/* Editable Content Area */}
      <div className="relative">
        {isEmpty && (
          <div className="pointer-events-none absolute top-3 left-3.5 right-3.5 text-xs text-slate-400">
            {placeholder}
          </div>
        )}
        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          onFocus={() => {
            setIsFocused(true);
            refreshActiveStates();
          }}
          onBlur={() => {
            setIsFocused(false);
            saveSelection();
            emitChange();
          }}
          onInput={emitChange}
          onKeyUp={() => {
            saveSelection();
            refreshActiveStates();
          }}
          onMouseUp={() => {
            saveSelection();
            refreshActiveStates();
          }}
          onPaste={handlePaste}
          className={`${minHeightClass} max-h-[340px] overflow-y-auto px-3.5 py-3 text-sm text-slate-800 leading-relaxed focus:outline-none [&_p]:mb-2 [&_p:last-child]:mb-0 [&_strong]:font-bold [&_b]:font-bold [&_em]:italic [&_i]:italic [&_u]:underline [&_s]:line-through [&_h2]:text-lg [&_h2]:font-serif [&_h2]:font-bold [&_h2]:text-slate-900 [&_h2]:mt-3 [&_h2]:mb-1.5 [&_h3]:text-base [&_h3]:font-serif [&_h3]:font-bold [&_h3]:text-slate-900 [&_h3]:mt-2.5 [&_h3]:mb-1 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:my-2 [&_li]:my-0.5 [&_blockquote]:border-l-4 [&_blockquote]:border-amber-500 [&_blockquote]:pl-3 [&_blockquote]:py-0.5 [&_blockquote]:my-2 [&_blockquote]:italic [&_blockquote]:text-slate-600 [&_blockquote]:bg-amber-50/40 [&_a]:text-indigo-700 [&_a]:underline [&_a[data-cta-btn]]:inline-flex [&_a[data-cta-btn]]:items-center [&_a[data-cta-btn]]:px-3.5 [&_a[data-cta-btn]]:py-1.5 [&_a[data-cta-btn]]:rounded-xl [&_a[data-cta-btn]]:text-xs [&_a[data-cta-btn]]:font-bold [&_a[data-cta-btn]]:no-underline [&_a[data-cta-btn]]:my-1 [&_a[data-cta-btn]]:mr-1.5 [&_a[data-cta-btn='primary']]:bg-indigo-950 [&_a[data-cta-btn='primary']]:text-white [&_a[data-cta-btn='gold']]:bg-amber-500 [&_a[data-cta-btn='gold']]:text-slate-950 [&_a[data-cta-btn='outline']]:bg-indigo-50 [&_a[data-cta-btn='outline']]:text-indigo-950 [&_a[data-cta-btn='outline']]:border [&_a[data-cta-btn='outline']]:border-indigo-300`}
        />
      </div>
    </div>
  );
};
