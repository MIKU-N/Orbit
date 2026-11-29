import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { installGlobalButtonMotion } from './lib/buttonMotion';
import './index.css';

installGlobalButtonMotion();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
