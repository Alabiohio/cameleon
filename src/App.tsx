import React, { useCallback, useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { ChevronDown, ChevronUp, RotateCcw } from 'lucide-react';
import { RealChameleonScene } from './scene/RealChameleonScene';
import { CHAMELEON_PALETTES } from './scene/palette';
import {
  createInitialSharedState,
  type ChameleonSharedState,
  type InteractionEvent,
} from './scene/types';

gsap.registerPlugin(ScrollTrigger);

interface ChapterData {
  id: string;
  index: string;
  kicker: string;
  title: string;
  copy: string;
  align: 'left' | 'right';
}

const CHAPTERS: ChapterData[] = [
  {
    id: 'canopy',
    index: '01',
    kicker: 'Furcifer pardalis',
    title: 'Living pigment in motion',
    copy: 'Scroll to guide the chameleon along its mossy perch. Move your cursor, tap any scale, or press and hold its flank to wake an instinctive response.',
    align: 'left',
  },
  {
    id: 'chromatics',
    index: '02',
    kicker: 'Structural color',
    title: 'Nanocrystals beneath every bead',
    copy: 'As tension shifts, lattices of guanine crystals widen and tighten beneath the dermis—gliding seamlessly from canopy emerald to lagoon turquoise.',
    align: 'right',
  },
  {
    id: 'optics',
    index: '03',
    kicker: 'Independent vision',
    title: 'Two turrets, one horizon',
    copy: 'Each conical eyelid aims autonomously in three-dimensional space. Tap either eye to pull its focus directly toward your touch.',
    align: 'left',
  },
  {
    id: 'gait',
    index: '04',
    kicker: 'Arboreal stride',
    title: 'Deliberate balance on the limb',
    copy: 'Fused zygodactyl pincers clasp the bark in alternating pairs. Scroll backward at any moment to reverse every step and ripple in time.',
    align: 'right',
  },
  {
    id: 'coil',
    index: '05',
    kicker: 'Prehensile coil',
    title: 'An anchor shaped by geometry',
    copy: 'Eighteen articulated segments wind into a tight logarithmic spiral beneath the branch. Tap the tail to release or recoil it on command.',
    align: 'left',
  },
];

interface ScreenRipple {
  id: number;
  x: number;
  y: number;
  color: string;
}

export default function App() {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const sharedStateRef = useRef<ChameleonSharedState>(createInitialSharedState());
  const progressBarRef = useRef<HTMLDivElement>(null);
  const toastTimerRef = useRef<number | null>(null);
  const rippleIdRef = useRef(0);

  const [activeSwatch, setActiveSwatch] = useState(CHAMELEON_PALETTES[0].hexSwatch);
  const [activePaletteName, setActivePaletteName] = useState(CHAMELEON_PALETTES[0].name);
  const [activeChapterId, setActiveChapterId] = useState<string>('canopy');
  const [resetSignal, setResetSignal] = useState(0);
  const [hintsOpen, setHintsOpen] = useState(true);
  const [toast, setToast] = useState<{ label: string; color: string; id: number } | null>(null);
  const [ripples, setRipples] = useState<ScreenRipple[]>([]);

  // Check prefers-reduced-motion
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    sharedStateRef.current.reducedMotion = mq.matches;
    const onChange = (e: MediaQueryListEvent) => {
      sharedStateRef.current.reducedMotion = e.matches;
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Wire GSAP ScrollTrigger scrubbing the full 5-chapter journey
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const ctx = gsap.context(() => {
      ScrollTrigger.create({
        trigger: container,
        start: 'top top',
        end: 'bottom bottom',
        scrub: 0.45,
        onUpdate: (self) => {
          const p = self.progress;
          sharedStateRef.current.scrollProgress = p;
          if (progressBarRef.current) {
            progressBarRef.current.style.transform = `scaleX(${p.toFixed(4)})`;
          }
          const idx = Math.min(
            CHAPTERS.length - 1,
            Math.floor(p * CHAPTERS.length + 0.12)
          );
          setActiveChapterId(CHAPTERS[idx].id);
        },
      });
    }, container);

    return () => ctx.revert();
  }, []);

  const handleInteraction = useCallback((evt: Omit<InteractionEvent, 'id'>) => {
    const nextId = ++rippleIdRef.current;
    setToast({ label: evt.label, color: evt.color, id: nextId });

    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast((curr) => (curr && curr.id === nextId ? null : curr));
    }, 2400);

    if (typeof evt.screenX === 'number' && typeof evt.screenY === 'number') {
      const r: ScreenRipple = {
        id: nextId,
        x: evt.screenX,
        y: evt.screenY,
        color: evt.color,
      };
      setRipples((prev) => [...prev.slice(-3), r]);
      window.setTimeout(() => {
        setRipples((prev) => prev.filter((item) => item.id !== nextId));
      }, 720);
    }
  }, []);

  const handleSwatchUpdate = useCallback((hex: string, name: string) => {
    setActiveSwatch(hex);
    setActivePaletteName(name);
  }, []);

  const scrollToChapter = (id: string) => {
    const el = document.getElementById(`chapter-${id}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const handleReset = () => {
    setResetSignal((n) => n + 1);
  };

  return (
    <div className="relative min-h-screen w-full text-[#f4f3ee]">
      {/* Fixed Full-Viewport Real Chameleon 3D Scene (completely unobstructed center) */}
      <RealChameleonScene
        sharedStateRef={sharedStateRef}
        onInteraction={handleInteraction}
        onSwatchUpdate={handleSwatchUpdate}
        resetSignal={resetSignal}
      />

      {/* Ephemeral Screen Touch Ripples */}
      {ripples.map((r) => (
        <div
          key={r.id}
          className="touch-ripple z-20 h-14 w-14 border"
          style={{
            left: `${r.x}px`,
            top: `${r.y}px`,
            borderColor: r.color,
            boxShadow: `0 0 18px ${r.color}44`,
          }}
          aria-hidden="true"
        />
      ))}

      {/* Minimal 3-Zone Top Bar (Zero pills, no backdrop-filter over WebGL) */}
      <header
        className="fixed top-0 left-0 right-0 z-30 flex items-center justify-between gap-8 px-6 py-4 md:px-10"
        style={{ backgroundColor: 'rgba(11, 17, 15, 0.72)' }}
      >
        {/* Zone 1: Single text element wordmark */}
        <a
          href="#chapter-canopy"
          onClick={(e) => {
            e.preventDefault();
            scrollToChapter('canopy');
          }}
          className="font-display text-xl font-normal tracking-tight text-[#f4f3ee] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#38d9c4]"
        >
          Furcifer
        </a>

        {/* Zone 2: 4 concise single-line text nav links */}
        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#b5c2ba]">
          {[
            { id: 'canopy', label: 'Canopy' },
            { id: 'chromatics', label: 'Chromatics' },
            { id: 'optics', label: 'Optics' },
            { id: 'coil', label: 'Coil' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => scrollToChapter(item.id)}
              className={`whitespace-nowrap shrink-0 border-b pb-0.5 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#38d9c4] ${
                activeChapterId === item.id
                  ? 'border-[#f4f3ee] text-[#f4f3ee]'
                  : 'border-transparent hover:text-[#f4f3ee]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-2 rounded-md border border-white/15 bg-white/5 px-4 py-2 text-xs font-medium text-[#f4f3ee] transition-colors hover:bg-white/12 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38d9c4]"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reset Pose</span>
          </button>
        </div>

        {/* Hairline Scroll Progress Track tinted to the live chameleon pigment */}
        <div
          className="absolute bottom-0 left-0 right-0 h-[2px] bg-white/10"
          aria-hidden="true"
        >
          <div
            ref={progressBarRef}
            className="h-full w-full origin-left"
            style={{
              transform: 'scaleX(0)',
              backgroundColor: activeSwatch,
              transition: 'background-color 350ms ease',
            }}
          />
        </div>
      </header>

      {/* Scroll-Driven Editorial Chapters — pointer-events-none lets user tap/swipe/hold the 3D chameleon everywhere */}
      <main
        ref={scrollContainerRef}
        className="relative z-10 pointer-events-none w-full"
      >
        {CHAPTERS.map((chapter, i) => {
          const isHero = i === 0;
          const alignClass =
            chapter.align === 'right'
              ? 'md:ml-auto md:text-right md:items-end'
              : 'md:mr-auto md:text-left md:items-start';

          return (
            <section
              key={chapter.id}
              id={`chapter-${chapter.id}`}
              className={`flex min-h-[100svh] w-full flex-col justify-end px-6 pb-28 pt-24 md:px-12 md:pb-24 ${
                isHero ? 'justify-end' : 'justify-end md:justify-center'
              }`}
            >
              <div
                className={`flex max-w-md flex-col gap-3 rounded-lg p-5 md:max-w-lg ${alignClass}`}
                style={{
                  background:
                    'linear-gradient(180deg, rgba(11,17,15,0.0) 0%, rgba(11,17,15,0.58) 100%)',
                }}
              >
                {/* Clean unboxed editorial metadata */}
                <div
                  className={`flex items-center gap-2 font-mono text-xs tracking-wide text-[#a8b6ae] tabular-nums ${
                    chapter.align === 'right' ? 'md:justify-end' : ''
                  }`}
                >
                  {isHero && (
                    <>
                      <span style={{ color: activeSwatch }}>{activePaletteName}</span>
                    </>
                  )}
                </div>

                <h1
                  className={`font-display font-normal leading-[1.08] tracking-tight text-[#f4f3ee] ${
                    isHero
                      ? 'text-[clamp(2.25rem,4.5vw,3.85rem)]'
                      : 'text-[clamp(1.85rem,3.4vw,3rem)]'
                  }`}
                  style={{ textWrap: 'balance' }}
                >
                  {chapter.title}
                </h1>

                <p className="max-w-[44ch] text-sm leading-relaxed text-[#c6d1ca] md:text-[15px]">
                  {chapter.copy}
                </p>

                {isHero && (
                  <div className="pointer-events-auto mt-2 flex items-center gap-5">
                    <button
                      type="button"
                      onClick={() => scrollToChapter('chromatics')}
                      className="inline-flex items-center gap-2 border-b border-[#f4f3ee]/60 pb-1 text-xs font-medium text-[#f4f3ee] transition-colors hover:border-[#f4f3ee] cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <span>Explore sequence</span>
                      <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <span className="text-xs text-[#95a49c] tabular-nums">
                      {activePaletteName}
                    </span>
                  </div>
                )}
              </div>
            </section>
          );
        })}
         <footer className="mx-auto mt-20 flex text-[14px] w-full max-w-[1440px] flex-col items-center justify-between gap-4 pt-10 text-[#98a696] sm:flex-row px-10 pb-10">
            <p>
              &copy; 2026{' '}
              <a
                href="https://oheo.site"
                target="_blank"
                rel="noreferrer"
                className="pointer-events-auto transition-colors underline hover:text-[#f4f3ee] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38d9c4]"
              >
                OHEO LTD
              </a>
              . All rights reserved <span aria-hidden="true">·</span> RC 10052491
            </p>   
          </footer>
      </main>

      {/* Collapsible Bottom Interaction Dock (Zero viewport center occlusion, solid dark surface for fast GL) */}
      <div className="fixed bottom-4 left-1/2 z-30 flex -translate-x-1/2 flex-col items-center gap-2 max-w-[94vw]">
        {/* Transient Single-Line Feedback Toast */}
        {toast && (
          <div
            className="flex items-center gap-2 rounded-md border border-white/12 px-3.5 py-1.5 text-xs font-medium text-[#f4f3ee] whitespace-nowrap"
            style={{ backgroundColor: 'rgba(11, 17, 15, 0.90)' }}
            role="status"
            aria-live="polite"
          >
            <span
              className="inline-block h-2 w-2 rounded-full shrink-0"
              style={{ backgroundColor: toast.color }}
              aria-hidden="true"
            />
            <span>{toast.label}</span>
          </div>
        )}

        <div className="flex flex-col items-center">
          <button
            type="button"
            onClick={() => setHintsOpen((v) => !v)}
            className="flex items-center gap-1.5 rounded-t-md border border-b-0 border-white/12 px-3 py-1 text-[11px] font-medium text-[#a8b6ae] transition-colors hover:text-[#f4f3ee] cursor-pointer whitespace-nowrap shrink-0"
            style={{ backgroundColor: 'rgba(11, 17, 15, 0.84)' }}
            aria-expanded={hintsOpen}
          >
            {hintsOpen ? (
              <>
                <ChevronDown className="h-3 w-3" aria-hidden="true" />
                <span>Hide Controls</span>
              </>
            ) : (
              <>
                <ChevronUp className="h-3 w-3" aria-hidden="true" />
                <span>Show Controls</span>
              </>
            )}
          </button>

          {hintsOpen && (
            <div
              className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 rounded-lg border border-white/12 px-4 py-2 text-[11px] text-[#c1ccc5] md:flex-nowrap md:text-xs"
              style={{ backgroundColor: 'rgba(11, 17, 15, 0.88)' }}
            >
              <span className="whitespace-nowrap">Tap body to ripple color</span>
              <span className="text-white/20 hidden sm:inline" aria-hidden="true">·</span>
              <span className="whitespace-nowrap">Hold body to inflate</span>
              <span className="text-white/20 hidden sm:inline" aria-hidden="true">·</span>
              <span className="whitespace-nowrap">Swipe horizontally to turn head</span>
              <span className="text-white/20 hidden sm:inline" aria-hidden="true">·</span>
              <span className="whitespace-nowrap">Tap eyes or tail</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
