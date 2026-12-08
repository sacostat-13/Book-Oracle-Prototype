// src/components/CoverThumb.jsx — a small cover that never touches the network.
//
// Two cover components, two jobs:
//   - BookCover resolves a MISSING cover (it fetches one) and draws the
//     ornamented placeholder. Use it where a book is the subject of the view.
//   - CoverThumb only shows the cover it is given, or the title on a plain
//     tile. Use it in feeds, strips and lists, where a lookup per book would be
//     dozens of network calls to decorate a preview (see CoverStrip's note).
//
// Replaces the local `Cover` copies in Dashboard and ReaderProfile. Styles are
// global (components/_cover-thumb.scss) so a page can adjust a thumb in its own
// context, as the Dashboard feed does.

/**
 * @param {object} props
 * @param {{ t?: string, coverUrl?: string }} props.book
 * @param {number} [props.width=60]   px
 * @param {number} [props.height]     px; defaults to width × 1.5 (book proportions)
 * @param {(e: React.MouseEvent) => void} [props.onClick]
 * @param {string} [props.className]  extra class on the thumb
 */
export default function CoverThumb({ book, width = 60, height, onClick, className }) {
  const h = height || Math.round(width * 1.5);
  const style = { '--cover-w': `${width}px`, '--cover-h': `${h}px` };
  const cls = (extra) => ['cover-thumb', extra, onClick && 'cover-thumb--link', className].filter(Boolean).join(' ');

  if (book?.coverUrl) {
    return <img src={book.coverUrl} alt={book.t || ''} className={cls()} style={style} onClick={onClick} loading="lazy" />;
  }
  // No cover: a typeset one. The title is set on a tinted cloth, the tint
  // picked from the title so a book keeps its colour everywhere it appears.
  // Below 56px wide a title cannot be set without breaking words, so the
  // cover carries its initial instead.
  const title = book?.t || '';
  const small = width < 56;
  const tint = PLACEHOLDER_TINTS[hash(title) % PLACEHOLDER_TINTS.length];
  return (
    <div
      className={cls(`cover-thumb--placeholder${small ? ' cover-thumb--initial' : ''}`)}
      style={{ ...style, '--cover-tint': `var(${tint})`, '--cover-fs': `${Math.max(10, Math.round(width / 6.5))}px` }}
      onClick={onClick}
      role="img"
      aria-label={title}
    >
      <span className="cover-thumb__label" aria-hidden="true">
        {small ? title.replace(/^(the|a|an|el|la|los|las|un|una)\s+/i, '').charAt(0) : title}
      </span>
    </div>
  );
}

const PLACEHOLDER_TINTS = ['--ro-burgundy', '--ro-forest', '--ro-gold', '--ro-accent'];

/** The cloth tint of a typeset cover, as a CSS value. Shared with BookCover so
 *  a book without an image keeps one colour at every size. */
export function coverTint(title) {
  return `var(${PLACEHOLDER_TINTS[hash(title || '') % PLACEHOLDER_TINTS.length]})`;
}

function hash(str) {
  let h = 0;
  for (let i = 0; i < str.length; i += 1) h = (h * 31 + str.charCodeAt(i)) | 0;
  return Math.abs(h);
}
