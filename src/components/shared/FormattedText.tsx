import React, { useMemo } from 'react';
import { hasRichHtmlTags, sanitizeSafeUrl } from '../../lib/richText.ts';

interface FormattedTextProps {
  content?: string | null;
  className?: string;
}

function renderDomNodeToReact(node: Node, key: string): React.ReactNode {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return null;
  }

  const el = node as HTMLElement;
  const tag = el.tagName.toUpperCase();

  if (
    tag === 'SCRIPT' ||
    tag === 'STYLE' ||
    tag === 'IFRAME' ||
    tag === 'OBJECT' ||
    tag === 'EMBED' ||
    tag === 'FORM' ||
    tag === 'SVG'
  ) {
    return null;
  }

  const children = Array.from(el.childNodes).map((child, idx) =>
    renderDomNodeToReact(child, `${key}-${idx}`)
  );

  const rawAlign = (el.style?.textAlign || '').toLowerCase();
  const alignClass =
    rawAlign === 'center'
      ? 'text-center'
      : rawAlign === 'right'
      ? 'text-right'
      : rawAlign === 'left'
      ? 'text-left'
      : '';

  switch (tag) {
    case 'BR':
      return <br key={key} />;
    case 'P':
      return (
        <p key={key} className={`mb-3 last:mb-0 leading-relaxed ${alignClass}`}>
          {children}
        </p>
      );
    case 'DIV':
      return (
        <div key={key} className={`mb-2 last:mb-0 leading-relaxed ${alignClass}`}>
          {children}
        </div>
      );
    case 'SPAN':
      return <span key={key}>{children}</span>;
    case 'STRONG':
    case 'B':
      return (
        <strong key={key} className="font-bold text-slate-900">
          {children}
        </strong>
      );
    case 'EM':
    case 'I':
      return (
        <em key={key} className="italic">
          {children}
        </em>
      );
    case 'U':
      return (
        <u key={key} className="underline underline-offset-2">
          {children}
        </u>
      );
    case 'S':
    case 'STRIKE':
    case 'DEL':
      return (
        <s key={key} className="line-through text-slate-500">
          {children}
        </s>
      );
    case 'H1':
    case 'H2':
      return (
        <h2 key={key} className={`text-lg sm:text-xl font-serif font-bold text-slate-900 mt-4 mb-2 ${alignClass}`}>
          {children}
        </h2>
      );
    case 'H3':
      return (
        <h3 key={key} className={`text-base sm:text-lg font-serif font-bold text-slate-900 mt-3.5 mb-1.5 ${alignClass}`}>
          {children}
        </h3>
      );
    case 'H4':
      return (
        <h4 key={key} className={`text-sm sm:text-base font-bold text-slate-900 mt-3 mb-1 ${alignClass}`}>
          {children}
        </h4>
      );
    case 'UL':
      return (
        <ul key={key} className="list-disc pl-5 my-2.5 space-y-1 text-slate-700">
          {children}
        </ul>
      );
    case 'OL':
      return (
        <ol key={key} className="list-decimal pl-5 my-2.5 space-y-1 text-slate-700">
          {children}
        </ol>
      );
    case 'LI':
      return (
        <li key={key} className={`leading-relaxed ${alignClass}`}>
          {children}
        </li>
      );
    case 'BLOCKQUOTE':
      return (
        <blockquote
          key={key}
          className={`border-l-4 border-amber-500 bg-amber-50/50 pl-4 pr-3 py-2 my-3 italic text-slate-700 rounded-r-xl ${alignClass}`}
        >
          {children}
        </blockquote>
      );
    case 'A': {
      const safeHref = sanitizeSafeUrl(el.getAttribute('href'));
      if (!safeHref) return <span key={key}>{children}</span>;
      const ctaBtn = (el.getAttribute('data-cta-btn') || '').toLowerCase();
      const isAnchor = safeHref.startsWith('#');
      const isInternal = safeHref.startsWith('/') || isAnchor;

      const handleAnchorClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
        if (isAnchor) {
          e.preventDefault();
          const target = document.querySelector(safeHref);
          if (target) {
            target.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        }
      };

      if (ctaBtn === 'primary' || ctaBtn === 'gold' || ctaBtn === 'outline') {
        const btnStyleClass =
          ctaBtn === 'gold'
            ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
            : ctaBtn === 'outline'
            ? 'border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-950'
            : 'bg-indigo-950 hover:bg-indigo-900 text-white';

        return (
          <a
            key={key}
            href={safeHref}
            onClick={isAnchor ? handleAnchorClick : undefined}
            target={isInternal ? undefined : '_blank'}
            rel={isInternal ? undefined : 'noopener noreferrer'}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold no-underline transition-colors shadow-xs my-1 mr-2 ${btnStyleClass}`}
          >
            {children}
          </a>
        );
      }

      return (
        <a
          key={key}
          href={safeHref}
          onClick={isAnchor ? handleAnchorClick : undefined}
          target={isInternal ? undefined : '_blank'}
          rel={isInternal ? undefined : 'noopener noreferrer'}
          className="text-indigo-700 hover:text-indigo-900 underline underline-offset-2 font-medium break-words"
        >
          {children}
        </a>
      );
    }
    default:
      return <React.Fragment key={key}>{children}</React.Fragment>;
  }
}

export const FormattedText: React.FC<FormattedTextProps> = ({ content, className = '' }) => {
  const renderedNodes = useMemo(() => {
    if (!content) return null;
    if (!hasRichHtmlTags(content)) return null;
    if (typeof DOMParser === 'undefined') return null;
    try {
      const doc = new DOMParser().parseFromString(content, 'text/html');
      return Array.from(doc.body.childNodes).map((child, idx) =>
        renderDomNodeToReact(child, `rt-${idx}`)
      );
    } catch {
      return null;
    }
  }, [content]);

  const plainParagraphs = useMemo(() => {
    if (!content || renderedNodes) return [];
    return content.split(/\n{2,}|\r\n\r\n/).map(p => p.trim()).filter(Boolean);
  }, [content, renderedNodes]);

  if (!content) return null;

  if (renderedNodes) {
    return (
      <div className={`text-sm text-slate-700 leading-relaxed break-words ${className}`}>
        {renderedNodes}
      </div>
    );
  }

  if (plainParagraphs.length > 1) {
    return (
      <div className={`space-y-4 ${className}`}>
        {plainParagraphs.map((para, idx) => (
          <p key={`pp-${idx}`} className="text-sm text-slate-700 leading-relaxed whitespace-pre-line break-words">
            {para}
          </p>
        ))}
      </div>
    );
  }

  return (
    <p className={`text-sm text-slate-700 leading-relaxed whitespace-pre-line break-words ${className}`}>
      {content}
    </p>
  );
};
