import { MUSEUM_AVATARS } from '../../utils/museumAvatars'
import { museumAvatarById } from '../../utils/museumMultiplayerJoin'

function museumAvatarThumbnail(id) {
    return `/assets/museum/avatars/thumbnails/${id}.webp`
}

// The entry panel's choice between a shared visit and a solo one, and who
// you appear as to others. Native radios keep arrow-key and screen-reader
// behaviour; the labels carry the touch targets.
export default function MuseumJoinOptions({ mode, onModeChange, avatarId, onAvatarChange, hint }) {
    const avatar = museumAvatarById(avatarId) ?? MUSEUM_AVATARS[0]
    return (
        <fieldset className="museum-join">
            <legend className="museum-visually-hidden">How would you like to visit?</legend>
            <div className="museum-join-mode">
                {[['together', 'Visit together'], ['alone', 'Explore alone']].map(([value, label]) => (
                    <label key={value} data-checked={mode === value}>
                        <input type="radio" name="museum-join-mode" value={value} checked={mode === value}
                            onChange={() => onModeChange(value)} />
                        <span>{label}</span>
                    </label>
                ))}
            </div>
            <p className="museum-join-hint" aria-live="polite">{mode === 'together' ? hint : 'You will have the gallery to yourself.'}</p>
            {mode === 'together' && (
                <details className="museum-avatar-choice">
                    <summary>
                        <img src={museumAvatarThumbnail(avatar.id)} alt="" width="44" height="44" decoding="async" />
                        <span><span className="museum-avatar-choice-prefix">Others see you as </span><strong>{avatar.name}</strong></span>
                        <span className="museum-avatar-choice-action" aria-hidden="true">Change</span>
                    </summary>
                    <div className="museum-avatar-grid" role="radiogroup" aria-label="Your avatar">
                        {MUSEUM_AVATARS.map(option => (
                            <label key={option.id} data-checked={option.id === avatar.id}>
                                <input type="radio" name="museum-avatar" value={option.id} checked={option.id === avatar.id}
                                    onChange={() => onAvatarChange(option.id)} />
                                <img src={museumAvatarThumbnail(option.id)} alt="" width="56" height="56" loading="lazy" decoding="async" />
                                <span>{option.name}</span>
                            </label>
                        ))}
                    </div>
                </details>
            )}
        </fieldset>
    )
}
