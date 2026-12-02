import {createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {t} from '../i18n';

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
// Editors report unsaved input here; dismissing by gesture or Cancel then asks first.
const GuardContext = createContext<{setDirty(dirty: boolean): void; request(): void}>({setDirty() {}, request() {}});

export const useSheets = () => {
  const api = useContext(SheetContext);
  if (!api) throw new Error('SheetProvider missing');
  return api;
};
/** Closes the sheet the calling component is rendered in. */
export const useCloseSheet = () => useContext(FrameContext);
/** Close that asks "Discard changes?" when the sheet has unsaved input (for Cancel buttons). */
export const useRequestClose = () => useContext(GuardContext).request;

/** Marks the current sheet as having unsaved input while `dirty` is true. */
export function useDiscardGuard(dirty: boolean) {
  const guard = useContext(GuardContext);
  useEffect(() => {
    guard.setDirty(dirty);
    return () => guard.setDirty(false);
  }, [guard, dirty]);
}

/** True once any of the values differ from their first render. */
export function useChanged(values: unknown[]): boolean {
  const first = useRef(JSON.stringify(values));
  return JSON.stringify(values) !== first.current;
}

function DiscardConfirm({onDiscard}: {onDiscard: () => void}) {
  const close = useCloseSheet();
  return (
    <div className="action-sheet">
      <div className="action-head"><strong>{t('Bỏ thay đổi?')}</strong><p>{t('Nội dung bạn vừa nhập sẽ không được lưu.')}</p></div>
      <div className="action-group">
        <button type="button" className="danger" onClick={() => { close(); onDiscard(); }}>{t('Bỏ thay đổi')}</button>
      </div>
      <button type="button" className="action-cancel" onClick={close}>{t('Tiếp tục nhập')}</button>
    </div>
  );
}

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
  const panel = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  const sheets = useSheets();
  const dirty = useRef(false);
  const request = useCallback(() => {
    if (!dirty.current) return onClose();
    sheets.open(<DiscardConfirm onDiscard={() => { dirty.current = false; onClose(); }} />, {compact: true});
  }, [onClose, sheets]);
  const guard = useMemo(() => ({setDirty: (value: boolean) => { dirty.current = value; }, request}), [request]);
  const requestRef = useRef(request);
  requestRef.current = request;
  useEffect(() => {
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
    return () => cancelAnimationFrame(frame);
  }, []);
  useEffect(() => {
    if (depth !== 0 || item.closing) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') request(); };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [depth, item.closing, request]);

  // Pull down anywhere to dismiss, like iOS sheets: the gesture starts when the content is
  // scrolled to the top and the finger moves down; otherwise the content scrolls as usual.
  useEffect(() => {
    const element = panel.current;
    if (!element) return;
    let start: {x: number; y: number; t: number} | null = null;
    let scroller: HTMLElement | null = null;
    let mode: 'drag' | 'none' | null = null;
    let dy = 0;
    let frame = 0;
    const samples: {y: number; t: number}[] = [];
    const paint = () => {
      frame = 0;
      element.style.transform = `translate3d(0, ${dy}px, 0)`;
      if (backdrop.current) backdrop.current.style.opacity = String(Math.max(0, 1 - dy / (element.offsetHeight || 600)));
    };
    const reset = (animate: boolean) => {
      element.style.transition = animate ? 'transform 0.3s cubic-bezier(0.25, 1, 0.5, 1)' : '';
      element.style.transform = '';
      if (backdrop.current) {
        backdrop.current.style.transition = animate ? 'opacity 0.3s ease' : '';
        backdrop.current.style.opacity = '';
      }
    };
    const onStart = (event: TouchEvent) => {
      const target = event.target as HTMLElement;
      if (event.touches.length !== 1 || target.closest('input, textarea, select, .keypad, .photo-zoom, .no-drag')) {
        start = null;
        return;
      }
      start = {x: event.touches[0].clientX, y: event.touches[0].clientY, t: performance.now()};
      scroller = target.closest('.sheet-body');
      mode = null;
      dy = 0;
      samples.length = 0;
    };
    const onMove = (event: TouchEvent) => {
      if (!start || mode === 'none') return;
      const y = event.touches[0].clientY;
      const moveY = y - start.y;
      const moveX = event.touches[0].clientX - start.x;
      if (!mode) {
        if (Math.hypot(moveX, moveY) < 6) return;
        const atTop = !scroller || scroller.scrollTop <= 0;
        mode = moveY > 0 && Math.abs(moveY) > Math.abs(moveX) && atTop ? 'drag' : 'none';
        if (mode === 'none') return;
        start.y = y;
        element.style.transition = 'none';
        if (backdrop.current) backdrop.current.style.transition = 'none';
      }
      event.preventDefault();
      dy = Math.max(0, y - start.y);
      samples.push({y, t: performance.now()});
      if (samples.length > 5) samples.shift();
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const onEnd = () => {
      if (!start) return;
      const dragging = mode === 'drag';
      start = null;
      mode = null;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      if (!dragging) return;
      const first = samples[0], last = samples[samples.length - 1];
      const velocity = first && last ? (last.y - first.y) / Math.max(1, last.t - first.t) : 0;
      const far = dy > Math.min(140, element.offsetHeight * 0.25) || velocity > 0.5;
      if (far && dirty.current) {
        // Unsaved input: spring back and ask instead of throwing it away.
        reset(true);
        requestRef.current();
      } else if (far) {
        // Finish the slide from where the finger left it.
        element.style.transition = 'transform 0.24s cubic-bezier(0.3, 0.6, 0.4, 1)';
        element.style.transform = 'translate3d(0, 105%, 0)';
        if (backdrop.current) {
          backdrop.current.style.transition = 'opacity 0.24s ease';
          backdrop.current.style.opacity = '0';
        }
        requestRef.current();
      } else {
        reset(true);
      }
    };
    element.addEventListener('touchstart', onStart, {passive: true});
    element.addEventListener('touchmove', onMove, {passive: false});
    element.addEventListener('touchend', onEnd);
    element.addEventListener('touchcancel', onEnd);
    return () => {
      element.removeEventListener('touchstart', onStart);
      element.removeEventListener('touchmove', onMove);
      element.removeEventListener('touchend', onEnd);
      element.removeEventListener('touchcancel', onEnd);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  const visible = shown && !item.closing;
  const className = ['sheet', item.options.full && 'sheet-full', item.options.compact && 'sheet-compact', depth > 0 && 'sheet-behind'].filter(Boolean).join(' ');
  return (
    <div className={`sheet-layer ${visible ? 'visible' : ''}`} role="presentation">
      <div ref={backdrop} className="sheet-backdrop" onClick={request} />
      <div ref={panel} className={className} role="dialog" aria-modal="true">
        <div className="sheet-grabber" aria-hidden="true" />
        <GuardContext.Provider value={guard}>{item.node}</GuardContext.Provider>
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
