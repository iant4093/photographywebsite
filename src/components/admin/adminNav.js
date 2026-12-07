// Admin navigation, grouped by job. Order here is the order in the sidebar.
export const ADMIN_NAV = [
    { label: '', items: [{ to: '/admin', label: 'Overview', end: true }] },
    { label: 'Content', items: [
        { to: '/admin/upload', label: 'New album' },
        { to: '/admin/manage', label: 'Albums' },
        { to: '/admin/hero', label: 'Homepage covers' },
        { to: '/admin/favorites', label: 'Pick favorites' },
        { to: '/admin/raw-photos', label: 'Camera backups' },
        { to: '/admin/recently-deleted', label: 'Recently deleted' },
    ] },
    { label: 'People', items: [{ to: '/admin/users', label: 'Clients' }] },
    { label: 'Insights', items: [
        { to: '/admin/analytics', label: 'Visits' },
        { to: '/admin/costs', label: 'AWS spend' },
        { to: '/admin/drive-usage', label: 'Drive storage' },
        { to: '/admin/github-analytics', label: 'GitHub' },
    ] },
    { label: 'Ops', items: [
        { to: '/admin/site-health', label: 'Site health' },
        { to: '/admin/audit-log', label: 'Audit log' },
        { to: '/admin/security', label: 'Security' },
    ] },
]

// Before an admin has an authenticator, only the security setup is reachable.
export const LOCKED_ADMIN_NAV = [
    { label: '', items: [{ to: '/admin/security', label: 'Security' }] },
]

export function isNavItemActive(item, pathname) {
    if (item.end) return pathname === item.to || pathname === `${item.to}/`
    return pathname === item.to || pathname.startsWith(`${item.to}/`)
}
