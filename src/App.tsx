import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { EVENTS } from "./data/events";

const ParticleFigure = lazy(() => import("./components/ParticleFigure"));

/** True when the user prefers reduced motion (CSS media query equivalent). */
function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** Duration of the reel travel, in ms. */
const REEL_MS = 700;

/** Wheel accumulator threshold (pixels). */
const WHEEL_THRESHOLD = 100;
/** Wheel pause threshold (ms) — reset accumulator if gap exceeds this. */
const WHEEL_PAUSE = 250;
/** Touch swipe threshold (pixels). */
const TOUCH_THRESHOLD = 48;

/**
 * Step 1 (static layout mock): one screen = one event. The card and the
 * figure slot alternate sides of the central line. Clicking a timeline
 * diamond provisionally switches the event so both layouts can be reviewed;
 * wheel/scroll navigation and the 3D particle layer arrive in later steps.
 */
export default function App() {
  const [activeIndex, setActiveIndex] = useState(0);
  const [replayKey, setReplayKey] = useState(0);
  const [overFigure, setOverFigure] = useState(false);
  const overFigureRef = useRef(false);
  /** Ref to the black-hole dot that replaces the cursor on the whole page. */
  const blackHoleRef = useRef<HTMLDivElement | null>(null);
  /** Event that is currently leaving the card, or null on first load. */
  const [leaving, setLeaving] = useState<{
    event: (typeof EVENTS)[number];
    dir: "forward" | "back";
    id: number;
  } | null>(null);

  const event = EVENTS[activeIndex];

  const leavingTimer = useRef<number | null>(null);
  const leavingId = useRef(0);
  const selectRef = useRef<(index: number) => void>(null!);

  // Ref-mirrors of state read inside the timer callback (avoid stale closures).
  const activeIndexRef = useRef(activeIndex);
  const pendingRef = useRef<number | null>(null);
  const leavingRef = useRef(leaving);
  leavingRef.current = leaving;

  // Coalescing: timestamp of the last select() call, and a timer that defers
  // the queued start until a 650ms silence window has elapsed since that call.
  const lastSelectTimeRef = useRef(0);
  const silenceTimer = useRef<number | null>(null);

  // Wheel accumulator: persists across effect re-creations so a continuous
  // scroll isn't reset when activeIndex changes.
  const scrollAccumRef = useRef(0);
  const lastWheelTimeRef = useRef(0);
  /** Direction of the last wheel event: +1, -1, or 0. */
  const lastScrollDirRef = useRef(0);

  /** Start the queued transition to pendingRef, if any, from the current date.
   *  Re-checks the silence window before starting: if now < lastSelect+650,
   *  reschedule itself for the remainder instead of starting. */
  const startPending = () => {
    const pending = pendingRef.current;
    if (pending === null || pending === activeIndexRef.current) return;

    // Coalescing guard: defer until the silence window has elapsed.
    const silenceEnd = lastSelectTimeRef.current + 650;
    const delay = silenceEnd - Date.now();
    if (delay > 0) {
      if (silenceTimer.current) window.clearTimeout(silenceTimer.current);
      silenceTimer.current = window.setTimeout(() => {
        silenceTimer.current = null;
        startPending();
      }, delay);
      return;
    }

    const pendingDir = pending > activeIndexRef.current ? "forward" : "back";
    const pendingId = ++leavingId.current;
    const finishedIndex = activeIndexRef.current;
    activeIndexRef.current = pending;
    setLeaving({ event: EVENTS[finishedIndex], dir: pendingDir, id: pendingId });
    setActiveIndex(pending);
    pendingRef.current = null;

    if (leavingTimer.current) window.clearTimeout(leavingTimer.current);
    leavingTimer.current = window.setTimeout(() => finishHandler(pendingId), REEL_MS + 120);
  };

  /** Resolve pending after an animation finishes: start now if the silence
   *  window has elapsed, otherwise schedule startPending for lastSelect+650. */
  const resolvePending = () => {
    const pending = pendingRef.current;
    if (pending === null || pending === activeIndexRef.current) return;

    const silenceEnd = lastSelectTimeRef.current + 650;
    const delay = silenceEnd - Date.now();
    if (delay > 0) {
      if (silenceTimer.current) window.clearTimeout(silenceTimer.current);
      silenceTimer.current = window.setTimeout(() => {
        silenceTimer.current = null;
        startPending();
      }, delay);
    } else {
      startPending();
    }
  };

  /** Start an animation directly, bypassing the pending queue. */
  const startAnimation = (index: number) => {
    const prevIndex = activeIndexRef.current;
    const dir = index > prevIndex ? "forward" : "back";
    const id = ++leavingId.current;
    setLeaving({ event: EVENTS[prevIndex], dir, id });
    activeIndexRef.current = index;
    setActiveIndex(index);

    if (leavingTimer.current) window.clearTimeout(leavingTimer.current);
    leavingTimer.current = window.setTimeout(() => finishHandler(id), REEL_MS + 120);
  };

  /** Single finish-handler for every animation (immediate and queued). */
  const finishHandler = (id: number) => {
    setLeaving((cur) => (cur && cur.id === id ? null : cur));
    leavingRef.current = null; // Sync mirror so branches reading it see completed state.
    resolvePending();

    // After pending is resolved (or if there was none), check the wheel
    // direction: if the scroll stream is still alive, start one step.
    if (pendingRef.current === null) {
      const now = Date.now();
      const alive = now - lastWheelTimeRef.current <= 700;
      const dir = lastScrollDirRef.current;
      if (alive && dir !== 0) {
        const next = activeIndexRef.current + dir;
        if (next >= 0 && next < EVENTS.length) {
          startAnimation(next);
          lastScrollDirRef.current = 0;
          scrollAccumRef.current = 0;
        }
      } else {
        lastScrollDirRef.current = 0;
        scrollAccumRef.current = 0;
      }
    }
  };

  const select = (index: number) => {
    lastSelectTimeRef.current = Date.now();

    // Reduced motion: no reel animation, no pending queue — switch instantly.
    if (prefersReducedMotion()) {
      pendingRef.current = null;
      if (silenceTimer.current) {
        window.clearTimeout(silenceTimer.current);
        silenceTimer.current = null;
      }
      if (index !== activeIndexRef.current) {
        activeIndexRef.current = index;
        setActiveIndex(index);
      }
      return;
    }

    if (index === activeIndexRef.current) {
      // Click on the already-animating target: reset pending and cancel any
      // scheduled start.
      pendingRef.current = null;
      if (silenceTimer.current) {
        window.clearTimeout(silenceTimer.current);
        silenceTimer.current = null;
      }
      return;
    }

    // If an animation is already running, queue the target instead of
    // interrupting. Last click during an animation wins.
    if (leavingRef.current !== null) {
      pendingRef.current = index;
      return;
    }

    // No animation, but a pending target is waiting in the silence window:
    // update pending and reschedule the silence timer instead of starting now.
    if (silenceTimer.current !== null || pendingRef.current !== null) {
      pendingRef.current = index;
      if (silenceTimer.current) window.clearTimeout(silenceTimer.current);
      silenceTimer.current = window.setTimeout(() => {
        silenceTimer.current = null;
        startPending();
      }, lastSelectTimeRef.current + 650 - Date.now());
      return;
    }

    // No animation and no pending: start immediately.
    startAnimation(index);
  };
  selectRef.current = select;

  // Clear any pending reel/silence timers on unmount to avoid a stray setState.
  useEffect(() => {
    return () => {
      if (leavingTimer.current) window.clearTimeout(leavingTimer.current);
      if (silenceTimer.current) window.clearTimeout(silenceTimer.current);
    };
  }, []);

  // Show the black-hole dot whenever the mouse/pen pointer is inside the
  // window (desktop, fine pointers). The dot replaces the native cursor on
  // the whole page. State changes only on false->true transitions.
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function" ||
      !window.matchMedia("(pointer: fine)").matches
    ) {
      return;
    }

    const onPointerMove = (e: PointerEvent) => {
      if (window.innerWidth <= 1024) return;
      if (e.pointerType !== "mouse" && e.pointerType !== "pen") return;

      const x = e.clientX;
      const y = e.clientY;

      // Directly move the black-hole dot on every pointer move (no setState).
      if (blackHoleRef.current) {
        blackHoleRef.current.style.transform =
          `translate(${x}px, ${y}px) translate(-50%, -50%)`;
      }

      if (!overFigureRef.current) {
        overFigureRef.current = true;
        setOverFigure(true);
      }
    };

    const deactivate = () => {
      if (overFigureRef.current) {
        overFigureRef.current = false;
        setOverFigure(false);
      }
    };

    const onPointerLeave = deactivate;
    const onBlur = deactivate;

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("pointerleave", onPointerLeave);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerleave", onPointerLeave);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  // Wheel navigation
  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      const now = Date.now();
      e.preventDefault();

      // Normalize deltaMode
      let delta = e.deltaY;
      if (e.deltaMode === 1) delta *= 33; // lines
      else if (e.deltaMode === 2) delta *= window.innerHeight; // pages

      // Reset accumulator if pause > WHEEL_PAUSE
      if (now - lastWheelTimeRef.current > WHEEL_PAUSE) scrollAccumRef.current = 0;
      lastWheelTimeRef.current = now;

      const dir = delta > 0 ? 1 : delta < 0 ? -1 : 0;

      // If an animation is running or a silence wait is active, just update
      // direction and time, don't accumulate.
      if (leavingRef.current !== null || silenceTimer.current !== null) {
        lastScrollDirRef.current = dir;
        return;
      }

      scrollAccumRef.current += delta;
      lastScrollDirRef.current = dir;

      // No animation: check threshold and start.
      if (Math.abs(scrollAccumRef.current) >= WHEEL_THRESHOLD) {
        const sign = scrollAccumRef.current > 0 ? 1 : -1;
        const effectiveIndex = pendingRef.current ?? activeIndexRef.current;
        const next = effectiveIndex + sign;
        if (next >= 0 && next < EVENTS.length) {
          selectRef.current!(next);
          scrollAccumRef.current = 0;
          lastScrollDirRef.current = 0;
        }
      }
    };

    window.addEventListener("wheel", onWheel, { passive: false });
    return () => window.removeEventListener("wheel", onWheel);
  }, []);

  // Touch navigation
  useEffect(() => {
    let startY = 0;

    const onTouchStart = (e: TouchEvent) => {
      startY = e.touches[0].clientY;
    };

    const onTouchMove = (e: TouchEvent) => {
      e.preventDefault();
    };

    const onTouchEnd = (e: TouchEvent) => {
      const endY = e.changedTouches[0].clientY;
      const dy = startY - endY;
      const effectiveIndex = pendingRef.current ?? activeIndexRef.current;
      if (dy >= TOUCH_THRESHOLD) {
        const next = effectiveIndex + 1;
        if (next < EVENTS.length) selectRef.current!(next);
      } else if (dy <= -TOUCH_THRESHOLD) {
        const next = effectiveIndex - 1;
        if (next >= 0) selectRef.current!(next);
      }
    };

    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    return () => {
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
    };
  }, []);

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const effectiveIndex = pendingRef.current ?? activeIndexRef.current;
      let next = effectiveIndex;
      let handled = false;

      switch (e.key) {
        case "ArrowDown":
        case "ArrowRight":
        case "PageDown":
        case " ":
          next = effectiveIndex + 1;
          handled = true;
          break;
        case "ArrowUp":
        case "ArrowLeft":
        case "PageUp":
          next = effectiveIndex - 1;
          handled = true;
          break;
        case "Home":
          next = 0;
          handled = true;
          break;
        case "End":
          next = EVENTS.length - 1;
          handled = true;
          break;
      }

      if (handled && next >= 0 && next < EVENTS.length && next !== effectiveIndex) {
        e.preventDefault();
        selectRef.current!(next);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <main
      className="stage"
      data-side="card-right"
      style={{ "--accent": event.accent } as React.CSSProperties}
    >
      <header className="masthead">
        <p className="masthead__title">Хроника изобретений</p>
        <p className="masthead__count">
          {String(activeIndex + 1).padStart(2, "0")} / {EVENTS.length}
        </p>
      </header>

      {/* Figure slot: replaced by the full-screen WebGL canvas in step 3. */}
      <Suspense fallback={null}>
        <ParticleFigure figure={event.figure} replayKey={replayKey} />
      </Suspense>

      {/* Glass card with the event. Content is a vertical reel: a fixed-height
          viewport with a strip of cells that travels as one piece. */}
      <article className="card">
        <div className={`card__viewport${leaving ? " card__viewport--animating" : ""}`}>
          <div
            className={`card__reel${
              leaving ? ` card__reel--${leaving.dir}` : ""
            }`}
            key={leaving ? leaving.id : "single"}
          >
            {/* For back direction, order is [new, old] so reel-back starts at
                translateY(-320px) showing the old cell and travels down to
                translateY(0) showing the new one — no jump after timer. */}
            {leaving && leaving.dir === "back" && (
              <div
                className="card__cell"
                style={{ "--accent": event.accent } as React.CSSProperties}
              >
                <p className="card__date">{event.dateLabel}</p>
                <h1 className="card__title">{event.title}</h1>
                <p className="card__author">{event.author}</p>
                <p className="card__description">{event.description}</p>
                <p className="card__place">{event.place}</p>
              </div>
            )}
            {leaving && (
              <div
                className="card__cell"
                aria-hidden="true"
                style={{ "--accent": leaving.event.accent } as React.CSSProperties}
              >
                <p className="card__date">{leaving.event.dateLabel}</p>
                <h1 className="card__title">{leaving.event.title}</h1>
                <p className="card__author">{leaving.event.author}</p>
                <p className="card__description">{leaving.event.description}</p>
                <p className="card__place">{leaving.event.place}</p>
              </div>
            )}
            {!(leaving && leaving.dir === "back") && (
              <div
                className="card__cell"
                style={{ "--accent": event.accent } as React.CSSProperties}
              >
                <p className="card__date">{event.dateLabel}</p>
                <h1 className="card__title">{event.title}</h1>
                <p className="card__author">{event.author}</p>
                <p className="card__description">{event.description}</p>
                <p className="card__place">{event.place}</p>
              </div>
            )}
          </div>
        </div>
      </article>

      {/* Central vertical timeline. */}
      <nav className="timeline" aria-label="События по хронологии">
        <span className="timeline__line" aria-hidden="true" />
        <span
          className="timeline__progress"
          aria-hidden="true"
          style={{
            height: `${(activeIndex / (EVENTS.length - 1)) * 82}%`,
          }}
        />
        {EVENTS.map((item, index) => {
          const isActive = index === activeIndex;
          return (
            <button
              key={item.figure}
              type="button"
              className={`timeline__node${isActive ? " is-active" : ""}`}
              style={
                {
                  top: `${9 + (index * 82) / (EVENTS.length - 1)}%`,
                  "--accent": item.accent,
                } as React.CSSProperties
              }
              aria-label={`${item.dateLabel} — ${item.title}`}
              aria-current={isActive ? "true" : undefined}
              onClick={() => select(index)}
            >
              {item.yearShort}
            </button>
          );
        })}
      </nav>

      <footer className="hint">
        <span className="hint__wheel" aria-hidden="true" />
        <span className="hint__desktop">Листайте, чтобы двигаться во времени</span>
        <span className="hint__mobile">Смахните вверх или вниз — листайте во времени</span>
      </footer>

      <a className="credit" href="https://danyatochka.ru" target="_blank" rel="noreferrer">
        сделано danyatochka.ru
      </a>

      <button
        className="replay-btn"
        onClick={() => setReplayKey((k) => k + 1)}
        aria-label="Пересобрать фигуру"
      >
        ↺
      </button>

      {/* Black-hole dot that replaces the cursor on the whole page. */}
      <div
        ref={blackHoleRef}
        className={`blackhole${overFigure ? " blackhole--on" : ""}`}
        aria-hidden="true"
      >
        <span className="blackhole__core" />
      </div>
    </main>
  );
}