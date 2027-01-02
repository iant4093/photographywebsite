import { fetchMuseumPicture } from './museumPictures'

const running = new Map()

self.onmessage = async ({ data: { id, url, stop, ...options } }) => {
    if (stop) {
        running.get(id)?.abort()
        return
    }
    const controller = new AbortController()
    running.set(id, controller)
    try {
        const bitmap = await fetchMuseumPicture(url, { ...options, signal: controller.signal })
        if (controller.signal.aborted) bitmap.close()
        else self.postMessage({ id, bitmap }, [bitmap])
    } catch (error) {
        self.postMessage({ id, name: error?.name, message: error?.message })
    } finally {
        running.delete(id)
    }
}
