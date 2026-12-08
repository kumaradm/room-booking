import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css'; // <--- ADD THIS LINE FOR STYLING

const root = ReactDOM.createRoot(document.getElementById('root'));
Promise.all([
  import('./App'),
  import('@azure/msal-react'),
  import('./msalConfig')
]).then(([{ default: App }, { MsalProvider }, { msalInstance }]) => {
  root.render(
    <React.StrictMode>
      <MsalProvider instance={msalInstance}>
        <App />
      </MsalProvider>
    </React.StrictMode>
  );
}).catch(error => {
  console.error('Failed to load the room booking application:', error);
  root.render(
    <div className="flex min-h-screen items-center justify-center bg-slate-950 p-6 text-center text-white">
      The room booking application could not be loaded. Please reload the page.
    </div>
  );
});