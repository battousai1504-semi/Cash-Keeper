import {createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import {createPortal} from 'react-dom';

export interface SheetOptions {
  /** Taller sheet for editors. */
  full?: boolean;
  /** Sheet that only holds a few actions. */
  compact?: boolean;
}
interface SheetItem {id: number; node: ReactNode; options: SheetOptions; closing: boolean}
interface SheetApi {
  open(node: ReactNode, options?: SheetOptions): number;
  close(id?: number): void;
  closeAll(): void;
}

const SheetContext = createContext<SheetApi | null>(null);
const FrameContext = createContext<() => void>(() => {});

export const useSheets = () => {
  const api = useContext(SheetContext);
  if (!api) throw new Error('SheetProvider missing');
  return api;
};
/** Closes the sheet the calling component is rendered in. */
export const useCloseSheet = () => useContext(FrameContext);

let counter = 0;

export function SheetProvider({children}: {children: ReactNode}) {
  const [items, setItems] = useState<SheetItem[]>([]);
  const close = useCallback((id?: number) => {
    setItems(current => {
      const target = id ?? [...current].reverse().find(item => !item.closing)?.id;
      return current.map(item => item.id === target ? {...item, closing: true} : item);
    });
    setTimeout(() => setItems(current => current.filter(item => !item.closing)), 320);
  }, []);
  const api = useMemo<SheetApi>(() => ({
    open(node, options = {}) {
      const id = ++counter;
      setItems(current => [...current, {id, node, options, closing: false}]);
      return id;
    },
    close,
    closeAll() {
      setItems(current => current.map(item => ({...item, closing: true})));
      setTimeout(() => setItems(current => current.filter(item => !item.closing)), 320);
    },
  }), [close]);

  const open = items.some(item => !item.closing);
  useEffect(() => {
    document.documentElement.classList.toggle('sheet-open', open);
  }, [open]);

  return (
    <SheetContext.Provider value={api}>
      {children}
      {createPortal(items.map((item, index) => (
        <FrameContext.Provider key={item.id} value={() => close(item.id)}>
          <SheetFrame item={item} depth={items.length - 1 - index} onClose={() => close(item.id)} />
        </FrameContext.Provider>
      )), document.body)}
    </SheetContext.Provider>
  );
}

function SheetFrame({item, depth, onClose}: {item: SheetItem; depth: number; onClose: () => void}) {
  const [shown, setShown] = useState(false);
  const [drag, setDrag] = useState(0);
  const start = useRef<{y: number; t: number} | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
    return () => cancelAnimationFrame(frame);
  }, []);
  useEffect(() => {
    if (depth !== 0 || item.closing) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [depth, item.closing, onClose]);

  // Drag down from the grabber or header to dismiss.
  const onPointerDown = (event: React.PointerEvent) => {
    const target = event.target as HTMLElement;
    if (!target.closest('.sheet-grabber, .sheet-header') || target.closest('button, input, select, textarea, a')) return;
    start.current = {y: event.clientY, t: performance.now()};
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: React.PointerEvent) => {
    if (start.current) setDrag(Math.max(0, event.clientY - start.current.y));
  };
  const onPointerUp = (event: React.PointerEvent) => {
    if (!start.current) return;
    const distance = event.clientY - start.current.y;
    const velocity = distance / Math.max(1, performance.now() - start.current.t);
    start.current = null;
    if (distance > 110 || velocity > 0.6) onClose();
    setDrag(0);
  };

  const visible = shown && !item.closing;
  const className = ['sheet', item.options.full && 'sheet-full', item.options.compact && 'sheet-compact', depth > 0 && 'sheet-behind'].filter(Boolean).join(' ');
  return (
    <div className={`sheet-layer ${visible ? 'visible' : ''}`} role="presentation">
      <div className="sheet-backdrop" onClick={onClose} />
      <div
        ref={panel}
        className={className}
        role="dialog"
        aria-modal="true"
        style={drag ? {transform: `translateY(${drag}px)`, transition: 'none'} : undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <div className="sheet-grabber" aria-hidden="true" />
        {item.node}
      </div>
    </div>
  );
}

export function SheetHeader({title, left, right, subtitle}: {title: ReactNode; left?: ReactNode; right?: ReactNode; subtitle?: ReactNode}) {
  return (
    <header className="sheet-header">
      <div className="sheet-header-side">{left}</div>
      <div className="sheet-title"><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
      <div className="sheet-header-side right">{right}</div>
    </header>
  );
}
