import RecoveryBoundary from './components/RecoveryBoundary'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { AuthProvider } from './context/authContext'
import App from './App'
import './index.css'
import './linen.css'
import './dark-theme.css'
import { registerPwa } from './utils/pwa'
import { warmDirectAlbum } from './utils/albumEntry'
import { warmDirectGallery } from './utils/routePreload'

warmDirectAlbum(window.location.pathname)
const gallery = warmDirectGallery(window.location.pathname)

const releaseSha = import.meta.env.VITE_RELEASE_SHA ?? ''
if (/^[0-9a-f]{40}$/.test(releaseSha)) {
  document.documentElement.dataset.releaseSha = releaseSha
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    registerPwa().catch(error => console.warn('Offline app support could not start:', error))
  }, { once: true })
}

// Mount the app with BrowserRouter and AuthProvider wrapping the root
const mount = () => createRoot(document.getElementById('root')).render(
  <StrictMode>
    <RecoveryBoundary>
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
    </RecoveryBoundary>
  </StrictMode>,
)
if (gallery) void gallery.then(mount)
else mount()
