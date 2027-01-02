import { selectChoice, expectSuggestion } from '../test/selectChoice'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  requestUploadUrls: vi.fn(), uploadFileToS3: vi.fn(), createAlbum: vi.fn(), updateAlbum: vi.fn(), listUsers: vi.fn(), fetchAllAlbums: vi.fn(), createUser: vi.fn(),
}))
const auth = vi.hoisted(() => ({ getIdToken: vi.fn() }))
const media = vi.hoisted(() => ({ processImage: vi.fn(), processVideo: vi.fn() }))
const dates = vi.hoisted(() => ({ currentLocalDateInputValue: vi.fn(() => '2026-08-31') }))

vi.mock('../context/auth', () => ({ useAuth: () => auth }))
vi.mock('../utils/api', () => api)
vi.mock('../utils/adminApi', () => api)
vi.mock('../utils/mediaUtils', () => media)
vi.mock('../utils/date', () => dates)
vi.mock('uuid', () => ({ v4: () => '12345678-abcd-4567-8901-123456789012' }))

import Admin from './Admin'
import { pendingWorkMessage } from '../hooks/useLeaveGuard'

function SearchProbe() {
  return <div data-testid="search">{useLocation().search}</div>
}

function mounted(path = '/admin/upload') {
  return render(<MemoryRouter initialEntries={[path]}><Admin /><SearchProbe /></MemoryRouter>)
}

function populate(container, files, { title = 'Summer & Light', category = 'Travel', description = 'A trip', date = '2026-06-15' } = {}) {
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: title } })
  fireEvent.change(screen.getByLabelText('Category'), { target: { value: category } })
  fireEvent.change(screen.getByLabelText('Album date'), { target: { value: date } })
  fireEvent.change(screen.getByLabelText(/^Description/), { target: { value: description } })
  fireEvent.change(container.querySelector('input[type="file"]'), { target: { files } })
}

const audience = (name) => screen.getByRole('radio', { name })
const createAnother = () => fireEvent.click(screen.getByRole('button', { name: 'Create another' }))

describe('Admin photo upload', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    auth.getIdToken.mockResolvedValue('admin-token')
    api.listUsers.mockResolvedValue([{ email: 'client@example.com' }, { email: 'iant4093@gmail.com' }])
    api.fetchAllAlbums.mockResolvedValue([{ category: 'Travel' }, { category: 'Travel' }, { category: 'People' }, {}])
    api.uploadFileToS3.mockResolvedValue(undefined)
    api.createAlbum.mockResolvedValue({ albumId: 'created' })
    media.processImage.mockImplementation(async () => ({
      thumbnail: new Blob(['thumb'], { type: 'image/jpeg' }), blurhash: 'LEHASH', width: 1800, height: 1200,
    }))
    api.requestUploadUrls.mockImplementation(async (_token, _albumId, files) => ({
      uploads: files.map(({ filename: key, kind: variant }) => ({
        uploadUrl: `https://upload.test/${variant}`,
        key: variant === 'original' ? `stored/${key.split('/').pop()}` : `stored/thumb-${key.split('/').pop()}`,
        requiredHeaders: { 'x-test': variant },
      })),
    }))
  })

  it('shows in-flight byte measurements and keeps saving visible until album confirmation', async () => {
    vi.useFakeTimers()
    try {
      let now = 0
      vi.spyOn(performance, 'now').mockImplementation(() => now)
      const uploads = []
      api.uploadFileToS3.mockImplementation((_url, file, _headers, { onProgress }) => new Promise(resolve => {
        uploads.push({ file, onProgress, resolve })
        onProgress({ loaded: 0, total: file.size })
      }))
      let confirmAlbum
      api.createAlbum.mockImplementation(() => new Promise(resolve => { confirmAlbum = resolve }))
      const { container } = mounted()
      populate(container, [new File([new Uint8Array(2_000_000)], 'large.jpg', { type: 'image/jpeg' })])
      await act(async () => { fireEvent.submit(container.querySelector('form')) })
      await act(async () => { await vi.advanceTimersByTimeAsync(10) })
      expect(uploads).toHaveLength(2)
      expect(screen.getByText('Measuring…')).toBeInTheDocument()
      now = 2000
      uploads[0].onProgress({ loaded: 1_000_000 })
      act(() => vi.advanceTimersByTime(500))
      expect(screen.getByText('500.0 KB/s')).toBeInTheDocument()
      expect(screen.getByText('About 3s')).toBeInTheDocument()
      expect(api.createAlbum).not.toHaveBeenCalled()
      await act(async () => { uploads.forEach(({ file, onProgress, resolve }) => { onProgress({ loaded: file.size }); resolve() }) })
      expect(screen.getByRole('status')).toHaveTextContent('Saving album…')
      expect(screen.queryByText('500.0 KB/s')).toBeNull()
      await act(async () => { confirmAlbum({ albumId: 'created' }) })
      expect(screen.getByText('Album created.')).toBeInTheDocument()
      expect(screen.queryByRole('progressbar')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('retries a lost save response with fresh authorization, the same album and no repeated uploads', async () => {
    api.createAlbum.mockRejectedValueOnce(new Error('Save timed out'))
    const { container } = mounted()
    populate(container, [new File(['one'], 'one.jpg', { type: 'image/jpeg' })])
    fireEvent.submit(container.querySelector('form'))
    expect(await screen.findByText('Save timed out')).toBeInTheDocument()
    const firstBody = api.createAlbum.mock.calls[0][1]
    auth.getIdToken.mockResolvedValue('refreshed-token')
    fireEvent.submit(container.querySelector('form'))
    expect(await screen.findByText('Album created.')).toBeInTheDocument()
    expect(api.uploadFileToS3).toHaveBeenCalledTimes(2)
    expect(api.requestUploadUrls).toHaveBeenCalledTimes(1)
    expect(api.createAlbum.mock.calls[1]).toEqual(['refreshed-token', firstBody])
    expect(firstBody.uploadRequestId).toBe(firstBody.albumId)
  })

  it.each([false, true])('gives an album to the client chosen after a lost public save (saved before: %s)', async (saved) => {
    api.createAlbum.mockRejectedValueOnce(new Error('Save timed out'))
    const { container } = mounted()
    populate(container, [new File(['one'], 'one.jpg', { type: 'image/jpeg' })])
    fireEvent.submit(container.querySelector('form'))
    expect(await screen.findByText('Save timed out')).toBeInTheDocument()
    const firstBody = api.createAlbum.mock.calls[0][1]
    expect(firstBody).toMatchObject({ title: 'Summer & Light', visibility: 'public' })

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'For the client' } })
    fireEvent.click(audience('One client'))
    const client = await screen.findByRole('combobox', { name: 'Client' })
    fireEvent.click(client)
    await screen.findByRole('option', { name: 'client@example.com' })
    selectChoice(client, 'client@example.com')
    if (saved) {
      api.createAlbum.mockRejectedValueOnce(Object.assign(new Error('Album already exists'), { status: 409 }))
      api.updateAlbum.mockResolvedValue({ albumId: firstBody.albumId, visibility: 'private' })
    }
    fireEvent.submit(container.querySelector('form'))
    expect(await screen.findByText('Album created.')).toBeInTheDocument()
    expect(api.createAlbum.mock.calls[1][1]).toMatchObject({
      title: 'For the client', visibility: 'private', ownerEmail: 'client@example.com', isShared: false,
    })
    expect(api.uploadFileToS3).toHaveBeenCalledTimes(2)
    if (saved) {
      expect(api.createAlbum.mock.calls[2][1]).toEqual(firstBody)
      expect(api.updateAlbum.mock.calls).toEqual([['admin-token', firstBody.albumId, {
        title: 'For the client', description: 'A trip', category: 'Travel', createdAt: firstBody.createdAt,
        visibility: 'private', ownerEmail: 'client@example.com',
      }]])
    } else {
      expect(api.createAlbum).toHaveBeenCalledTimes(2)
      expect(api.updateAlbum).not.toHaveBeenCalled()
    }
  })

  it('shows the share link when a lost public save is changed to link only', async () => {
    api.createAlbum
      .mockRejectedValueOnce(new Error('Save timed out'))
      .mockRejectedValueOnce(Object.assign(new Error('Album already exists'), { status: 409 }))
    api.updateAlbum.mockResolvedValue({ albumId: 'created', shareCode: 'late-share' })
    const { container } = mounted()
    populate(container, [new File(['one'], 'one.jpg', { type: 'image/jpeg' })])
    fireEvent.submit(container.querySelector('form'))
    expect(await screen.findByText('Save timed out')).toBeInTheDocument()
    fireEvent.click(audience('Link only'))
    fireEvent.submit(container.querySelector('form'))
    expect(await screen.findByText(`${window.location.origin}/sharedalbum/late-share`)).toBeInTheDocument()
    expect(api.updateAlbum.mock.calls[0][2]).toMatchObject({ visibility: 'unlisted', isShared: true, publishAt: null })
  })

  it('saves what the form says once the files are up, not what it said before', async () => {
    let finish
    const category = () => container.querySelector('input[aria-label="Category"]')
    api.uploadFileToS3.mockImplementation(() => new Promise(resolve => { finish = [...(finish || []), resolve] }))
    const { container } = mounted()
    populate(container, [new File(['one'], 'one.jpg', { type: 'image/jpeg' })])
    fireEvent.submit(container.querySelector('form'))
    await waitFor(() => expect(finish).toHaveLength(2))
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Fixed title' } })
    fireEvent.change(category(), { target: { value: '' } })
    fireEvent.click(audience('One client'))
    const client = await screen.findByRole('combobox', { name: 'Client' })
    fireEvent.click(client)
    await screen.findByRole('option', { name: 'client@example.com' })
    selectChoice(client, 'client@example.com')
    finish.forEach(resolve => resolve())
    expect(await screen.findByText('Enter a category before uploading.')).toBeInTheDocument()
    expect(api.createAlbum).not.toHaveBeenCalled()

    fireEvent.change(category(), { target: { value: 'People' } })
    fireEvent.submit(container.querySelector('form'))
    expect(await screen.findByText('Album created.')).toBeInTheDocument()
    expect(api.uploadFileToS3).toHaveBeenCalledTimes(2)
    expect(api.createAlbum.mock.calls[0][1]).toMatchObject({
      title: 'Fixed title', category: 'People', visibility: 'private', ownerEmail: 'client@example.com', isShared: false,
    })
  })

  it('accepts corrected album details after validation rejection without reuploading', async () => {
    api.createAlbum.mockRejectedValueOnce(Object.assign(new Error('Title is too long'), { status: 400 }))
    const { container } = mounted()
    populate(container, [new File(['one'], 'one.jpg', { type: 'image/jpeg' })], { title: 'x'.repeat(201) })
    fireEvent.submit(container.querySelector('form'))
    expect(await screen.findByText('Title is too long')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Corrected title' } })
    fireEvent.submit(container.querySelector('form'))
    expect(await screen.findByText('Album created.')).toBeInTheDocument()
    expect(api.uploadFileToS3).toHaveBeenCalledTimes(2)
    expect(api.createAlbum.mock.calls[1][1]).toEqual({ ...api.createAlbum.mock.calls[0][1], title: 'Corrected title' })
  })

  it('defaults the album date from the browser local calendar date', () => {
    mounted()

    expect(screen.getByLabelText('Album date')).toHaveValue('2026-08-31')
    expect(audience('Public')).toBeChecked()
    expect(audience('Public')).toHaveAccessibleDescription('Main gallery')
    expect(screen.getByRole('button', { name: 'Create album' })).toHaveAttribute('type', 'submit')
    expect(screen.getByText('Keep this page open while it uploads.')).toBeInTheDocument()
    expect(dates.currentLocalDateInputValue).toHaveBeenCalled()
  })

  it('loads users/categories and creates a private album with processed image metadata', async () => {
    const { container } = mounted()
    fireEvent.click(audience('One client'))
    fireEvent.click(screen.getByRole('combobox', { name: 'Client' }))
    expect(await screen.findByRole('option', { name: 'client@example.com' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'iant4093@gmail.com' })).toBeNull()
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Client' }), { key: 'Escape' })
    expect(expectSuggestion(screen.getByLabelText('Category'), 'Travel')).toBeInTheDocument()
    selectChoice(screen.getByRole('combobox', { name: 'Client' }), 'client@example.com')

    const files = [
      new File(['one'], 'One.JPG', { type: 'image/jpeg' }),
      new File(['two'], 'Two.JPG', { type: 'image/jpeg' }),
    ]
    populate(container, files)
    fireEvent.click(screen.getByLabelText('Back up originals to Drive'))
    expect(screen.getByText(/2 photos selected/)).toBeInTheDocument()
    fireEvent.submit(container.querySelector('form'))

    expect(await screen.findByText('Album created.')).toBeInTheDocument()
    expect(media.processImage).toHaveBeenCalledTimes(2)
    expect(api.requestUploadUrls).toHaveBeenCalledTimes(1)
    expect(api.uploadFileToS3).toHaveBeenCalledTimes(4)
    expect(api.createAlbum).toHaveBeenCalledWith('admin-token', expect.objectContaining({
      albumId: '12345678-abcd-4567-8901-123456789012',
      title: 'Summer & Light', description: 'A trip', category: 'Travel',
      s3Prefix: 'albums/summer-light-12345678/', visibility: 'private', ownerEmail: 'client@example.com',
      isShared: false, backupToGoogleDrive: true, coverImageUrl: 'stored/One.JPG',
      coverThumbKey: 'stored/thumb-thumb_One.JPG', coverBlurhash: 'LEHASH',
      createdAt: new Date('2026-06-15T12:00:00').toISOString(),
      images: [
        expect.objectContaining({ rawKey: 'stored/One.JPG', width: 1800, height: 1200 }),
        expect.objectContaining({ rawKey: 'stored/Two.JPG', width: 1800, height: 1200 }),
      ],
    }))
    // The success panel replaces the form with next steps for the client album.
    // Focus moves in an effect, just after the panel's text appears.
    await waitFor(() => expect(screen.getByText('Album created.')).toHaveFocus())
    expect(screen.queryByLabelText('Title')).toBeNull()
    expect(screen.getByRole('link', { name: 'Open in Albums' })).toHaveAttribute('href', '/admin/manage?type=photo&scope=client%40example.com&album=created')
    expect(screen.queryByRole('link', { name: /View on site/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Copy link' })).toBeNull()
    createAnother()
    expect(screen.getByLabelText('Title')).toHaveValue('')
    expect(screen.getByLabelText('Title')).toHaveFocus()
    expect(screen.queryByText(/photos selected/)).toBeNull()
  })

  it('links a new main gallery album to Albums and to its public page', async () => {
    api.createAlbum.mockResolvedValue({ albumId: 'created', slug: 'summer-light' })
    const { container } = mounted()
    populate(container, [new File(['one'], 'one.jpg', { type: 'image/jpeg' })])
    fireEvent.submit(container.querySelector('form'))
    expect(await screen.findByText('Album created.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open in Albums' })).toHaveAttribute('href', '/admin/manage?type=photo&scope=public&album=created')
    const view = screen.getByRole('link', { name: 'View on site (opens in a new tab)' })
    expect(view).toHaveAttribute('href', '/album/summer-light')
    expect(view).toHaveAttribute('target', '_blank')
    expect(screen.queryByRole('button', { name: 'Copy link' })).toBeNull()
  })

  it('creates a link-only album using server-selected object keys', async () => {
    api.requestUploadUrls.mockImplementation(async (_token, albumId, files) => ({ uploads: files.map(({ kind }) => ({ uploadUrl: 'https://upload.test', key: `albums/${albumId}/${kind}/server.jpg`, requiredHeaders: {} })) }))
    api.createAlbum.mockResolvedValue({ shareCode: 'share-123' })
    const { container } = mounted()
    fireEvent.click(audience('Link only'))
    await waitFor(() => expect(api.fetchAllAlbums).toHaveBeenCalled())
    const file = new File(['one'], 'Cover.png', { type: 'image/png' })
    media.processImage.mockResolvedValueOnce({
      thumbnail: new Blob(['thumb'], { type: 'image/jpeg' }), blurhash: 'LEHASH', width: 16000, height: 12000,
    })
    populate(container, [file], { category: '   ' })
    const category = screen.getByRole('combobox', { name: 'Category' })
    expect(category).toBeRequired()
    fireEvent.submit(container.querySelector('form'))
    expect(screen.getByText('Enter a category before uploading.')).toBeInTheDocument()
    expect(api.requestUploadUrls).not.toHaveBeenCalled()
    fireEvent.change(category, { target: { value: '  Travel  ' } })
    fireEvent.submit(container.querySelector('form'))

    expect(await screen.findByText('Album created.')).toBeInTheDocument()
    const link = `${window.location.origin}/sharedalbum/share-123`
    expect(screen.getByText(link)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open in Albums' })).toHaveAttribute('href', '/admin/manage?type=photo&scope=unlisted&album=12345678-abcd-4567-8901-123456789012')
    expect(screen.getByRole('link', { name: /View on site/ })).toHaveAttribute('href', link)
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    try {
      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Copy link' })))
      expect(writeText).toHaveBeenCalledWith(link)
      expect(screen.getByRole('button', { name: 'Link copied' })).toBeInTheDocument()
    } finally {
      delete navigator.clipboard
    }
    expect(api.uploadFileToS3).toHaveBeenCalledWith('https://upload.test', file, {}, expect.any(Object))
    expect(api.createAlbum).toHaveBeenCalledWith('admin-token', expect.objectContaining({
      category: 'Travel', visibility: 'unlisted', ownerEmail: '', isShared: true,
      coverImageUrl: 'albums/12345678-abcd-4567-8901-123456789012/original/server.jpg',
      coverThumbKey: 'albums/12345678-abcd-4567-8901-123456789012/thumbnail/server.jpg',
      images: [expect.objectContaining({ width: 16000, height: 12000 })],
    }))
  })

  it('clears a selected owner when returning to the main gallery', async () => {
    mounted()
    fireEvent.click(audience('One client'))
    const select = await screen.findByRole('combobox', { name: 'Client' })
    fireEvent.click(select)
    await screen.findByRole('option', { name: 'client@example.com' })
    selectChoice(select, 'client@example.com')
    fireEvent.click(audience('Public'))
    expect(screen.queryByRole('combobox', { name: 'Client' })).toBeNull()
    expect(api.listUsers).toHaveBeenCalledTimes(1)
    expect(api.fetchAllAlbums).toHaveBeenCalledTimes(1)
  })

  it('suggests existing photo categories as soon as the page opens', async () => {
    mounted()
    await waitFor(() => expect(api.fetchAllAlbums).toHaveBeenCalledWith({ type: 'photo' }))
    expect(expectSuggestion(screen.getByLabelText('Category'), 'Travel')).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'People' })).toBeInTheDocument()
  })

  it('schedules a main gallery upload as a hidden album with a publish time', async () => {
    const { container } = mounted()
    expect(screen.queryByLabelText('Publish on')).toBeNull()
    fireEvent.click(audience('Scheduled'))
    const when = screen.getByLabelText('Publish on')
    expect(when).toHaveAttribute('step', '300')
    expect(when.min).toMatch(/[05]$/)
    fireEvent.change(when, { target: { value: '2020-01-01T09:00' } })
    populate(container, [new File(['one'], 'one.jpg', { type: 'image/jpeg' })])
    fireEvent.submit(container.querySelector('form'))
    expect(await screen.findByText('Choose a time in the future.')).toBeInTheDocument()
    expect(api.requestUploadUrls).not.toHaveBeenCalled()

    const future = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)
    future.setSeconds(0, 0)
    const pad = (value) => String(value).padStart(2, '0')
    const local = `${future.getFullYear()}-${pad(future.getMonth() + 1)}-${pad(future.getDate())}T${pad(future.getHours())}:${pad(future.getMinutes())}`
    fireEvent.change(when, { target: { value: local } })
    api.createAlbum.mockResolvedValue({ albumId: 'created', visibility: 'unlisted', publishAt: future.toISOString().replace('.000', '') })
    fireEvent.submit(container.querySelector('form'))
    expect(await screen.findByText(/Scheduled for /)).toBeInTheDocument()
    expect(api.createAlbum).toHaveBeenCalledWith('admin-token', expect.objectContaining({
      visibility: 'unlisted', isShared: false, publishAt: future.toISOString(),
    }))
    expect(screen.getByRole('link', { name: 'Open in Albums' })).toHaveAttribute('href', '/admin/manage?type=photo&scope=unlisted&album=created')
    expect(screen.queryByRole('link', { name: /View on site/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Copy link' })).toBeNull()
    // The form resets to publishing right away.
    createAnother()
    expect(screen.queryByLabelText('Publish on')).toBeNull()
    expect(audience('Public')).toBeChecked()
    fireEvent.click(audience('Link only'))
    expect(screen.queryByLabelText('Publish on')).toBeNull()
  })

  it('surfaces upload failures and tolerates user/category discovery failures', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    api.listUsers.mockRejectedValueOnce(new Error('users unavailable'))
    api.fetchAllAlbums.mockRejectedValueOnce(new Error('categories unavailable'))
    const { container } = mounted()
    fireEvent.click(audience('One client'))
    await waitFor(() => expect(console.error).toHaveBeenCalledTimes(2))
    fireEvent.click(audience('Public'))

    populate(container, [new File(['one'], 'bad.jpg', { type: 'image/jpeg' })])
    media.processImage.mockRejectedValueOnce({})
    fireEvent.submit(container.querySelector('form'))
    expect(await screen.findByText('Upload failed.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create album' })).toBeEnabled()
  })
})

describe('New album page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    auth.getIdToken.mockResolvedValue('admin-token')
    api.fetchAllAlbums.mockResolvedValue([])
    api.listUsers.mockResolvedValue([])
  })

  it('switches between photos and videos through ?type and locks the switch while uploading', async () => {
    let finish
    api.requestUploadUrls.mockImplementation(() => new Promise((_resolve, reject) => { finish = reject }))
    media.processImage.mockResolvedValue({ thumbnail: new Blob(['t']), blurhash: 'H', width: 1, height: 1 })
    const { container } = mounted()
    expect(screen.getByRole('heading', { level: 1, name: 'New album' })).toBeInTheDocument()
    const group = screen.getByRole('group', { name: 'Album type' })
    expect(within(group).getByRole('button', { name: 'Photos' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('Drop photos here')).toBeInTheDocument()
    expect(container.querySelector('input[type="file"]')).toHaveAttribute('accept', 'image/*')

    fireEvent.click(within(group).getByRole('button', { name: 'Videos' }))
    expect(screen.getByTestId('search')).toHaveTextContent('?type=video')
    expect(screen.getByText('Drop videos here')).toBeInTheDocument()
    expect(container.querySelector('input[type="file"]')).toHaveAttribute('accept', 'video/*')
    await waitFor(() => expect(api.fetchAllAlbums).toHaveBeenCalledWith({ type: 'video' }))

    fireEvent.click(within(group).getByRole('button', { name: 'Photos' }))
    expect(screen.getByTestId('search')).toHaveTextContent(/^$/)
    populate(container, [new File(['one'], 'one.jpg', { type: 'image/jpeg' })])
    fireEvent.submit(container.querySelector('form'))
    await waitFor(() => expect(within(group).getByRole('button', { name: 'Videos' })).toBeDisabled())
    expect(screen.getByRole('button', { name: 'Uploading…' })).toBeDisabled()
    await waitFor(() => expect(api.requestUploadUrls).toHaveBeenCalled())
    await act(async () => finish(new Error('Network down')))
    expect(await screen.findByText('Network down')).toBeInTheDocument()
    expect(within(group).getByRole('button', { name: 'Videos' })).toBeEnabled()
  })

  it('keeps the album details when switching type and only clears the files', async () => {
    api.listUsers.mockResolvedValue([{ email: 'client@example.com' }])
    const { container } = mounted()
    fireEvent.click(audience('One client'))
    const select = await screen.findByRole('combobox', { name: 'Client' })
    fireEvent.click(select)
    await screen.findByRole('option', { name: 'client@example.com' })
    selectChoice(select, 'client@example.com')
    populate(container, [new File(['one'], 'one.jpg', { type: 'image/jpeg' })])
    expect(screen.getByText(/1 photo selected/)).toBeInTheDocument()

    const group = screen.getByRole('group', { name: 'Album type' })
    fireEvent.click(within(group).getByRole('button', { name: 'Videos' }))
    expect(screen.getByText('Drop videos here')).toBeInTheDocument()
    expect(screen.getByLabelText('Title')).toHaveValue('Summer & Light')
    expect(screen.getByRole('combobox', { name: 'Category' })).toHaveValue('Travel')
    expect(screen.getByLabelText(/^Description/)).toHaveValue('A trip')
    expect(screen.getByLabelText('Album date')).toHaveValue('2026-06-15')
    expect(audience('One client')).toBeChecked()
    expect(screen.getByRole('combobox', { name: 'Client' })).toHaveTextContent('client@example.com')
    expect(screen.queryByText(/selected/)).toBeNull()
    expect(screen.queryByText('Thumbnails')).toBeNull()

    fireEvent.click(within(group).getByRole('button', { name: 'Photos' }))
    expect(screen.getByLabelText('Title')).toHaveValue('Summer & Light')
    expect(api.listUsers).toHaveBeenCalledTimes(1)
  })

  it('preselects one client from ?client=', async () => {
    api.listUsers.mockResolvedValue([{ email: 'client@example.com' }, { email: 'other@example.com' }])
    mounted('/admin/upload?client=client%40example.com')
    expect(audience('One client')).toBeChecked()
    await waitFor(() => expect(api.listUsers).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Client' })).toHaveTextContent('client@example.com'))
  })

  it('invites a client from the picker and selects them without leaving the form', async () => {
    api.listUsers.mockResolvedValueOnce([{ email: 'client@example.com' }]).mockResolvedValueOnce([{ email: 'client@example.com' }])
    api.createUser.mockResolvedValue({})
    api.createAlbum.mockResolvedValue({ albumId: 'created' })
    api.requestUploadUrls.mockImplementation(async (_token, _albumId, files) => ({ uploads: files.map(({ kind }) => ({ uploadUrl: 'https://upload.test', key: `k/${kind}`, requiredHeaders: {} })) }))
    api.uploadFileToS3.mockResolvedValue(undefined)
    media.processImage.mockResolvedValue({ thumbnail: new Blob(['t']), blurhash: 'H', width: 1, height: 1 })
    const { container } = mounted()
    fireEvent.click(audience('One client'))
    await waitFor(() => expect(api.listUsers).toHaveBeenCalledTimes(1))
    populate(container, [new File(['one'], 'one.jpg', { type: 'image/jpeg' })])

    fireEvent.click(screen.getByRole('button', { name: 'Invite client…' }))
    const dialog = screen.getByRole('dialog', { name: 'Invite a client' })
    fireEvent.change(within(dialog).getByLabelText('Email'), { target: { value: 'new@example.com' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send invite' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(api.createUser).toHaveBeenCalledWith('admin-token', 'new@example.com')
    // Submitting the invite does not submit the album.
    expect(api.requestUploadUrls).not.toHaveBeenCalled()
    expect(screen.getByText('Invitation sent to new@example.com.')).toBeInTheDocument()
    await waitFor(() => expect(api.listUsers).toHaveBeenCalledTimes(2))
    // Listed (and selected) even though the refreshed directory has not caught up.
    const select = screen.getByRole('combobox', { name: 'Client' })
    expect(select).toHaveTextContent('new@example.com')
    fireEvent.click(select)
    expect(await screen.findByRole('option', { name: 'new@example.com' })).toBeInTheDocument()
    expect(screen.getByLabelText('Title')).toHaveValue('Summer & Light')

    fireEvent.keyDown(select, { key: 'Escape' })
    fireEvent.submit(container.querySelector('form'))
    expect(await screen.findByText('Album created.')).toBeInTheDocument()
    expect(api.createAlbum).toHaveBeenCalledWith('admin-token', expect.objectContaining({ visibility: 'private', ownerEmail: 'new@example.com' }))
  })

  it('asks before leaving while an album uploads', async () => {
    let finish
    api.requestUploadUrls.mockImplementation(() => new Promise((_resolve, reject) => { finish = reject }))
    media.processImage.mockResolvedValue({ thumbnail: new Blob(['t']), blurhash: 'H', width: 1, height: 1 })
    const { container } = mounted()
    expect(pendingWorkMessage()).toBeNull()
    populate(container, [new File(['one'], 'one.jpg', { type: 'image/jpeg' })])
    fireEvent.submit(container.querySelector('form'))
    await waitFor(() => expect(pendingWorkMessage()).toMatch(/upload is still running/))
    await waitFor(() => expect(api.requestUploadUrls).toHaveBeenCalled())
    await act(async () => finish(new Error('Network down')))
    expect(await screen.findByText('Network down')).toBeInTheDocument()
    expect(pendingWorkMessage()).toBeNull()
  })

  it('accepts dropped files of the album type and ignores others', () => {
    mounted()
    const zone = screen.getByText('Drop photos here').parentElement
    const photo = new File(['p'], 'dropped.jpg', { type: 'image/jpeg' })
    const text = new File(['t'], 'notes.txt', { type: 'text/plain' })
    fireEvent.dragEnter(zone, { dataTransfer: { types: ['Files'], files: [] } })
    expect(zone).toHaveAttribute('data-dragging')
    fireEvent.drop(zone, { dataTransfer: { types: ['Files'], files: [text] } })
    expect(zone).not.toHaveAttribute('data-dragging')
    expect(screen.queryByText(/selected/)).toBeNull()
    fireEvent.drop(zone, { dataTransfer: { types: ['Files'], files: [photo, text] } })
    expect(screen.getByText(/1 photo selected/)).toBeInTheDocument()
    expect(screen.getByText('dropped.jpg')).toBeInTheDocument()
    expect(screen.queryByText('notes.txt')).toBeNull()
  })

  it('offers a retry when the client list cannot load', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    api.listUsers.mockRejectedValueOnce(new Error('users unavailable')).mockResolvedValueOnce([{ email: 'client@example.com' }])
    mounted()
    fireEvent.click(audience('One client'))
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    fireEvent.click(screen.getByRole('combobox', { name: 'Client' }))
    expect(await screen.findByRole('option', { name: 'client@example.com' })).toBeInTheDocument()
    expect(api.listUsers).toHaveBeenCalledTimes(2)
  })
})

describe('Admin video upload (?type=video)', () => {
  const videoMounted = () => mounted('/admin/upload?type=video')

  function populateVideo(container, files, { title = 'Wedding Film!', category = 'Weddings', description = 'Highlights', date = '2026-05-04' } = {}) {
    populate(container, files, { title, category, description, date })
  }

  beforeEach(() => {
    vi.clearAllMocks()
    auth.getIdToken.mockResolvedValue('admin-token')
    api.listUsers.mockResolvedValue([{ email: 'client@example.com' }, { email: 'iant4093@gmail.com' }])
    api.fetchAllAlbums.mockResolvedValue([{ category: 'Weddings' }, { category: 'Weddings' }, { category: 'Commercial' }, {}])
    api.uploadFileToS3.mockResolvedValue(undefined)
    api.createAlbum.mockResolvedValue({ albumId: 'created' })
    media.processVideo.mockResolvedValue({
      thumbnail: new Blob(['poster'], { type: 'image/jpeg' }), blurhash: 'VIDEOHASH', width: 1920, height: 1080,
    })
    api.requestUploadUrls.mockImplementation(async (_token, _albumId, files) => ({
      uploads: files.map(({ filename: key, kind: variant }) => ({
        uploadUrl: `https://upload.test/${variant}`,
        key: `stored/${key.split('/').pop()}`,
        requiredHeaders: { 'x-test': variant },
      })),
    }))
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn((file) => `blob:${file.name}`),
      revokeObjectURL: vi.fn(),
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('defaults the album date from the browser local calendar date', () => {
    videoMounted()
    expect(screen.getByLabelText('Album date')).toHaveValue('2026-08-31')
    expect(screen.getByLabelText('Title')).toHaveAttribute('placeholder', 'e.g. Cinematic Wedding Highlight')
    expect(screen.getByText(/H\.264 MP4 works best/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create album' })).toBeEnabled()
    expect(dates.currentLocalDateInputValue).toHaveBeenCalled()
  })

  it('loads categories and private users, adjusts thumbnail times, and creates a private video album', async () => {
    const { container, unmount } = videoMounted()
    await waitFor(() => expect(api.fetchAllAlbums).toHaveBeenCalledWith({ type: 'video' }))
    expect(expectSuggestion(screen.getByLabelText('Category'), 'Weddings')).toBeInTheDocument()
    fireEvent.click(audience('One client'))
    fireEvent.click(screen.getByRole('combobox', { name: 'Client' }))
    expect(await screen.findByRole('option', { name: 'client@example.com' })).toBeInTheDocument()
    const select = screen.getByRole('combobox', { name: 'Client' })
    expect(screen.queryByRole('option', { name: 'iant4093@gmail.com' })).toBeNull()
    fireEvent.keyDown(select, { key: 'Escape' })
    selectChoice(select, 'client@example.com')

    const files = [
      new File(['one'], 'first.mov', { type: 'video/quicktime' }),
      new File(['two'], 'second.mp4', { type: 'video/mp4' }),
    ]
    populateVideo(container, files)
    expect(screen.getByText('Thumbnails')).toBeInTheDocument()
    const firstVideo = container.querySelector('video')
    Object.defineProperty(firstVideo, 'duration', { configurable: true, value: 42 })
    fireEvent.loadedMetadata(firstVideo)
    const range = screen.getByRole('slider', { name: 'Thumbnail time for first.mov' })
    expect(range).toHaveAttribute('max', '42')
    fireEvent.change(range, { target: { value: '7' } })
    expect(screen.getByText('7s')).toBeInTheDocument()
    expect(firstVideo.currentTime).toBe(7)
    fireEvent.click(screen.getByLabelText('Back up originals to Drive'))
    fireEvent.submit(container.querySelector('form'))

    expect(await screen.findByText(/Album created. Videos play in a few minutes./)).toBeInTheDocument()
    expect(media.processVideo).toHaveBeenCalledWith(files[0], 7)
    expect(media.processVideo).toHaveBeenCalledWith(files[1], 0)
    // The first video retains its decoder warmup; ready videos need not wait for it.
    expect(api.requestUploadUrls).toHaveBeenCalledTimes(2)
    expect(api.uploadFileToS3).toHaveBeenCalledTimes(4)
    expect(api.createAlbum).toHaveBeenCalledWith('admin-token', expect.objectContaining({
      albumId: '12345678-abcd-4567-8901-123456789012', type: 'video', title: 'Wedding Film!',
      description: 'Highlights', category: 'Weddings', s3Prefix: 'albums/wedding-film-12345678/',
      visibility: 'private', ownerEmail: 'client@example.com', isShared: false, backupToGoogleDrive: true,
      coverImageUrl: 'stored/thumb_first.mov.jpg', coverThumbKey: 'stored/thumb_first.mov.jpg', coverBlurhash: 'VIDEOHASH',
      createdAt: new Date('2026-05-04T12:00:00').toISOString(),
      images: [
        expect.objectContaining({ rawKey: 'stored/first.mov', thumbKey: 'stored/thumb_first.mov.jpg', thumbnailTime: 7 }),
        expect.objectContaining({ rawKey: 'stored/second.mp4', thumbKey: 'stored/thumb_second.mp4.jpg', thumbnailTime: 0 }),
      ],
    }))
    expect(container.querySelectorAll('video')).toHaveLength(0)
    unmount()
    expect(URL.revokeObjectURL).toHaveBeenCalled()
  })

  it('creates a link-only video album with server-selected keys and a share URL', async () => {
    api.requestUploadUrls.mockImplementation(async (_token, albumId, files) => ({ uploads: files.map(({ kind }) => ({ uploadUrl: 'https://upload.test', key: `albums/${albumId}/${kind}/server.jpg`, requiredHeaders: {} })) }))
    api.createAlbum.mockResolvedValue({ shareCode: 'film-share' })
    const { container } = videoMounted()
    fireEvent.click(audience('Link only'))
    const file = new File(['film'], 'clip.mp4', { type: 'video/mp4' })
    populateVideo(container, [file], { category: '' })
    const category = screen.getByRole('combobox', { name: 'Category' })
    expect(category).toBeRequired()
    fireEvent.submit(container.querySelector('form'))
    expect(api.requestUploadUrls).not.toHaveBeenCalled()
    fireEvent.change(category, { target: { value: '   ' } })
    fireEvent.submit(container.querySelector('form'))
    expect(screen.getByText('Enter a category before uploading.')).toBeInTheDocument()
    expect(api.requestUploadUrls).not.toHaveBeenCalled()
    fireEvent.change(category, { target: { value: '  Weddings  ' } })
    fireEvent.submit(container.querySelector('form'))

    expect(await screen.findByText('Album created. Videos play in a few minutes.')).toBeInTheDocument()
    const link = `${window.location.origin}/sharedalbum/film-share`
    expect(screen.getByText(link)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open in Albums' })).toHaveAttribute('href', '/admin/manage?type=video&scope=unlisted&album=12345678-abcd-4567-8901-123456789012')
    // A clipboard failure shows the link selected to copy by hand.
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } })
    try {
      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Copy link' })))
    } finally {
      delete navigator.clipboard
    }
    const field = screen.getByLabelText('Couldn’t copy. Select the link and copy it.')
    expect(field).toHaveValue(link)
    expect(field).toHaveAttribute('readonly')
    expect(api.createAlbum).toHaveBeenCalledWith('admin-token', expect.objectContaining({
      category: 'Weddings', visibility: 'unlisted', ownerEmail: '', isShared: true,
      coverImageUrl: 'albums/12345678-abcd-4567-8901-123456789012/thumbnail/server.jpg',
      images: [expect.objectContaining({ rawKey: 'albums/12345678-abcd-4567-8901-123456789012/original/server.jpg' })],
    }))
  })

  it('locks the thumbnail sliders while the upload uses their times', async () => {
    let finish
    media.processVideo.mockImplementationOnce(() => new Promise((resolve, reject) => { finish = reject }))
    const { container } = videoMounted()
    populateVideo(container, [new File(['film'], 'clip.mp4', { type: 'video/mp4' })])
    const range = screen.getByRole('slider', { name: 'Thumbnail time for clip.mp4' })
    fireEvent.change(range, { target: { value: '4' } })
    expect(range).toBeEnabled()
    fireEvent.submit(container.querySelector('form'))
    await waitFor(() => expect(media.processVideo).toHaveBeenCalledWith(expect.any(File), 4))
    expect(range).toBeDisabled()
    await act(async () => finish(new Error('Could not read the video')))
    expect(await screen.findByText('Could not read the video')).toBeInTheDocument()
    expect(range).toBeEnabled()
  })

  it('uses the default scrubber range before metadata and can return to public visibility', async () => {
    const { container } = videoMounted()
    fireEvent.click(audience('One client'))
    fireEvent.click(screen.getByRole('combobox', { name: 'Client' }))
    await screen.findByRole('option', { name: 'client@example.com' })
    populateVideo(container, [new File(['film'], 'clip.mp4', { type: 'video/mp4' })])
    expect(container.querySelector('input[type="range"]')).toHaveAttribute('max', '100')
    fireEvent.click(audience('Public'))
    expect(screen.queryByRole('combobox', { name: 'Client' })).toBeNull()
  })

  it('schedules a main gallery video album to publish later', async () => {
    const { container } = videoMounted()
    fireEvent.click(audience('Scheduled'))
    const when = screen.getByLabelText('Publish on')
    fireEvent.change(when, { target: { value: '' } })
    populateVideo(container, [new File(['film'], 'clip.mp4', { type: 'video/mp4' })])
    fireEvent.submit(container.querySelector('form'))
    expect(await screen.findByText('Choose a date and time to publish.')).toBeInTheDocument()

    const future = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000)
    future.setSeconds(0, 0)
    const pad = (value) => String(value).padStart(2, '0')
    fireEvent.change(when, { target: { value: `${future.getFullYear()}-${pad(future.getMonth() + 1)}-${pad(future.getDate())}T${pad(future.getHours())}:${pad(future.getMinutes())}` } })
    fireEvent.submit(container.querySelector('form'))
    expect(await screen.findByText(/Scheduled for /)).toBeInTheDocument()
    expect(api.createAlbum).toHaveBeenCalledWith('admin-token', expect.objectContaining({
      type: 'video', visibility: 'unlisted', isShared: false, publishAt: future.toISOString(),
    }))
  })

  it('reports discovery and upload errors without leaving the form disabled', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    api.fetchAllAlbums.mockRejectedValue(new Error('categories unavailable'))
    api.listUsers.mockRejectedValueOnce(new Error('users unavailable'))
    const { container } = videoMounted()
    await waitFor(() => expect(console.error).toHaveBeenCalled())
    fireEvent.click(audience('One client'))
    await waitFor(() => expect(api.listUsers).toHaveBeenCalled())
    fireEvent.click(audience('Public'))
    populateVideo(container, [new File(['film'], 'bad.mp4', { type: 'video/mp4' })])
    media.processVideo.mockRejectedValueOnce({})
    fireEvent.submit(container.querySelector('form'))
    expect(await screen.findByText('Upload failed.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create album' })).toBeEnabled()
  })

  it('shows an actionable message for a browser-incompatible video codec', async () => {
    const { container } = videoMounted()
    populateVideo(container, [new File(['film'], 'camera.mov', { type: 'video/quicktime' })])
    media.processVideo.mockRejectedValueOnce(new Error(
      'This video codec cannot be decoded by your browser. Export the video as H.264 MP4 and try again.',
    ))
    fireEvent.submit(container.querySelector('form'))

    expect(await screen.findByText(/Export the video as H\.264 MP4/i)).toBeInTheDocument()
    expect(api.requestUploadUrls).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Create album' })).toBeEnabled()
  })
})
