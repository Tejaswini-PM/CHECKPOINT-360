import React from 'react';
import ReactDOM from 'react-dom/client';
import './i18n/i18n';
import App from './App';
import { AuthProvider } from './context/AuthContext';
import { TrackingProvider } from './context/TrackingContext';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AuthProvider>
      <TrackingProvider>
        <App />
      </TrackingProvider>
    </AuthProvider>
  </React.StrictMode>
);
