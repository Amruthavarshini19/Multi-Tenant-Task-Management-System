import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { shortName } from './taskUi';

/**
 * Comment box with @mentions. Typing "@" opens a list of teammates; picking one
 * inserts "@name" and records their ID. Mentions whose text is later removed
 * are dropped before sending.
 */
const MentionInput = ({ value, onChange, mentions, onMentionsChange, members, onSubmit, placeholder, disabled }) => {
  const ref = useRef(null);
  const [query, setQuery] = useState(null); // text after "@", or null when the menu is closed
  const [active, setActive] = useState(0);
  const pendingCaret = useRef(null);

  // Put the cursor right after an inserted @name once React has updated the text
  useLayoutEffect(() => {
    if (pendingCaret.current !== null && ref.current) {
      ref.current.focus();
      ref.current.setSelectionRange(pendingCaret.current, pendingCaret.current);
      pendingCaret.current = null;
    }
  }, [value]);

  const matches = useMemo(() => (query === null ? [] : members
    .filter((m) => shortName(m.email).toLowerCase().startsWith(query.toLowerCase()) || m.email.toLowerCase().startsWith(query.toLowerCase()))
    .slice(0, 6)), [query, members]);

  // Keep only mentions whose @name is still in the text
  useEffect(() => {
    const kept = mentions.filter((id) => {
      const m = members.find((x) => x.id === id);
      return m && value.includes(`@${shortName(m.email)}`);
    });
    if (kept.length !== mentions.length) onMentionsChange(kept);
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  const detect = (text, caret) => {
    const m = /(^|\s)@([\w.+-]{0,40})$/.exec(text.slice(0, caret));
    setQuery(m ? m[2] : null);
    setActive(0);
  };

  const pick = (member) => {
    const el = ref.current;
    const caret = el.selectionStart;
    const before = value.slice(0, caret).replace(/@([\w.+-]{0,40})$/, `@${shortName(member.email)} `);
    const next = before + value.slice(caret);
    onChange(next);
    if (!mentions.includes(member.id)) onMentionsChange([...mentions, member.id]);
    setQuery(null);
    pendingCaret.current = before.length;
  };

  const onKeyDown = (e) => {
    if (matches.length) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => (a + 1) % matches.length); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => (a - 1 + matches.length) % matches.length); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(matches[active]); return; }
      if (e.key === 'Escape') { setQuery(null); return; }
    }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); onSubmit(); }
  };

  return (
    <div className="relative flex-1">
      <textarea ref={ref} rows={2} maxLength={5000} value={value} disabled={disabled} placeholder={placeholder}
        aria-label="Write a comment" aria-autocomplete="list" aria-expanded={matches.length > 0}
        onChange={(e) => { onChange(e.target.value); detect(e.target.value, e.target.selectionStart); }}
        onKeyDown={onKeyDown} onBlur={() => setTimeout(() => setQuery(null), 150)}
        className="w-full bg-secondary/50 rounded-xl p-3 border-none text-sm resize-none" />
      {matches.length > 0 && (
        <ul role="listbox" aria-label="Mention someone" className="absolute bottom-full mb-1 left-0 w-64 bg-background border border-border rounded-xl shadow-xl p-1 z-10">
          {matches.map((m, i) => (
            <li key={m.id} role="option" aria-selected={i === active}>
              <button type="button" onMouseDown={(e) => { e.preventDefault(); pick(m); }}
                className={`w-full text-left px-3 py-2 rounded-lg text-sm ${i === active ? 'bg-secondary' : ''}`}>
                <span className="font-semibold">@{shortName(m.email)}</span> <span className="text-xs text-muted-foreground">{m.email}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

/** Renders a comment, highlighting the @names of people it mentions. */
export const CommentText = ({ body, mentioned = [] }) => {
  const names = mentioned.map((m) => `@${shortName(m.email)}`).sort((a, b) => b.length - a.length);
  if (!names.length) return <>{body}</>;
  const parts = body.split(new RegExp(`(${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'g'));
  return <>{parts.map((p, i) => (names.includes(p) ? <span key={i} className="font-semibold text-primary bg-primary/10 rounded px-0.5">{p}</span> : p))}</>;
};

export default MentionInput;
