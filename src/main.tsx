import React from 'react';
import { createRoot } from 'react-dom/client';
import { initPacks } from './data/packs';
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
  initPacks()
    .then(() => import('./App'))
    .then(({ default: App }) => root.render(
      <React.StrictMode>
        <App />
      </React.StrictMode>,
    ));
}
