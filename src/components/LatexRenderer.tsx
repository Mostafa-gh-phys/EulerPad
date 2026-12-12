import React, {useMemo} from 'react';
import katex from 'katex';
import type {LatexRenderStyle} from '../types/notebook';

interface LatexRendererProps {
  latex: string;
  displayMode?: boolean;
  renderStyle?: LatexRenderStyle;
  fontSize?: number;
  color?: string;
  className?: string;
}

export const LatexRenderer: React.FC<LatexRendererProps> = ({
  latex,
  displayMode = true,
  renderStyle = 'typeset',
  fontSize = 18,
  color,
  className = '',
}) => {
  const rendered = useMemo(() => {
    try {
      const html = katex.renderToString(latex || '\\;', {
        displayMode,
        throwOnError: false,
        strict: false,
        trust: false,
      });
      return {html, error: null as string | null};
    } catch (err) {
      return {
        html: '',
        error: err instanceof Error ? err.message : 'Invalid LaTeX syntax',
      };
    }
  }, [latex, displayMode]);

  const styleClass =
    renderStyle === 'handwritten'
      ? 'katex-handwritten'
      : renderStyle === 'serif'
        ? 'katex-serif'
        : renderStyle === 'sans'
          ? 'katex-sans'
          : '';

  if (rendered.error) {
    return (
      <div className={`text-xs font-mono text-rose-600 dark:text-rose-400 p-1 ${className}`}>
        LaTeX error: {rendered.error}
      </div>
    );
  }

  return (
    <div
      className={`${styleClass} select-none ${className}`}
      style={{fontSize: `${fontSize}px`, color}}
      dangerouslySetInnerHTML={{__html: rendered.html}}
    />
  );
};
