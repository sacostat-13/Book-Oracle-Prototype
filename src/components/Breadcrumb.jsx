// src/components/Breadcrumb.jsx — the trail above a page title.
// An ordered list of links, the last item the current page (not a link). The
// separators are drawn by CSS (.breadcrumb li + li::before), so the markup is
// a plain list a screen reader announces as "breadcrumb, 3 items".
// Styles: _global.scss (.breadcrumb).

/**
 * @param {{ items: { key: string, node: React.ReactNode }[], label?: string }} props
 *   node: a RouteLink (or a button) for every item but the last, which is text.
 */
export default function Breadcrumb({ items, label = 'Breadcrumb' }) {
  const list = items.filter(Boolean);
  return (
    <nav className="breadcrumb" aria-label={label}>
      <ol>
        {list.map((it, i) => (
          <li key={it.key} aria-current={i === list.length - 1 ? 'page' : undefined}>{it.node}</li>
        ))}
      </ol>
    </nav>
  );
}
