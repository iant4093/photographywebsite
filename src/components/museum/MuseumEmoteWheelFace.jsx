import { MUSEUM_EMOTES } from '../../utils/museumEmotes'

const SYMBOLS = ['✋', '☻', '↗', '✦', '↻', '〰', '⇢', '♫']
const nothing = () => {}

// What the emote wheel looks like (MuseumEmoteWheel turns it; MuseumPromptsAhead has it painted once ahead).
export default function MuseumEmoteWheelFace({ selection = -1, touchMode = false, onSelect = nothing, onEnter = nothing, onPick = nothing, onCancel = nothing }) {
    return (
        <div className="museum-emote-wheel">
            <div className="museum-emote-center">
                <strong>{MUSEUM_EMOTES[selection]?.label ?? 'Emotes'}</strong>
                <span>{touchMode ? 'Tap an emote' : 'Release B to play'}</span>
                <button type="button" onClick={onCancel}>Cancel</button>
            </div>
            {MUSEUM_EMOTES.map((emote, index) => {
                const angle = index * Math.PI / 4
                return <button type="button" key={emote.id} data-selected={selection === index}
                    className="museum-emote-option"
                    style={{ '--wheel-x': Math.sin(angle), '--wheel-y': -Math.cos(angle) }}
                    onFocus={() => onSelect(index)}
                    onPointerEnter={() => onEnter(index)}
                    onClick={() => onPick(index)}>
                    <i aria-hidden="true">{SYMBOLS[index]}</i>
                    <span>{emote.label}</span>
                </button>
            })}
        </div>
    )
}
