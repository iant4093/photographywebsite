import { memo } from 'react'
import { StatusDot } from '../AdminKit'
import { albumCoverUrl } from '../../../utils/mediaUrls'
import { formatPublishAt } from '../../../utils/publishSchedule'
import AlbumRowMenu from './AlbumRowMenu'
import { albumMeta, driveBackupState, isScheduled, shareLink, visibilityLabel } from './albumHelpers'

// Row actions. `onAction(name, album)` is one stable callback from the page,
// so unchanged rows skip re-rendering while the list filters or reorders.
function rowMenuItems({ album, type, expanded, saving, backup, onAction }) {
    const noun = type === 'video' ? 'videos' : 'photos'
    const link = album.visibility === 'unlisted' ? shareLink(album) : ''
    const scheduled = isScheduled(album)
    const run = (name) => () => onAction(name, album)
    return [
        { label: 'Edit details', disabled: saving, onSelect: run('edit') },
        { label: expanded ? `Hide ${noun}` : `Add or remove ${noun}`, disabled: saving, onSelect: run('media') },
        link && { label: 'Copy share link', onSelect: run('copy-link') },
        album.visibility === 'unlisted' && {
            label: scheduled ? 'Change publish time…' : 'Schedule publish…',
            disabled: saving,
            onSelect: run('schedule'),
        },
        scheduled && { label: 'Publish now', disabled: saving, onSelect: run('publish-now') },
        scheduled && { label: 'Cancel schedule', disabled: saving, onSelect: run('cancel-schedule') },
        driveBackupState(backup).canRetry && { label: 'Retry backup', onSelect: run('retry-backup') },
        { label: 'Move to Recently deleted', danger: true, separated: true, disabled: saving, onSelect: run('trash') },
    ]
}

// One album in a category list: cover, title, visibility, Drive backup state,
// and either the actions menu or (while arranging) the reorder arrows.
function AlbumRow({
    album, type, scope, arranging, showArrows, canMoveUp, canMoveDown, movingDisabled, onMove,
    backup, saving, expanded = false, highlighted = false, onAction, registerRow, children,
}) {
    const cover = albumCoverUrl(album)
    const meta = albumMeta(album, type)
    const drive = driveBackupState(backup)
    const scheduled = isScheduled(album)
    return (
        <li
            ref={(node) => registerRow?.(album.albumId, node)}
            data-album-id={album.albumId}
            tabIndex={-1}
            className={`admin-albums-row${highlighted ? ' is-highlighted' : ''}`}
            aria-busy={saving || undefined}
        >
            <div className="admin-albums-row-line">
                {showArrows && (
                    <span className="admin-albums-arrows">
                        <button type="button" onClick={() => onMove(album, -1)} disabled={!canMoveUp || movingDisabled}
                            aria-label={`Move ${album.title} earlier`} title="Move earlier">↑</button>
                        <button type="button" onClick={() => onMove(album, 1)} disabled={!canMoveDown || movingDisabled}
                            aria-label={`Move ${album.title} later`} title="Move later">↓</button>
                    </span>
                )}
                <span className="admin-albums-cover" aria-hidden="true">
                    {cover && <img src={cover} alt="" loading="lazy" decoding="async" />}
                </span>
                <div className="admin-albums-title">
                    {/* While arranging, a click on the row would fight the arrows. Otherwise the
                        whole row opens the album's photos (the button's hit area covers it). */}
                    <h3>
                        {arranging ? album.title : (
                            <button type="button" className="admin-albums-open" aria-expanded={expanded}
                                onClick={() => onAction('media', album)}>
                                {album.title}
                            </button>
                        )}
                    </h3>
                    {(meta || saving) && (
                        <span className="admin-albums-meta">
                            {meta}
                            {saving && <span role="status">{meta ? ' · ' : ''}Saving…</span>}
                        </span>
                    )}
                </div>
                {!arranging && (
                    <>
                        <span className="admin-albums-visibility">
                            {scheduled
                                ? <time dateTime={album.publishAt} title={`Publishes to the main gallery ${formatPublishAt(album.publishAt)}`}>{visibilityLabel(album, scope)}</time>
                                : visibilityLabel(album, scope)}
                        </span>
                        <span className="admin-albums-drive" aria-live="polite">
                            <StatusDot tone={drive.tone}><span className="admin-sr-only">Drive backup: </span>{drive.label}</StatusDot>
                        </span>
                        <AlbumRowMenu
                            label={`Actions for ${album.title}`}
                            items={rowMenuItems({ album, type, expanded, saving, backup, onAction })}
                        />
                    </>
                )}
            </div>
            {children}
        </li>
    )
}

export default memo(AlbumRow)
