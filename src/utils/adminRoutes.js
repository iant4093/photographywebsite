// Every admin page, Camera backups included, uses the admin sidebar layout.
export function usesAdminChrome(pathname) {
    return pathname.startsWith('/admin')
}
