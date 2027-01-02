import lazy from './utils/lazyRetry'
import RecoveryBoundary from './components/RecoveryBoundary'
import { Suspense, useEffect, useState } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router'
import Navbar from './components/Navbar'
const Footer = lazy(() => import('./components/Footer'))
const BackToTop = lazy(() => import('./components/BackToTop'))
import DocumentMetadata from './components/DocumentMetadata'
const AnalyticsTracker = lazy(() => import('./components/AnalyticsTracker'))
import Home from './pages/Home'
import RouteScrollRestoration from './components/RouteScrollRestoration'
import AlbumLoadingSkeleton from './components/AlbumLoadingSkeleton'
import { GALLERY_PATH, loadAlbumGalleryRoute, loadedGalleryPage, loadGalleryRoute, loadVideoGalleryRoute } from './utils/routePreload'
import { applyDocumentTheme, readStoredTheme, storeTheme } from './utils/theme'
import { usesAdminChrome } from './utils/adminRoutes'
import { adminRouteLoaders } from './utils/adminRouteLoaders'
import useMediaQuery from './hooks/useMediaQuery'
import useStableMobileViewport from './hooks/useStableMobileViewport'

const AlbumGallery = lazy(loadAlbumGalleryRoute)
const ProtectedRoute = lazy(() => import('./components/ProtectedRoute'))
const CameraCursor = lazy(() => import('./components/CameraCursor'))
const MotionExperience = lazy(() => import('./components/MotionExperience'))
const RouteCardMotion = lazy(() => import('./components/RouteCardMotion'))
const MistyEcho = lazy(() => import('./components/MistyEcho').catch(() => ({ default: () => null })))
const Search = lazy(() => import('./pages/Search'))
const TvMode = lazy(() => import('./pages/TvMode'))
const Explore = lazy(() => import('./pages/Explore'))
const LateImmersiveGallery = lazy(loadGalleryRoute)
const Editor = lazy(() => import('./pages/Editor'))
const TruongCam = lazy(() => import('./pages/TruongCam'))
const PhotoApp = lazy(() => import('./pages/PhotoApp'))
const PhotoApi = lazy(() => import('./pages/PhotoApi'))
const DesktopApp = lazy(() => import('./pages/DesktopApp'))
const Apps = lazy(() => import('./pages/Apps'))
const AppComingSoon = lazy(() => import('./pages/Apps').then(module => ({ default: module.AppComingSoon })))
const Stats = lazy(() => import('./pages/Stats'))
const SharedAlbum = lazy(() => import('./pages/SharedAlbum'))
const Contact = lazy(() => import('./pages/Contact'))
const Privacy = lazy(() => import('./pages/Privacy'))
const Terms = lazy(() => import('./pages/Terms'))
const PrintPolicy = lazy(() => import('./pages/PrintPolicy'))
const Accessibility = lazy(() => import('./pages/Accessibility'))
const Licenses = lazy(() => import('./pages/Licenses'))
const Login = lazy(() => import('./pages/Login'))
const AdminShell = lazy(() => import('./components/admin/AdminShell'))
const AdminDashboard = lazy(adminRouteLoaders['/admin'])
const AwsCosts = lazy(adminRouteLoaders['/admin/costs'])
const Analytics = lazy(adminRouteLoaders['/admin/analytics'])
const GoogleDriveUsage = lazy(adminRouteLoaders['/admin/drive-usage'])
const RawPhotoViewer = lazy(adminRouteLoaders['/admin/raw-photos'])
const GitHubAnalytics = lazy(adminRouteLoaders['/admin/github-analytics'])
const SiteHealth = lazy(adminRouteLoaders['/admin/site-health'])
const AuditLog = lazy(adminRouteLoaders['/admin/audit-log'])
const AdminSecurity = lazy(adminRouteLoaders['/admin/security'])
const Upload = lazy(adminRouteLoaders['/admin/upload'])
const ManageHero = lazy(adminRouteLoaders['/admin/hero'])
const FavoriteSwipe = lazy(adminRouteLoaders['/admin/favorites'])
const RecentlyDeleted = lazy(adminRouteLoaders['/admin/recently-deleted'])
const ManageAlbums = lazy(adminRouteLoaders['/admin/manage'])
const ManageUsers = lazy(adminRouteLoaders['/admin/users'])
const UserDashboard = lazy(() => import('./pages/UserDashboard'))
const NotFound = lazy(() => import('./pages/NotFound'))
const VideoGallery = lazy(loadVideoGalleryRoute)
const Videos = lazy(() => import('./pages/Videos'))
const SectionAlbums = lazy(() => import('./pages/SectionAlbums'))

if (typeof window !== 'undefined') window.history.scrollRestoration = 'manual'

function PageLoading() {
    const { pathname } = useLocation()
    if (pathname.startsWith('/album/')) return <AlbumLoadingSkeleton standalone />
    return (
        <div className="flex min-h-screen items-center justify-center pt-[88px]" role="status" data-route-loading="">
            <span className="sr-only">Loading page</span>
            <div className="h-10 w-10 animate-spin rounded-full border-3 border-amber border-t-transparent" />
        </div>
    )
}

function ImmersiveGallery() {
    const [Page] = useState(() => loadedGalleryPage() ?? LateImmersiveGallery)
    return <Page />
}

function App() {
    const location = useLocation()
    useStableMobileViewport()
    // Phones have nothing to point with, so they never load the camera cursor.
    const hasFinePointer = useMediaQuery('(any-pointer: fine)')
    const isAdminRoute = usesAdminChrome(location.pathname)
    const isImmersiveRoute = location.pathname.replace(/\/$/, '') === GALLERY_PATH || location.pathname === '/tv'
    const [preferredTheme, setPreferredTheme] = useState(readStoredTheme)
    const theme = preferredTheme

    useEffect(() => {
        applyDocumentTheme(theme)
    }, [theme])

    const toggleTheme = () => {
        const nextTheme = preferredTheme === 'dark' ? 'light' : 'dark'
        setPreferredTheme(nextTheme)
        storeTheme(nextTheme)
        applyDocumentTheme(nextTheme)
    }

    return (
        <div data-theme={theme} className={`linen-site ${isAdminRoute ? 'linen-admin' : ''} ${isImmersiveRoute ? 'linen-immersive' : ''} min-h-screen flex flex-col bg-cream`}>
            <RouteScrollRestoration />
            <RecoveryBoundary optional><Suspense fallback={null}><RouteCardMotion /></Suspense></RecoveryBoundary>
            <DocumentMetadata />
            <RecoveryBoundary optional><Suspense fallback={null}><AnalyticsTracker /></Suspense></RecoveryBoundary>
            {hasFinePointer && <RecoveryBoundary optional><Suspense fallback={null}><CameraCursor enabled={!isImmersiveRoute} routeKey={location.pathname} /></Suspense></RecoveryBoundary>}
            {!isImmersiveRoute && <a className="linen-skip-link" href="#main-content">Skip to main content</a>}
            {!isImmersiveRoute && !isAdminRoute && (
                <Navbar
                    theme={theme}
                    onToggleTheme={toggleTheme}
                    showThemeToggle
                />
            )}
            <main id="main-content" tabIndex={-1} className="flex-1">
                <RecoveryBoundary resetKey={location.pathname}>
                <Suspense fallback={<PageLoading />}>
                    <Routes location={location}>
                        <Route path="/" element={<Home />} />
                        <Route path="/videos" element={<Videos />} />
                        <Route path="/sections/:mediaType/:category" element={<SectionAlbums />} />
                        <Route path="/search" element={<Search />} />
                        <Route path="/tv" element={<TvMode />} />
                        <Route path={GALLERY_PATH} element={<ImmersiveGallery />} />
                        <Route path="/explore/*" element={<Explore />} />
                        <Route path="/editor" element={<Editor />} />
                        <Route path="/apps" element={<Apps />} />
                        <Route path="/apps/truongroom" element={<AppComingSoon moduleId="truongroom" />} />
                        <Route path="/apps/truongcam" element={<TruongCam />} />
                        <Route path="/apps/truongnoiser" element={<PhotoApp moduleId="truongnoiser" />} />
                        <Route path="/apps/truongscaler" element={<PhotoApp moduleId="truongscaler" />} />
                        {['truongflix', 'truongphoto', 'truongpaper', 'truongsync', 'truongstream', 'truongcleaner',
                            'truongclips', 'truongcode', 'truongchat', 'truongfiles', 'truonglauncher', 'truongradar'].map(id => (
                            <Route key={id} path={`/apps/${id}`} element={<DesktopApp moduleId={id} />} />
                        ))}
                        <Route path="/apps/photo-api" element={<PhotoApi />} />
                        <Route path="/stats" element={<Stats />} />
                        <Route path="/album/:albumId" element={<AlbumGallery />} />
                        <Route path="/video/:albumId" element={<VideoGallery />} />
                        <Route path="/sharedalbum" element={<SharedAlbum theme={theme} />} />
                        <Route path="/sharedalbum/:code" element={<SharedAlbum theme={theme} />} />
                        <Route path="/contact" element={<Contact theme={theme} />} />
                        <Route path="/privacy" element={<Privacy />} />
                        <Route path="/terms" element={<Terms />} />
                        <Route path="/print-policy" element={<PrintPolicy />} />
                        <Route path="/accessibility" element={<Accessibility />} />
                        <Route path="/licenses" element={<Licenses />} />
                        <Route path="/login" element={<Login theme={theme} />} />

                        {/* Admin pages share one sidebar layout; each page keeps its own guard. */}
                        <Route element={<AdminShell theme={theme} onToggleTheme={toggleTheme} />}>
                            <Route path="/admin" element={<ProtectedRoute adminOnly><AdminDashboard /></ProtectedRoute>} />
                            <Route path="/admin/security" element={<ProtectedRoute adminOnly allowMfaSetup><AdminSecurity /></ProtectedRoute>} />
                            <Route path="/admin/costs" element={<ProtectedRoute adminOnly><AwsCosts /></ProtectedRoute>} />
                            <Route path="/admin/analytics" element={<ProtectedRoute adminOnly><Analytics /></ProtectedRoute>} />
                            <Route path="/admin/drive-usage" element={<ProtectedRoute adminOnly><GoogleDriveUsage /></ProtectedRoute>} />
                            <Route path="/admin/github-analytics" element={<ProtectedRoute adminOnly><GitHubAnalytics /></ProtectedRoute>} />
                            <Route path="/admin/site-health" element={<ProtectedRoute adminOnly><SiteHealth /></ProtectedRoute>} />
                            <Route path="/admin/audit-log" element={<ProtectedRoute adminOnly><AuditLog /></ProtectedRoute>} />
                            <Route path="/admin/raw-photos" element={<ProtectedRoute adminOnly><RawPhotoViewer /></ProtectedRoute>} />
                            <Route path="/admin/upload" element={<ProtectedRoute adminOnly><Upload /></ProtectedRoute>} />
                            <Route path="/admin/upload-video" element={<Navigate to="/admin/upload?type=video" replace />} />
                            <Route path="/admin/hero" element={<ProtectedRoute adminOnly><ManageHero /></ProtectedRoute>} />
                            <Route path="/admin/favorites" element={<ProtectedRoute adminOnly><FavoriteSwipe /></ProtectedRoute>} />
                            <Route path="/admin/recently-deleted" element={<ProtectedRoute adminOnly><RecentlyDeleted /></ProtectedRoute>} />
                            <Route path="/admin/manage" element={<ProtectedRoute adminOnly><ManageAlbums /></ProtectedRoute>} />
                            <Route path="/admin/users" element={<ProtectedRoute adminOnly><ManageUsers /></ProtectedRoute>} />
                            <Route path="/admin/users/add" element={<Navigate to="/admin/users?invite=1" replace />} />
                            <Route path="/admin/users/edit" element={<Navigate to="/admin/users" replace />} />
                            <Route path="/admin/users/delete" element={<Navigate to="/admin/users" replace />} />
                        </Route>
                        <Route path="/dashboard" element={<ProtectedRoute><UserDashboard /></ProtectedRoute>} />
                        <Route path="*" element={<NotFound />} />
                    </Routes>
                    <span hidden data-route-content={location.pathname} />
                </Suspense>
                </RecoveryBoundary>
            </main>
            {!isImmersiveRoute && !isAdminRoute && <RecoveryBoundary optional><Suspense fallback={null}><BackToTop /></Suspense></RecoveryBoundary>}
            {!isImmersiveRoute && !isAdminRoute && (
                <RecoveryBoundary optional>
                    <Suspense fallback={<div aria-hidden="true" style={{ minHeight: 210 }} />}>
                        <Footer />
                        {/* Attach the scroll observer after the real footer replaces the placeholder. */}
                        <RecoveryBoundary optional><Suspense fallback={null}><MistyEcho key={location.pathname} /></Suspense></RecoveryBoundary>
                    </Suspense>
                </RecoveryBoundary>
            )}
            {!isImmersiveRoute && <RecoveryBoundary optional><Suspense fallback={null}><MotionExperience /></Suspense></RecoveryBoundary>}
        </div>
    )
}

export default App
