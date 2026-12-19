'use client';

import { useEffect, useRef, useState } from 'react';

const views = [
  { title: 'Ceremony hall view 1', image: '/photos/ceremony-360-venue.jpg' },
  { title: 'Ceremony hall view 2', image: '/photos/ceremony-360-hall.jpg' },
];

type Panorama = { destroy(): void };
type ViewerWindow = Window & {
  pannellum?: { viewer(container: HTMLElement, config: object): Panorama };
};

export function CeremonyPanorama() {
  const container = useRef<HTMLDivElement>(null);
  const [selected, select] = useState<number | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (selected === null) return;
    let active = true;
    let viewer: Panorama | undefined;
    import('pannellum').then(() => {
      if (!active || !container.current) return;
      const library = (window as ViewerWindow).pannellum;
      if (!library) throw new Error('The panorama viewer could not load.');
      viewer = library.viewer(container.current, {
        type: 'equirectangular',
        panorama: views[selected].image,
        autoLoad: true,
        mouseZoom: false,
        showFullscreenCtrl: true,
        showZoomCtrl: true,
      });
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; viewer?.destroy(); };
  }, [selected]);

  return <section className="content-width section-spacing ceremony-panorama">
    <h2>Look around the ceremony hall.</h2>
    <p>Choose a 360° view, then drag or use the arrow keys to look around.</p>
    <div className="actions">
      {views.map((view, i) => <button key={view.image} type="button"
        className="button button-outline" aria-pressed={selected === i}
        onClick={() => { if (selected !== i) { setError(false); select(i); } }}>{view.title}</button>)}
    </div>
    {selected !== null && !error && <div className="ceremony-panorama-player" ref={container}
      role="region" aria-label={views[selected].title} />}
    {selected !== null && error && <p role="status"><a href={views[selected].image}>Open the panorama image</a>.</p>}
  </section>;
}
