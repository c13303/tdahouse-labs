import { h } from './ui.js';

const types = ['image/jpeg', 'image/png', 'image/webp'];

function setFile(input, file) {
    const transfer = new DataTransfer();
    transfer.items.add(file);
    input.files = transfer.files;
}

document.addEventListener('paste', event => {
    const input = document.querySelector('.artwork-target input[type=file]');
    const item = input && [...(event.clipboardData?.items || [])]
        .find(item => item.kind === 'file' && item.type.startsWith('image/'));
    const file = item?.getAsFile();
    if (!file) return;
    event.preventDefault();
    setFile(input, file);
    input.dispatchEvent(new Event('change'));
});


export function artworkPicker(formId, maxBytes) {
    const input = h('input', { type: 'file', name: 'artwork', form: formId, class: 'visually-hidden',
        accept: 'image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp', 'aria-label': 'Choose artwork' });
    const preview = h('img', { alt: 'Artwork preview', hidden: true });
    const prompt = h('span', { class: 'artwork-prompt' }, 'Drop image here', h('small', {}, 'or Ctrl+V'));
    const status = h('p', { class: 'artwork-status meta', role: 'status' });
    const clear = h('button', { type: 'button', hidden: true, onclick: () => showStored() }, 'Discard selection');
    const target = h('label', { class: 'artwork-target',
        ondragover: event => {
            if (!event.dataTransfer.types.includes('Files')) return;
            event.preventDefault();
            target.classList.add('dragging');
        },
        ondragleave: event => {
            if (!target.contains(event.relatedTarget)) target.classList.remove('dragging');
        },
        ondrop: event => {
            event.preventDefault();
            target.classList.remove('dragging');
            selectFile(event.dataTransfer.files[0]);
        },
    }, input, prompt, preview);
    const element = h('div', { class: 'artwork-picker' }, target,
        h('div', { class: 'artwork-picker-controls' }, h('strong', {}, 'Track artwork'),
            h('span', { class: 'meta' }, 'Optional · JPEG, PNG, WebP'), clear, status));
    let stored = null;
    let localUrl;

    function show(url) {
        if (localUrl && url !== localUrl) {
            URL.revokeObjectURL(localUrl);
            localUrl = null;
        }
        preview.hidden = !url;
        prompt.hidden = !!url;
        if (url) preview.src = url;
        else preview.removeAttribute('src');
    }
    preview.onload = preview.onerror = () => {
        if (preview.src === localUrl) {
            URL.revokeObjectURL(localUrl);
            localUrl = null;
        }
    };
    function showStored() {
        input.value = '';
        clear.hidden = true;
        status.textContent = '';
        show(stored);
        input.dispatchEvent(new Event('artwork-selection'));
    }
    function selectFile(file) {
        if (!file) return;
        if (!(types.includes(file.type) || (!file.type && /\.(jpe?g|png|webp)$/i.test(file.name)))
            || file.size < 1 || file.size > maxBytes) {
            showStored();
            status.textContent = file.size > maxBytes ? 'Image exceeds the upload limit.' : 'Choose a JPEG, PNG or WebP.';
            return;
        }
        if (input.files[0] !== file) setFile(input, file);
        if (localUrl) URL.revokeObjectURL(localUrl);
        localUrl = URL.createObjectURL(file);
        show(localUrl);
        clear.hidden = false;
        status.textContent = file.name;
        input.dispatchEvent(new Event('artwork-selection'));
    }
    input.addEventListener('change', () => selectFile(input.files[0]));
    return {
        element, input,
        update(url, reset = false) {
            if (!reset && stored === url) return;
            stored = url;
            if (reset || !input.files.length) showStored();
        },
    };
}
