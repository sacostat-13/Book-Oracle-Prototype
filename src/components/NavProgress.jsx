// src/components/NavProgress.jsx — v0.79
// A thin gold line at the top of the window while a navigation is pending
// (RouterContext's transition: the next page's code or first render is still
// on its way). Shown only after 150 ms, so the common fast case never
// flickers; when it does show, the click visibly registered.
import { useEffect, useState } from 'react';
import { useRouter } from '../contexts/RouterContext';

export default function NavProgress() {
  const { pending } = useRouter();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!pending) { setVisible(false); return undefined; }
    const id = setTimeout(() => setVisible(true), 150);
    return () => clearTimeout(id);
  }, [pending]);

  return <div className={`nav-progress${visible ? ' is-active' : ''}`} role="presentation" aria-hidden="true" />;
}
