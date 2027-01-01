// Extras for visitors who allow scripts. Every page works without this file.
'use strict'

document.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.target.closest('input, select, textarea, video')) return
    const rel = { ArrowLeft: 'prev', ArrowRight: 'next' }[event.key]
    const link = rel && document.querySelector(`a[rel="${rel}"]`)
    if (link) location.href = link.href
})

const form = document.querySelector('form.search')
if (form) {
    let timer, request
    const update = () => {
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
    }
    form.addEventListener('input', update)
}

const quiz = document.querySelector('[data-quiz]')
if (quiz) {
    const read = () => { try { return JSON.parse(sessionStorage.getItem('quiz')) || {} } catch { return {} } }
    const show = () => {
        const answers = Object.values(read())
        document.getElementById('score').textContent = answers.length ? `Your score: ${answers.filter(Boolean).length} of ${answers.length}` : ''
    }
    quiz.addEventListener('toggle', event => {
        const answers = read()
        if (!event.target.open || quiz.dataset.quiz in answers) return
        answers[quiz.dataset.quiz] = event.target.classList.contains('right')
        try { sessionStorage.setItem('quiz', JSON.stringify(answers)) } catch { /* No score without storage. */ }
        show()
    }, true)
    show()
}
