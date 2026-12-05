import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import MuseumJoinOptions from './MuseumJoinOptions'
import MuseumRoomStatus from './MuseumRoomStatus'
import { museumRoomStatusView } from '../../utils/museumRoomStatus'

describe('museum join options', () => {
    it('offers visiting together or alone and reports the choice', () => {
        const onModeChange = vi.fn()
        render(<MuseumJoinOptions mode="together" onModeChange={onModeChange} avatarId="mei" onAvatarChange={vi.fn()} hint="2 other visitors are exploring now." />)
        expect(screen.getByRole('radio', { name: 'Visit together' })).toBeChecked()
        expect(screen.getByText('2 other visitors are exploring now.')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('radio', { name: 'Explore alone' }))
        expect(onModeChange).toHaveBeenCalledWith('alone')
    })

    it('lets a visitor pick one of the ten avatars', () => {
        const onAvatarChange = vi.fn()
        render(<MuseumJoinOptions mode="together" onModeChange={vi.fn()} avatarId="mei" onAvatarChange={onAvatarChange} />)
        expect(screen.getByText('Mei', { selector: 'strong' })).toBeInTheDocument()
        const avatars = screen.getByRole('radiogroup', { name: 'Your avatar' })
        expect(avatars.querySelectorAll('input[type="radio"]')).toHaveLength(10)
        expect(screen.getByRole('radio', { name: 'Mei' })).toBeChecked()
        fireEvent.click(screen.getByRole('radio', { name: 'Kenji' }))
        expect(onAvatarChange).toHaveBeenCalledWith('kenji')
    })

    it('hides the avatar picker when exploring alone', () => {
        render(<MuseumJoinOptions mode="alone" onModeChange={vi.fn()} avatarId="mei" onAvatarChange={vi.fn()} hint="ignored" />)
        expect(screen.queryByRole('radiogroup', { name: 'Your avatar' })).toBeNull()
        expect(screen.getByText('You will have the gallery to yourself.')).toBeInTheDocument()
    })
})

describe('museum room status', () => {
    it('announces the room state and offers a refresh only for an update', () => {
        const { rerender } = render(<MuseumRoomStatus view={museumRoomStatusView({ mode: 'together', status: 'open', others: 2 })} />)
        expect(screen.getByRole('status')).toHaveTextContent('3 visitors here')
        expect(screen.queryByRole('button')).toBeNull()
        rerender(<MuseumRoomStatus view={museumRoomStatusView({ mode: 'together', status: 'incompatible' })} />)
        expect(screen.getByRole('button', { name: 'Refresh' })).toBeInTheDocument()
        rerender(<MuseumRoomStatus view={null} />)
        expect(screen.queryByRole('status')).toBeNull()
    })
})
