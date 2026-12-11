import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './index.css';
// Die Marke gilt fuer die oeffentlichen Seiten und liefert die Werte, auf die
// auch die Arbeitsflaeche zeigt. Sie wird hier geladen und nicht beilaeufig in
// einer einzelnen Seite (v0.536).
import './styles/marke.css';
// Die Regel für den angemeldeten Bereich (v0.531). Sie greift nur unterhalb
// von .flaeche und lässt die öffentlichen Seiten unberührt.
import './styles/arbeitsflaeche.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
