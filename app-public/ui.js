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
export const rating = (average, votes) => votes ? Number(average).toFixed(1) + ' / 5 · ' + votes : 'Unrated';
export const panel = (label, content, className = '') => h('section', { class: 'panel ' + className },
    h('h2', { class: 'strip' }, label), h('div', { class: 'panel-body' }, content));
