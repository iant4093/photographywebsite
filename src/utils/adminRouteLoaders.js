// Chunk loaders for admin routes. App.jsx lazy-loads from these, and the admin
// sidebar calls them early (hover, focus, idle) so the next page is ready.
export const adminRouteLoaders = {
    '/admin': () => import('../pages/AdminDashboard'),
    '/admin/security': () => import('../pages/AdminSecurity'),
    '/admin/costs': () => import('../pages/AwsCosts'),
    '/admin/analytics': () => import('../pages/Analytics'),
    '/admin/drive-usage': () => import('../pages/GoogleDriveUsage'),
    '/admin/raw-photos': () => import('../pages/RawPhotoViewer'),
    '/admin/github-analytics': () => import('../pages/GitHubAnalytics'),
    '/admin/site-health': () => import('../pages/SiteHealth'),
    '/admin/audit-log': () => import('../pages/AuditLog'),
    '/admin/upload': () => import('../pages/Admin'),
    '/admin/hero': () => import('../pages/ManageHero'),
    '/admin/favorites': () => import('../pages/FavoriteSwipe'),
    '/admin/recently-deleted': () => import('../pages/RecentlyDeleted'),
    '/admin/manage': () => import('../pages/ManageAlbums'),
    '/admin/users': () => import('../pages/ManageUsers'),
}

const started = new Set()

// Start loading a route's chunk once. Failures are ignored here: the route's
// own lazy() load retries and shows the error when it is actually opened.
export function prefetchAdminRoute(path) {
    const load = adminRouteLoaders[path]
    if (!load || started.has(path)) return
    started.add(path)
    load().catch(() => started.delete(path))
}
