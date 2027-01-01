// Extras for visitors who allow scripts. Every page works without this file.
'use strict'

document.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.target.closest('input, select, textarea, video')) return
    const link = event.key === 'Escape' ? document.querySelector('.linen-lightbox-close, .tv-top .tv-button')
        : { ArrowLeft: 1, ArrowRight: 1 }[event.key] && !event.target.closest('[tabindex="0"]')
            ? document.querySelector(`a[rel="${event.key === 'ArrowLeft' ? 'prev' : 'next'}"]`) : null
    if (link) location.href = link.href
})

// Switch the theme in place. The link's own address keeps the choice for the next page.
for (const link of document.querySelectorAll('.onion-to-dark, .onion-to-light')) {
    link.addEventListener('click', async event => {
        event.preventDefault()
        const theme = link.classList.contains('onion-to-dark') ? 'dark' : 'light'
        try {
            await fetch(`/theme/${theme}/version.txt`, { cache: 'no-store' })
            for (const element of document.querySelectorAll('[data-theme]')) element.dataset.theme = theme
        } catch { location.href = link.href }
    })
}

document.addEventListener('click', event => {
    for (const menu of document.querySelectorAll('details.onion-menu[open]')) if (!menu.contains(event.target)) menu.open = false
})

// Arrows for the rows of albums.
for (const row of document.querySelectorAll('.onion-row')) {
    const box = document.createElement('div')
    box.className = 'onion-row-box'
    row.replaceWith(box)
    box.append(row)
    const arrows = [[-1, 'Scroll left', 'M15 19l-7-7 7-7', 'left'], [1, 'Scroll right', 'M9 5l7 7-7 7', 'right']].map(([direction, label, path, side]) => {
        const button = document.createElement('button')
        button.className = 'onion-row-arrow'
        button.style[side] = '.75rem'
        button.setAttribute('aria-label', label)
        button.innerHTML = `<svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`
        button.addEventListener('click', () => row.scrollBy({ left: direction * row.clientWidth * .8, behavior: 'smooth' }))
        box.append(button)
        return button
    })
    const update = () => {
        arrows[0].hidden = row.scrollLeft < 8
        arrows[1].hidden = row.scrollLeft > row.scrollWidth - row.clientWidth - 8
    }
    row.addEventListener('scroll', update, { passive: true })
    update()
}

const form = document.querySelector('form.archive-search-controls')
if (form) {
    let timer, request
    form.addEventListener('input', () => {
        clearTimeout(timer)
        timer = setTimeout(async () => {
            const query = new URLSearchParams(new FormData(form))
            request?.abort()
            request = new AbortController()
            try {
                const response = await fetch(`/search?${query}&part=1`, { signal: request.signal })
                if (!response.ok) return
                document.getElementById('results').innerHTML = await response.text()
                history.replaceState(null, '', `/search?${query}`)
            } catch { /* The Search button still works. */ }
        }, 400)
    })
}

const quiz = document.querySelector('[data-quiz]')
if (quiz) {
    const read = () => { try { return JSON.parse(sessionStorage.getItem('quiz')) || {} } catch { return {} } }
    const show = () => {
        const answers = Object.values(read())
        document.getElementById('score').textContent = `${answers.filter(Boolean).length} / ${answers.length} correct`
    }
    quiz.addEventListener('change', event => {
        const answers = read()
        if (quiz.dataset.quiz in answers) return
        answers[quiz.dataset.quiz] = event.target.classList.contains('onion-right')
        try { sessionStorage.setItem('quiz', JSON.stringify(answers)) } catch { /* No score without storage. */ }
        show()
    })
    show()
}
