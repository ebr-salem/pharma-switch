import React from 'react';

const BIDI_TOKEN_RE = /(\d+(?:\.\d+)?%)/g;

/** Renders mixed Arabic/English drug names with isolated LTR percentage tokens so "2%" never flips to "%2" in RTL. */
export const BidiText: React.FC<{ text: string; className?: string }> = ({
  text,
  className,
}) => {
  if (!BIDI_TOKEN_RE.test(text)) {
    return <span className={className}>{text}</span>;
  }
  BIDI_TOKEN_RE.lastIndex = 0;
  const parts = text.split(BIDI_TOKEN_RE);
  return (
    <span className={className}>
      {parts.map((part, idx) =>
        idx % 2 === 1 ? (
          <bdi key={idx} dir="ltr" className="inline-block ps-num">
            {part}
          </bdi>
        ) : (
          <React.Fragment key={idx}>{part}</React.Fragment>
        )
      )}
    </span>
  );
};
