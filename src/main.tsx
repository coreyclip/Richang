import React from 'react';
import { createRoot } from 'react-dom/client';
import { closePacks, initPacks, PACK_STATUS } from './data/packs';
import { withTimeout } from './data/packCore';
import '@fontsource-variable/nunito';
import './styles.css';
import './components.css';
import './game.css';
import './boards.css';
import './modes.css';
import './phone.css';
import './tutorial.css';

const root = createRoot(document.getElementById('root')!);
// Developpement seulement : galerie des portraits (?gallery), absente des versions installables.
if (import.meta.env.DEV && location.search.includes('gallery')) {
  import('./dev/Gallery').then(({ Gallery }) => root.render(<Gallery />));
} else {
  // The installed content pack is merged into the game data before App (and the tables it derives) loads.
  // A stuck IndexedDB must never keep the app from starting: give up on the pack after 3 s.
  withTimeout(initPacks(), 3000, PACK_STATUS)
    .then(() => { closePacks(); return import('./App'); })
    .then(({ default: App }) => root.render(
      <React.StrictMode>
        <App />
      </React.StrictMode>,
    ));
}
