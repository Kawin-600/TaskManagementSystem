import { useId, useLayoutEffect, useRef, useState, type ComponentPropsWithoutRef } from 'react';
import { createPortal } from 'react-dom';

type Props = Pick<ComponentPropsWithoutRef<'input'>, 'name' | 'placeholder' | 'maxLength' | 'required'> & {
  suggestions: string[];
  value?: string;
  onValueChange?: (value: string) => void;
};

export function SuggestionInput({ suggestions, value, onValueChange, ...props }: Props) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const current = value ?? text;
  const query = current.trim().toLowerCase();
  const matches = suggestions.filter(item => item.toLowerCase().includes(query));
  const visible = open && matches.length > 0;

  function change(next: string, showList: boolean) {
    setText(next);
    onValueChange?.(next);
    setActive(-1);
    setOpen(showList);
  }

  // Render outside the scrollable dialog, keeping the list anchored to its input.
  useLayoutEffect(() => {
    if (!visible) return;
    function position() {
      if (!input.current || !list.current) return;
      const rect = input.current.getBoundingClientRect();
      const below = window.innerHeight - rect.bottom;
      const above = below < 196 && rect.top > below;
      Object.assign(list.current.style, {
        width: rect.width + 'px',
        left: rect.left + 'px',
        maxHeight: Math.min(256, Math.max(0, (above ? rect.top : below) - 14)) + 'px',
        top: above ? 'auto' : rect.bottom + 6 + 'px',
        bottom: above ? window.innerHeight - rect.top + 6 + 'px' : 'auto',
      });
    }
    position();
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, [visible]);

  useLayoutEffect(() => {
    list.current?.children[active]?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);

  return <>
    <input {...props} ref={input} role="combobox" autoComplete="off" aria-autocomplete="list"
      aria-expanded={visible} aria-controls={visible ? id : undefined}
      aria-activedescendant={visible && active >= 0 ? id + active : undefined}
      value={current} onChange={event => change(event.target.value, true)}
      onFocus={() => setOpen(true)} onClick={() => setOpen(true)}
      onBlur={() => { setOpen(false); setActive(-1); }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || !matches.length) return;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          setOpen(true);
          const last = matches.length - 1;
          setActive(event.key === 'ArrowDown' ? (active + 1) % matches.length : active <= 0 ? last : active - 1);
        } else if (visible && event.key === 'Escape') {
          setOpen(false);
          setActive(-1);
        } else if (visible && event.key === 'Enter' && matches[active] !== undefined) {
          change(matches[active], false);
        } else return;
        event.preventDefault();
        event.stopPropagation();
      }}
    />
    {visible && createPortal(
      <div ref={list} id={id} role="listbox" className="menu-panel menu-list fixed z-[200] overflow-y-auto"
        onMouseDown={event => event.preventDefault()}>
        {matches.map((item, index) =>
          <div key={item} id={id + index} role="option" aria-selected={index === active}
            className="cursor-pointer [overflow-wrap:anywhere]"
            onClick={event => { event.preventDefault(); change(item, false); }}>
            {item}
          </div>
        )}
      </div>, document.body)}
  </>;
}
