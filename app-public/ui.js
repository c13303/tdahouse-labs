export const h = (tag, props = {}, ...children) => {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
        if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
        else if (value !== false && value != null) el.setAttribute(key, value === true ? '' : value);
    }
    el.append(...children.flat(Infinity).filter(value => value != null && value !== false));
    return el;
};

export const button = (label, onclick, className) => h('button', { type: 'button', onclick, class: className }, label);
export const link = (label, href) => h('a', { href }, label);
export function disabledTracksFilter(checked) {
    return h('label', { class: 'check' }, text('disabled', '1', {
        type: 'checkbox', checked, onchange: event => event.currentTarget.form.requestSubmit(),
    }), 'Disabled trax');
}
export function libraryTagHref(query, tag) {
    const params = new URLSearchParams(query);
    params.delete('page');
    params.set('tags', tag);
    return '#library?' + params;
}
export function tagInput(id, request) {
    const input = text('tag', '', { required: true, maxlength: 64, list: id,
        'aria-label': 'Tag name', placeholder: 'Add a tag…' });
    const suggestions = h('datalist', { id });
    let timer;
    for (const event of ['focus', 'input']) input.addEventListener(event, () => {
        clearTimeout(timer);
        const query = input.value;
        timer = setTimeout(async () => {
            try {
                const { rows } = await request('tags', { q: query });
                if (input.value === query) suggestions.replaceChildren(...rows.map(value => h('option', { value })));
            } catch {
                if (input.value === query) suggestions.replaceChildren();
            }
        }, 150);
    });
    return { input, suggestions };
}
export const date = value => value
    ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value.replace(' ', 'T') + 'Z'))
    : '—';
export const field = (label, control) => h('label', { class: 'field' }, h('span', {}, label), control);
export const text = (name, value = '', attrs = {}) => h('input', { name, value, ...attrs });
export const area = (name, value = '', maxlength = 10000) => h('textarea', { name, rows: 3, maxlength }, value);
export const select = (name, items, selected = '') => h('select', { name },
    items.map(([value, label]) => h('option', { value, selected: String(value) === String(selected) }, label)));
export const hiddenFields = values => Object.entries(values).map(([name, value]) => text(name, value, { type: 'hidden' }));
export const badge = (label, className = '') => h('span', { class: 'badge ' + className }, label);
export const rating = (average, votes) => votes ? '★ ' + Number(average).toFixed(1) + ' / 5 (' + votes + ')' : '—';
export const stars = score => h('span', { class: 'review-stars', role: 'img', 'aria-label': score + ' out of 5 stars' },
    '★'.repeat(score) + '☆'.repeat(5 - score));

export function starInput(selected) {
    return h('fieldset', { class: 'star-input' }, h('legend', { class: 'visually-hidden' }, 'Rating'),
        [1, 2, 3, 4, 5].map(score => h('label', {},
            text('score', score, { class: 'visually-hidden', type: 'radio', required: true,
                checked: score === selected, 'aria-label': score + (score === 1 ? ' star' : ' stars') }),
            h('span', { 'aria-hidden': 'true' }))));
}

export const panel = (label, content, className = '') => h('section', { class: 'panel ' + className },
    h('h2', { class: 'strip' }, label), h('div', { class: 'panel-body' }, content));
