import { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router'
import { useAuth } from '../../context/auth'
import useConfirm from '../../hooks/useConfirm'
import useMediaQuery from '../../hooks/useMediaQuery'
import { pendingWorkMessage } from '../../hooks/useLeaveGuard'
import { prefetchAdminRoute } from '../../utils/adminRouteLoaders'
import { ADMIN_NAV, LOCKED_ADMIN_NAV, isNavItemActive } from './adminNav'
import './admin.css'

function PageLoading() {
    return (
        <div className="admin-skeleton" role="status" style={{ maxWidth: '40rem' }}>
            <span className="admin-sr-only">Loading</span>
            <span aria-hidden="true" /><span aria-hidden="true" /><span aria-hidden="true" />
        </div>
    )
}

function AdminNav({ groups, pathname, guard }) {
    return (
        <nav aria-label="Admin" className="admin-nav">
            {groups.map(group => (
                <div key={group.label || 'start'} className="admin-nav-group">
                    {group.label && <p className="admin-nav-label">{group.label}</p>}
                    {group.items.map(item => (
                        <Link key={item.to} to={item.to} className="admin-nav-link" onClick={event => guard(event, item.to)}
                            onPointerEnter={() => prefetchAdminRoute(item.to)} onFocus={() => prefetchAdminRoute(item.to)}
                            aria-current={isNavItemActive(item, pathname) ? 'page' : undefined}>
                            {item.label}
                        </Link>
                    ))}
                </div>
            ))}
        </nav>
    )
}

// Pages most visits go to next; their code loads once the browser is idle.
const WARM_ROUTES = ['/admin', '/admin/manage', '/admin/upload']
const SHEET_FOCUSABLE = '.admin-nav-link, .admin-rail-action'

function whenIdle(callback) {
    const { requestIdleCallback: request, cancelIdleCallback: cancel } = window
    if (typeof request === 'function' && typeof cancel === 'function') {
        const id = request.call(window, callback, { timeout: 4000 })
        return () => cancel.call(window, id)
    }
    const id = window.setTimeout(callback, 1500)
    return () => window.clearTimeout(id)
}

// The page pane. After each admin navigation (not the first load) it moves
// focus to the new page's heading so keyboard and screen reader users start at
// the top. If the page is still loading (its heading missing or hidden), it
// tries again as the pane's content changes.
function RouteMain({ pathname, children }) {
    const main = useRef(null)
    const pending = useRef(false)
    const firstPath = useRef(pathname)

    const focusHeading = useCallback(() => {
        if (!pending.current) return
        const heading = main.current?.querySelector('h1')
        if (!heading) return
        // Only headings made focusable (AdminPage's) take focus.
        if (!heading.hasAttribute('tabindex')) { pending.current = false; return }
        heading.focus({ preventScroll: true })
        if (document.activeElement === heading) pending.current = false
    }, [])

    useEffect(() => {
        const observer = new MutationObserver(focusHeading)
        observer.observe(main.current, { childList: true, subtree: true })
        return () => observer.disconnect()
    }, [focusHeading])

    useLayoutEffect(() => {
        if (firstPath.current === pathname) return
        firstPath.current = null
        pending.current = true
        focusHeading()
    }, [focusHeading, pathname])

    return <div className="admin-content" data-route-main ref={main}>{children}</div>
}

// Layout for every admin route: a grouped sidebar (a sheet on phones) beside
// the page. Signed-out visitors and non-admins only ever see the page outlet,
// where ProtectedRoute redirects them.
export default function AdminShell({ theme, onToggleTheme }) {
    const { user, isAdmin, adminMfaStatus, logout } = useAuth()
    const { pathname } = useLocation()
    const navigate = useNavigate()
    const [confirm, confirmDialog] = useConfirm()
    const menuButton = useRef(null)
    const rail = useRef(null)
    // The sheet belongs to the page it was opened on, so any navigation closes it.
    const [menuPath, setMenuPath] = useState(null)
    const menuOpen = menuPath === pathname
    const setMenuOpen = open => setMenuPath(open ? pathname : null)
    // A wide page shows the sidebar, and no Close button, in place of the sheet.
    if (useMediaQuery('(min-width: 900px)') && menuPath) setMenuPath(null)

    // Ask before a sidebar action would cancel work the page has flagged.
    // Returns true when the action may go ahead right away.
    const guard = (event, proceed) => {
        const message = pendingWorkMessage()
        if (!message) { setMenuOpen(false); return true }
        event.preventDefault()
        confirm({ title: 'Leave this page?', message, confirmLabel: 'Leave', cancelLabel: 'Stay', danger: true }).then(leave => {
            if (!leave) return
            setMenuOpen(false)
            if (typeof proceed === 'function') proceed()
            else navigate(proceed)
        })
        return false
    }
    const showNav = Boolean(user && isAdmin)
    const unlocked = adminMfaStatus === 'enabled'
    const groups = unlocked ? ADMIN_NAV : LOCKED_ADMIN_NAV

    useEffect(() => {
        if (!showNav || !unlocked) return undefined
        return whenIdle(() => WARM_ROUTES.forEach(prefetchAdminRoute))
    }, [showNav, unlocked])

    // Phone sheet: focus its first link, keep Tab inside it (with the Close
    // button) and lock the page behind it.
    useEffect(() => {
        if (!menuOpen) return undefined
        const sheet = rail.current
        const toggle = menuButton.current
        const scroll = document.body.style.overflow
        document.body.style.overflow = 'hidden'
        sheet?.querySelector('.admin-nav-link')?.focus()
        const onKeyDown = event => {
            if (event.key === 'Escape') { setMenuPath(null); return }
            if (event.key !== 'Tab' || !sheet) return
            const items = [toggle, ...sheet.querySelectorAll(SHEET_FOCUSABLE)].filter(Boolean)
            const index = items.indexOf(document.activeElement)
            if (index === -1) { event.preventDefault(); items[0].focus() }
            else if (event.shiftKey && index === 0) { event.preventDefault(); items.at(-1).focus() }
            else if (!event.shiftKey && index === items.length - 1) { event.preventDefault(); items[0].focus() }
        }
        document.addEventListener('keydown', onKeyDown)
        return () => {
            document.removeEventListener('keydown', onKeyDown)
            document.body.style.overflow = scroll
        }
    }, [menuOpen])

    // On close, hand focus back to the Menu button if it was in the sheet. A
    // layout effect in the parent, so a new page's heading (focused by
    // RouteMain, a child) keeps focus after a navigation.
    const menuWasOpen = useRef(false)
    useLayoutEffect(() => {
        if (menuOpen) { menuWasOpen.current = true; return }
        if (!menuWasOpen.current) return
        menuWasOpen.current = false
        const active = document.activeElement
        if (!active || active === document.body || rail.current?.contains(active)) menuButton.current?.focus()
    }, [menuOpen])

    const outlet = (
        <RouteMain pathname={pathname}>
            <Suspense fallback={<PageLoading />}><Outlet /></Suspense>
        </RouteMain>
    )
    if (!showNav) return outlet

    return (
        <div className="admin-shell" data-menu-open={menuOpen ? '' : undefined}>
            <div className="admin-topbar">
                <Link to="/admin" className="admin-brand" onClick={event => guard(event, '/admin')}>
                    <span className="admin-brand-mark" aria-hidden="true">IT</span>
                    <span className="admin-brand-name"><strong>Studio</strong></span>
                </Link>
                <button ref={menuButton} type="button" className="admin-button is-small" aria-expanded={menuOpen} aria-controls="admin-rail"
                    onClick={() => setMenuOpen(!menuOpen)}>
                    {menuOpen ? 'Close' : 'Menu'}
                </button>
            </div>
            <aside id="admin-rail" ref={rail} className="admin-rail">
                <Link to="/admin" className="admin-brand" aria-label="Studio admin, overview" onClick={event => guard(event, '/admin')}>
                    <span className="admin-brand-mark" aria-hidden="true">IT</span>
                    <span className="admin-brand-name"><strong>Studio</strong><span>Admin</span></span>
                </Link>
                <AdminNav groups={groups} pathname={pathname} guard={guard} />
                <div className="admin-rail-footer">
                    <Link to="/" className="admin-rail-action" onClick={event => guard(event, '/')}>View site ↗</Link>
                    {onToggleTheme && (
                        <button type="button" className="admin-rail-action" onClick={onToggleTheme}>
                            {theme === 'dark' ? 'Light mode' : 'Dark mode'}
                        </button>
                    )}
                    <button type="button" className="admin-rail-action is-quiet" onClick={event => { if (guard(event, logout)) logout() }}>Sign out</button>
                </div>
            </aside>
            {outlet}
            {confirmDialog}
        </div>
    )
}
