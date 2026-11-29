import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Search, X } from 'lucide-react';
import { AppIcon } from '../../sdk/primitives';
import type { SearchSuggestion } from '../../sdk/types';
import type { SearchEngine } from '../../types';

interface SearchWidgetProps {
  engines: SearchEngine[];
  activeEngineId: string;
  defaultEngineId?: string;
  iconOnly: boolean;
  cardless?: boolean;
  guestMode?: boolean;
  onSelectEngine: (id: string) => void;
  onOpenEngineManager: () => void;
  searchAcrossPlugins: (query: string) => SearchSuggestion[];
  onElevatingChange: (elevated: boolean) => void;
  onToast: (msg: string, warn?: boolean) => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
}

interface PopoverPos {
  left: number;
  top?: number;
  bottom?: number;
  width: number;
  maxHeight: number;
}

export function SearchWidget({
  engines,
  activeEngineId,
  defaultEngineId,
  iconOnly,
  cardless = false,
  guestMode = false,
  onSelectEngine,
  onOpenEngineManager,
  searchAcrossPlugins,
  onElevatingChange,
  onToast,
  inputRef,
}: SearchWidgetProps) {
  const [query, setQuery] = useState('');
  const [engineMenuOpen, setEngineMenuOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const [engineMenuPos, setEngineMenuPos] = useState<PopoverPos | null>(null);
  const [suggestionsPos, setSuggestionsPos] = useState<PopoverPos | null>(null);

  const wrapRef = useRef<HTMLDivElement>(null);
  const engineMenuRef = useRef<HTMLDivElement>(null);
  const suggestionsRef = useRef<HTMLDivElement>(null);

  const activeEngine = engines.find((e) => e.id === activeEngineId) || engines[0];
  const resolvedDefaultId =
    defaultEngineId && engines.some((e) => e.id === defaultEngineId)
      ? defaultEngineId
      : engines[0]?.id;
  const trimmed = query.trim();
  const showSuggestions = focused && trimmed.length > 0 && !engineMenuOpen;

  const updatePopoverPositions = useCallback(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const rect = wrap.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const gap = 8;

    if (engineMenuOpen) {
      const width = Math.min(268, Math.max(240, vw - 16));
      const left = Math.max(8, Math.min(rect.left, vw - width - 8));
      const spaceBelow = vh - rect.bottom - gap - 8;
      const spaceAbove = rect.top - gap - 8;
      const estH = Math.min(340, engines.length * 36 + 44);
      const openUp = spaceBelow < estH && spaceAbove > spaceBelow;
      const maxHeight = Math.max(140, Math.min(360, openUp ? spaceAbove : spaceBelow));
      setEngineMenuPos({
        left,
        top: openUp ? undefined : rect.bottom + gap,
        bottom: openUp ? vh - rect.top + gap : undefined,
        width,
        maxHeight,
      });
    }

    if (showSuggestions) {
      const width = Math.min(rect.width, vw - 16);
      const left = Math.max(8, Math.min(rect.left, vw - width - 8));
      const spaceBelow = vh - rect.bottom - gap - 8;
      const spaceAbove = rect.top - gap - 8;
      const openUp = spaceBelow < 180 && spaceAbove > spaceBelow;
      const maxHeight = Math.max(120, Math.min(256, openUp ? spaceAbove : spaceBelow));
      setSuggestionsPos({
        left,
        top: openUp ? undefined : rect.bottom + gap,
        bottom: openUp ? vh - rect.top + gap : undefined,
        width,
        maxHeight,
      });
    }
  }, [engineMenuOpen, engines.length, showSuggestions]);

  useLayoutEffect(() => {
    if (!engineMenuOpen && !showSuggestions) return;
    updatePopoverPositions();
  }, [engineMenuOpen, showSuggestions, updatePopoverPositions]);

  useEffect(() => {
    onElevatingChange(engineMenuOpen || showSuggestions);
    return () => onElevatingChange(false);
  }, [engineMenuOpen, showSuggestions, onElevatingChange]);

  useEffect(() => {
    if (!engineMenuOpen && !showSuggestions) return;
    let raf = 0;
    const onViewportChange = (e: Event) => {
      const t = e.target;
      if (
        t instanceof Node &&
        (engineMenuRef.current?.contains(t) || suggestionsRef.current?.contains(t))
      ) {
        return;
      }
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(updatePopoverPositions);
    };
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [engineMenuOpen, showSuggestions, updatePopoverPositions]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        wrapRef.current?.contains(target) ||
        engineMenuRef.current?.contains(target) ||
        suggestionsRef.current?.contains(target)
      ) {
        return;
      }
      setEngineMenuOpen(false);
      setFocused(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setEngineMenuOpen(false);
      }
    };
    document.addEventListener('click', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('click', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const handleChange = (val: string) => {
    if (engineMenuOpen) setEngineMenuOpen(false);
    const pm = val.match(/^([a-zA-Z]{1,3})\s+(.*)$/);
    if (pm) {
      const matchEng = engines.find((e) => e.key.toLowerCase() === pm[1].toLowerCase());
      if (matchEng && matchEng.id !== activeEngineId) {
        onSelectEngine(matchEng.id);
        setQuery(pm[2]);
        return;
      }
    }
    setQuery(val);
  };

  const executeSearch = () => {
    if (!trimmed) {
      inputRef.current?.focus();
      return;
    }
    if (!activeEngine?.url) {
      onToast('当前为站内检索模式', true);
      return;
    }
    const target = activeEngine.url.replace('{q}', encodeURIComponent(trimmed));
    window.open(target, '_blank', 'noopener,noreferrer');
    setQuery('');
    setFocused(false);
  };

  const suggestions = trimmed ? searchAcrossPlugins(trimmed) : [];
  const portalRoot =
    typeof document !== 'undefined'
      ? wrapRef.current?.closest<HTMLElement>('.orbit-shell') ||
        document.querySelector<HTMLElement>('.orbit-shell') ||
        document.body
      : null;

  return (
    <div ref={wrapRef} className="relative w-full">
      <div
        className={
          cardless
            ? 'px-1.5 py-1 flex items-center gap-2 border-b transition-colors'
            : 'glass rounded-2xl p-1.5 flex items-center gap-2 focus-within:border-[var(--glass-border-hover)]'
        }
        style={
          cardless
            ? {
                borderColor: focused ? 'var(--brand)' : 'rgba(255, 255, 255, 0.42)',
                color: 'var(--hero-ink)',
                textShadow: 'var(--hero-shadow)',
              }
            : undefined
        }
      >
        <button
          type="button"
          onClick={() => setEngineMenuOpen((v) => !v)}
          aria-haspopup="menu"
          aria-expanded={engineMenuOpen}
          title={`${activeEngine?.name || 'Google'} (${activeEngine?.key || 'g'})`}
          className={`h-9 rounded-xl flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
            iconOnly ? 'w-9' : 'pl-2.5 pr-2 gap-1.5 text-xs font-medium'
          }`}
          style={{ background: cardless ? 'rgba(255, 255, 255, 0.14)' : 'var(--pill-bg)' }}
        >
          <AppIcon
            icon={activeEngine?.icon}
            title={activeEngine?.name || 'G'}
            color={activeEngine?.color || '#60a5fa'}
            engineId={activeEngine?.id}
            targetUrl={activeEngine?.url}
            boxClass="w-5 h-5"
            iconClass="w-3.5 h-3.5"
            roundedClass="rounded-md"
          />
          {!iconOnly && (
            <>
              <span className="hidden sm:inline">{activeEngine?.name || 'Google'}</span>
              <ChevronDown
                className={`w-3 h-3 opacity-60 transition-transform duration-150 ${
                  engineMenuOpen ? 'rotate-180' : ''
                }`}
              />
            </>
          )}
        </button>

        <input
          ref={inputRef}
          type="text"
          value={query}
          autoComplete="off"
          placeholder={iconOnly ? `${activeEngine?.name || '搜索'}...` : '搜索...'}
          onChange={(e) => handleChange(e.target.value)}
          onFocus={() => setFocused(true)}
          onKeyDown={(e) => {
            if (e.key === 'Tab') {
              e.preventDefault();
              const idx = engines.findIndex((x) => x.id === activeEngine?.id);
              const next = engines[(idx + 1) % engines.length];
              if (next) onSelectEngine(next.id);
            } else if (e.key === 'Enter') {
              e.preventDefault();
              executeSearch();
            } else if (e.key === 'Escape') {
              setQuery('');
              setFocused(false);
              setEngineMenuOpen(false);
              (e.target as HTMLInputElement).blur();
            }
          }}
          className="flex-1 h-9 bg-transparent text-sm focus:outline-none min-w-0"
          style={{ color: cardless ? 'var(--hero-ink)' : 'var(--ink)' }}
        />

        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              inputRef.current?.focus();
            }}
            className="w-7 h-7 rounded-lg flex items-center justify-center text-xs cursor-pointer"
            style={{ color: cardless ? 'var(--hero-ink-muted)' : 'var(--ink-muted)' }}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}

        <button
          type="button"
          onClick={executeSearch}
          className="h-9 w-9 rounded-xl flex items-center justify-center text-white cursor-pointer hover:opacity-90 shrink-0"
          style={{ background: cardless ? 'rgba(255, 255, 255, 0.16)' : 'var(--brand-solid)' }}
          title="搜索"
        >
          <Search className="w-4 h-4" />
        </button>
      </div>

      {engineMenuOpen &&
        engineMenuPos &&
        portalRoot &&
        createPortal(
          <div
            ref={engineMenuRef}
            data-search-popover="true"
            className="fixed glass-strong rounded-2xl p-1.5 z-[38] pop-in overflow-y-auto space-y-0.5 shadow-2xl"
            style={{
              left: `${engineMenuPos.left}px`,
              top: engineMenuPos.top !== undefined ? `${engineMenuPos.top}px` : undefined,
              bottom: engineMenuPos.bottom !== undefined ? `${engineMenuPos.bottom}px` : undefined,
              width: `${engineMenuPos.width}px`,
              maxHeight: `${engineMenuPos.maxHeight}px`,
            }}
          >
            <div
              className="px-2.5 py-1 flex items-center justify-between text-xs"
              style={{ color: 'var(--ink-muted)' }}
            >
              <span>搜索引擎</span>
              {!guestMode && (
                <button
                  type="button"
                  onClick={() => {
                    setEngineMenuOpen(false);
                    onOpenEngineManager();
                  }}
                  className="hover:underline cursor-pointer"
                  style={{ color: 'var(--brand)' }}
                >
                  管理
                </button>
              )}
            </div>
            {engines.map((e) => {
              const isDefault = e.id === resolvedDefaultId;
              const isActive = e.id === activeEngine?.id;
              return (
                <button
                  key={e.id}
                  type="button"
                  onClick={() => {
                    onSelectEngine(e.id);
                    setEngineMenuOpen(false);
                    inputRef.current?.focus();
                  }}
                  className="w-full px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-2 text-xs cursor-pointer text-left"
                  style={{
                    background: isActive ? 'var(--pill-hover)' : 'transparent',
                  }}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <AppIcon
                      icon={e.icon}
                      title={e.name}
                      color={e.color}
                      engineId={e.id}
                      targetUrl={e.url}
                      boxClass="w-5 h-5"
                      iconClass="w-3.5 h-3.5"
                      roundedClass="rounded-md"
                    />
                    <span className="truncate">{e.name}</span>
                    {isDefault && (
                      <span
                        className="px-1.5 py-[1px] rounded text-[10px] leading-tight shrink-0"
                        style={{ background: 'rgba(99, 102, 241, 0.2)', color: 'var(--brand)' }}
                      >
                        默认
                      </span>
                    )}
                  </span>
                  <span className="kbd-chip shrink-0 min-w-[26px] text-center">{e.key}</span>
                </button>
              );
            })}
          </div>,
          portalRoot,
        )}

      {showSuggestions &&
        suggestionsPos &&
        portalRoot &&
        createPortal(
          <div
            ref={suggestionsRef}
            data-search-popover="true"
            className="fixed glass-strong rounded-2xl p-1.5 z-[38] pop-in overflow-y-auto space-y-0.5 shadow-2xl"
            style={{
              left: `${suggestionsPos.left}px`,
              top: suggestionsPos.top !== undefined ? `${suggestionsPos.top}px` : undefined,
              bottom: suggestionsPos.bottom !== undefined ? `${suggestionsPos.bottom}px` : undefined,
              width: `${suggestionsPos.width}px`,
              maxHeight: `${suggestionsPos.maxHeight}px`,
            }}
          >
            {suggestions.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  s.action();
                  setQuery('');
                  setFocused(false);
                }}
                className="w-full px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-xs orbit-hover cursor-pointer text-left"
              >
                <span className="flex items-center gap-2 min-w-0">
                  {s.icon !== undefined ? (
                    <AppIcon
                      icon={s.icon}
                      title={s.title}
                      color={s.color}
                      boxClass="w-5 h-5"
                      iconClass="w-3 h-3"
                      roundedClass="rounded-md"
                    />
                  ) : (
                    <span className="kbd-chip shrink-0">{s.sourceLabel}</span>
                  )}
                  <span className="font-medium truncate">{s.title}</span>
                </span>
                {s.subtitle && (
                  <span
                    className="font-mono truncate max-w-[46%]"
                    style={{ color: 'var(--ink-muted)' }}
                  >
                    {s.subtitle}
                  </span>
                )}
              </button>
            ))}

            {activeEngine?.url && (
              <div className="pt-1 border-t" style={{ borderColor: 'var(--glass-border)' }}>
                <button
                  type="button"
                  onClick={executeSearch}
                  className="w-full px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-xs orbit-hover cursor-pointer text-left"
                >
                  <span className="truncate">
                    {activeEngine.name}：{trimmed}
                  </span>
                  <span className="kbd-chip shrink-0">↵</span>
                </button>
              </div>
            )}
          </div>,
          portalRoot,
        )}
    </div>
  );
}
