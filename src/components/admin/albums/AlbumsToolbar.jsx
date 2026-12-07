import { useId, useState } from 'react'
import useMediaQuery from '../../../hooks/useMediaQuery'
import { SegmentedControl } from '../AdminKit'
import SiteSelect from '../../SiteSelect'

const TYPE_OPTIONS = [{ value: 'photo', label: 'Photo' }, { value: 'video', label: 'Video' }]

// Sticky filter bar: type, which albums (main gallery, link-only, or one
// client's), title search, category, and the Arrange/Done toggle.
export default function AlbumsToolbar({
    type, onTypeChange, scope, onScopeChange, userSearch, onUserSearch, users,
    search, onSearch, searchRef, categories, categoryCounts, partialCounts, categoryFilter, onCategoryFilter,
    arranging, canArrange, arrangeDisabled, arrangeLabel, onToggleArrange,
}) {
    const resultsId = useId()
    const filtersId = useId()
    // Phones keep type, scope and search in view; client, category and Arrange
    // fold behind a Filters button so the list starts on the first screen.
    const phone = useMediaQuery('(max-width: 640px)')
    const [filtersOpen, setFiltersOpen] = useState(false)
    const categoryActive = Boolean(categoryFilter) && categories.includes(categoryFilter)
    const showFilters = !phone || filtersOpen || arranging
    const isClient = scope !== 'public' && scope !== 'unlisted'
    const scopeOptions = [
        { value: 'public', label: 'Main gallery' },
        { value: 'unlisted', label: 'Link only' },
        ...(isClient ? [{ value: scope, label: scope }] : []),
    ]
    return (
        <div role="toolbar" aria-label="Filter albums" className="admin-albums-toolbar">
            <SegmentedControl label="Type" options={TYPE_OPTIONS} value={type} onChange={onTypeChange} />
            <SegmentedControl label="Showing" options={scopeOptions} value={scope} onChange={onScopeChange} />
            {!arranging && (
                <label className="admin-field admin-albums-search">
                    Search
                    <input
                        ref={searchRef}
                        type="search"
                        className="admin-input"
                        placeholder={phone ? 'Album title' : 'Album title (press /)'}
                        aria-keyshortcuts="/"
                        value={search}
                        onChange={(e) => onSearch(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Escape' && search) { e.preventDefault(); onSearch('') } }}
                    />
                </label>
            )}
            {phone && !arranging && (
                <button type="button" className="admin-button admin-albums-filters-toggle" aria-expanded={filtersOpen} aria-controls={filtersId}
                    onClick={() => setFiltersOpen((open) => !open)}>
                    Filters{categoryActive ? ' · 1' : ''}
                </button>
            )}
            {showFilters && (
            <div id={filtersId} className="admin-albums-filters">
            <div className="admin-albums-client">
                <label className="admin-field">
                    Client albums
                    <input
                        type="search"
                        className="admin-input"
                        placeholder="Search clients…"
                        value={userSearch}
                        onChange={(e) => onUserSearch(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Escape' && userSearch) { e.preventDefault(); onUserSearch('') } }}
                        aria-controls={userSearch ? resultsId : undefined}
                    />
                </label>
                {userSearch && (
                    <div id={resultsId} className="admin-albums-client-results">
                        {users.map((u) => (
                            <button key={u.email} type="button" onClick={() => { onScopeChange(u.email); onUserSearch('') }}>
                                {u.email}
                            </button>
                        ))}
                        {users.length === 0 && <p>No clients found</p>}
                    </div>
                )}
            </div>
            {!arranging && (
                <>
                    {categories.length > 0 && (
                        <div className="admin-field admin-albums-category">
                            <span aria-hidden="true">Category</span>
                            <SiteSelect aria-label="Category" className="admin-input" value={categories.includes(categoryFilter) ? categoryFilter : ''} onChange={onCategoryFilter}
                                options={[{ value: '', label: 'All' }, ...categories.map((name) => ({ value: name, label: `${name} (${categoryCounts[name]}${partialCounts ? '+' : ''})` }))]} />
                        </div>
                    )}
                </>
            )}
            {canArrange && (
                <button type="button" className="admin-button admin-albums-arrange" aria-pressed={arranging} disabled={arrangeDisabled} onClick={onToggleArrange}>
                    {arrangeLabel}
                </button>
            )}
            </div>
            )}
        </div>
    )
}
