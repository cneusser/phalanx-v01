import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './index.css';
// Die Regel für den angemeldeten Bereich (v0.531). Sie greift nur unterhalb
// von .flaeche und lässt die öffentlichen Seiten unberührt.
import './styles/arbeitsflaeche.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
