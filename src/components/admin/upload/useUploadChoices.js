import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchAllAlbums } from '../../../utils/api'
import { listUsers } from '../../../utils/adminApi'

// The site owner's own account is never offered as a client.
const OWNER_EMAIL = 'iant4093@gmail.com'

// Category suggestions come from the main gallery's albums of the same type.
// The client list loads only when "One client" is first chosen; a failed load
// is retried the next time it is chosen. A client invited from this page is
// listed right away and stays listed even if the directory has not caught up.
export default function useUploadChoices(type, getIdToken) {
    const [categories, setCategories] = useState([])
    const [clients, setClients] = useState([])
    const [clientsStatus, setClientsStatus] = useState('idle')
    const clientsRequest = useRef('idle')
    const invited = useRef(new Set())

    useEffect(() => {
        let active = true
        fetchAllAlbums({ type })
            .then((albums) => {
                if (active) setCategories([...new Set(albums.map(album => album.category).filter(Boolean))])
            })
            .catch((err) => console.error('Failed to load categories', err))
        return () => { active = false }
    }, [type])

    const withInvited = useCallback((list) => {
        const missing = [...invited.current].filter((email) => !list.some((client) => client.email === email))
        return missing.length ? [...list, ...missing.map((email) => ({ email }))] : list
    }, [])

    const loadClients = useCallback(async () => {
        if (clientsRequest.current === 'loading' || clientsRequest.current === 'ready') return
        clientsRequest.current = 'loading'
        setClientsStatus('loading')
        try {
            const token = await getIdToken()
            const data = await listUsers(token)
            setClients(withInvited(data.filter((user) => user.email !== OWNER_EMAIL)))
            clientsRequest.current = 'ready'
            setClientsStatus('ready')
        } catch (err) {
            console.error('Failed to load users:', err)
            clientsRequest.current = 'error'
            setClientsStatus('error')
        }
    }, [getIdToken, withInvited])

    // After an invite: list the new client now, then refresh the whole list.
    const addClient = useCallback((email) => {
        invited.current.add(email)
        setClients((current) => withInvited(current))
        if (clientsRequest.current !== 'loading') clientsRequest.current = 'idle'
        return loadClients()
    }, [loadClients, withInvited])

    return { categories, clients, clientsStatus, loadClients, addClient }
}
