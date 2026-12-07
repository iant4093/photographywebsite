import { Fragment } from 'react'
import { Navigate } from 'react-router'
import { useAuth } from '../context/auth'

// Wraps routes that require authentication
// If adminOnly is true, also checks for Admins group membership
function ProtectedRoute({ children, adminOnly = false, allowMfaSetup = false }) {
    const {
        user,
        userEmail,
        loading,
        isAdmin,
        adminMfaStatus,
        refreshAdminMfaStatus,
        logout,
    } = useAuth()

    if (loading) {
        return (
            <div className="flex justify-center items-center min-h-[60vh]">
                <div className="w-10 h-10 border-3 border-amber border-t-transparent rounded-full animate-spin" />
            </div>
        )
    }

    if (!user) {
        return <Navigate to="/login" replace />
    }

    // If adminOnly route and user is not admin, redirect to user dashboard
    if (adminOnly && !isAdmin) {
        return <Navigate to="/dashboard" replace />
    }

    if (adminOnly && isAdmin && !allowMfaSetup) {
        if (!adminMfaStatus || adminMfaStatus === 'checking') {
            return (
                <div className="flex justify-center items-center min-h-[60vh]" role="status" aria-live="polite">
                    <span className="sr-only">Checking two-factor authentication</span>
                    <div className="w-10 h-10 border-3 border-amber border-t-transparent rounded-full animate-spin" />
                </div>
            )
        }
        if (adminMfaStatus === 'error') {
            // Renders inside the admin content pane, which loads the admin kit styles.
            return (
                <section className="admin-dialog" aria-labelledby="security-check-title">
                    <h1 id="security-check-title" style={{ margin: 0, fontFamily: 'var(--font-serif)', fontSize: '1.5rem', fontWeight: 500, lineHeight: 1.2 }}>
                        Security check unavailable
                    </h1>
                    <p role="alert">Couldn't check 2FA. Admin stays locked.</p>
                    <div className="admin-dialog-actions" style={{ justifyContent: 'flex-start' }}>
                        <button type="button" onClick={() => refreshAdminMfaStatus?.().catch(() => {})} className="admin-button is-primary">
                            Try Again
                        </button>
                        <button type="button" onClick={logout} className="admin-button">
                            Sign Out
                        </button>
                    </div>
                </section>
            )
        }
        if (adminMfaStatus !== 'enabled') {
            return <Navigate to="/admin/security" replace />
        }
    }

    return <Fragment key={user.getUsername?.() || userEmail}>{children}</Fragment>
}

export default ProtectedRoute
