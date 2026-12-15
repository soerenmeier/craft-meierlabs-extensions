// Soft hyphens (U+00AD) in titles, plain text and CKEditor fields:
// Ctrl+Shift+- inserts one at the cursor, or removes the one next to the
// cursor (or all in the selection), and existing ones get a visible marker
// while editing. The stored value is always the plain character.

const SHY = '\u00AD';
const MARKER = 'mle-shy';

const PLAIN_INPUTS = [
	'.field[data-type$="PlainText"] input.text',
	'.field[data-type$="PlainText"] textarea',
	'.field[data-attribute="title"] input.text',
].join(',');

export function initSoftHyphens() {
	fixSlugGenerator();

	document.addEventListener('keydown', onPlainKeydown, true);

	scan(document.body);
	new MutationObserver(records => {
		for (const r of records) {
			for (const node of r.addedNodes) {
				if (node.nodeType === Node.ELEMENT_NODE) scan(node);
			}
		}
	}).observe(document.body, { childList: true, subtree: true });
}

function isShyShortcut(ev) {
	// the minus key gives `_` with shift on most layouts
	return (
		ev.ctrlKey &&
		ev.shiftKey &&
		!ev.altKey &&
		(ev.key === '-' || ev.key === '_' || ev.code === 'Minus')
	);
}

function scan(root) {
	const editables = root.querySelectorAll('.ck-editor__editable');
	editables.forEach(el => initEditable(el));
	if (root.matches?.('.ck-editor__editable')) initEditable(root);

	root.querySelectorAll(PLAIN_INPUTS).forEach(initPlain);
	if (root.matches?.(PLAIN_INPUTS)) initPlain(root);
}

// slugs are generated from the title, the soft hyphen must not split words
function fixSlugGenerator() {
	const proto = window.Craft?.SlugGenerator?.prototype;
	if (!proto) return;

	const orig = proto.generateTargetValue;
	proto.generateTargetValue = function (value) {
		return orig.call(this, value.replaceAll(SHY, ''));
	};
}

// CKEditor

function initEditable(el, tries = 0) {
	if (el._mleShy) return;

	// the editor sets the instance on the element after it is in the dom
	const editor = el.ckeditorInstance;
	if (!editor) {
		if (tries < 50) setTimeout(() => initEditable(el, tries + 1), 100);
		return;
	}

	el._mleShy = true;
	if (editor._mleShy) return;
	editor._mleShy = true;

	initEditor(editor);
}

function initEditor(editor) {
	const model = editor.model;

	editor.conversion.for('editingDowncast').markerToHighlight({
		model: MARKER,
		view: { classes: MARKER },
	});

	editor.editing.view.document.on(
		'keydown',
		(evt, data) => {
			// fields the user can't edit stay as they are
			if (!isShyShortcut(data.domEvent) || editor.isReadOnly) return;
			data.preventDefault();
			evt.stop();

			model.change(writer => {
				const selection = model.document.selection;
				const found = shyRangesAround(model, selection);
				if (found.length) {
					// from the end, so the other ranges stay valid
					found
						.sort((a, b) => (a.start.isAfter(b.start) ? -1 : 1))
						.forEach(r => writer.remove(r));
					return;
				}

				const attrs = selection.getAttributes();
				model.insertContent(writer.createText(SHY, attrs));
			});
		},
		{ priority: 'high' },
	);

	model.document.on('change:data', () => syncMarkers(editor));
	syncMarkers(editor);
}

// the soft hyphens the shortcut removes: all in the selection, or the one
// right before or else right after the cursor
function shyRangesAround(model, selection) {
	if (!selection.isCollapsed) {
		return [...selection.getRanges()].flatMap(r => shyRanges(model, r));
	}

	const pos = selection.getFirstPosition();
	const before = model.createRange(
		pos.getShiftedBy(-Math.min(pos.offset, 1)),
		pos,
	);
	const after = model.createRange(
		pos,
		pos.getShiftedBy(Math.min(pos.parent.maxOffset - pos.offset, 1)),
	);
	for (const range of [before, after]) {
		const found = shyRanges(model, range);
		if (found.length) return found;
	}
	return [];
}

function shyRanges(model, range) {
	const ranges = [];
	for (const item of range.getItems()) {
		if (!item.is('$textProxy')) continue;

		let idx = item.data.indexOf(SHY);
		while (idx !== -1) {
			const start = model.createPositionAt(
				item.parent,
				item.startOffset + idx,
			);
			ranges.push(model.createRange(start, start.getShiftedBy(1)));
			idx = item.data.indexOf(SHY, idx + 1);
		}
	}
	return ranges;
}

// a marker around every soft hyphen, shown as a highlight in the editing
// view only, so nothing of it ends up in the data
function syncMarkers(editor) {
	const model = editor.model;

	const ranges = [...model.document.getRoots()].flatMap(root =>
		shyRanges(model, model.createRangeIn(root)),
	);

	const existing = [...model.markers.getMarkersGroup(MARKER)];
	if (!ranges.length && !existing.length) return;

	model.change(writer => {
		existing.forEach(m => writer.removeMarker(m));
		ranges.forEach((range, i) => {
			writer.addMarker(`${MARKER}:${i}`, {
				range,
				usingOperation: false,
				affectsData: false,
			});
		});
	});
}

// plain text inputs

function onPlainKeydown(ev) {
	if (!isShyShortcut(ev)) return;
	const input = ev.target;
	if (!input.matches?.(PLAIN_INPUTS) || input.readOnly || input.disabled) {
		return;
	}

	ev.preventDefault();
	ev.stopPropagation();

	input.focus();

	let { selectionStart: start, selectionEnd: end, value } = input;
	let text = SHY;
	if (start !== end) {
		const selected = value.slice(start, end);
		if (selected.includes(SHY)) text = selected.replaceAll(SHY, '');
	} else if (value[start - 1] === SHY) {
		start--;
		text = '';
	} else if (value[end] === SHY) {
		end++;
		text = '';
	}

	input.setSelectionRange(start, end);
	// insertText keeps the undo history of the input, an empty text
	// deletes the selection
	const ok = text
		? document.execCommand('insertText', false, text)
		: document.execCommand('delete');
	if (!ok) {
		input.setRangeText(text, start, end, 'end');
		input.dispatchEvent(new Event('input', { bubbles: true }));
	}
}

// inputs can't style single characters, so a layer above the input repeats
// its text invisibly and only shows the markers
function initPlain(input) {
	// an input that comes back (e.g. a moved matrix block) is drawn again
	if (input._mleShy) return input._mleShy();

	let overlay = null;
	let inner = null;
	let timer = null;
	let rendered = '';

	// what the overlay depends on: value, size and position of the input
	const state = () =>
		[
			input.value,
			input.offsetWidth,
			input.offsetHeight,
			input.offsetTop,
			input.offsetLeft,
		].join('|');

	const update = () => {
		const value = input.value;
		if (!value.includes(SHY)) {
			if (overlay) overlay.hidden = true;
			clearInterval(timer);
			timer = null;
			return;
		}

		if (!overlay) {
			overlay = document.createElement('div');
			overlay.className = 'mle-shy-overlay';
			overlay.setAttribute('aria-hidden', 'true');
			inner = document.createElement('div');
			overlay.appendChild(inner);
			input.insertAdjacentElement('afterend', overlay);
		}
		overlay.hidden = false;

		// other scripts (e.g. ai buttons) set the value without an input
		// event and tabs or slideouts change the size, so check while
		// there are markers to show
		if (!timer) timer = setInterval(check, 300);
		rendered = state();

		const parent = overlay.offsetParent ?? input.parentElement;
		if (getComputedStyle(parent).position === 'static') {
			parent.style.position = 'relative';
		}

		copyStyles(input, overlay);
		overlay.style.top = input.offsetTop + 'px';
		overlay.style.left = input.offsetLeft + 'px';
		overlay.style.width = input.offsetWidth + 'px';
		overlay.style.height = input.offsetHeight + 'px';

		const isArea = input.tagName === 'TEXTAREA';
		inner.style.whiteSpace = isArea ? 'pre-wrap' : 'pre';
		// a textarea wraps inside its content box, minus the scrollbar
		inner.style.width = isArea
			? input.clientWidth - padX(input) + 'px'
			: '';

		inner.replaceChildren(
			...value.split(SHY).flatMap((part, i) => {
				const nodes = [document.createTextNode(part)];
				if (i > 0) {
					const mark = document.createElement('span');
					mark.className = 'mle-shy-mark';
					mark.textContent = SHY;
					nodes.unshift(mark);
				}
				return nodes;
			}),
		);
		// a trailing newline in a textarea still takes a line
		if (isArea && value.endsWith('\n')) inner.append(' ');

		scroll();
	};

	const check = () => {
		if (!input.isConnected) {
			clearInterval(timer);
			timer = null;
			overlay.remove();
			overlay = null;
			return;
		}
		if (state() !== rendered) update();
	};

	const scroll = () => {
		if (!inner) return;
		inner.style.transform = `translate(${-input.scrollLeft}px, ${-input.scrollTop}px)`;
	};

	input.addEventListener('input', update);
	input.addEventListener('change', update);
	input.addEventListener('focus', update);
	input.addEventListener('scroll', scroll);
	// the caret moving can scroll a single line input
	input.addEventListener('keyup', scroll);
	input.addEventListener('select', scroll);

	input._mleShy = update;
	update();
}

const COPIED = [
	'fontFamily',
	'fontSize',
	'fontWeight',
	'fontStyle',
	'letterSpacing',
	'wordSpacing',
	'lineHeight',
	'textAlign',
	'textIndent',
	'textTransform',
	'paddingTop',
	'paddingRight',
	'paddingBottom',
	'paddingLeft',
	'borderTopWidth',
	'borderRightWidth',
	'borderBottomWidth',
	'borderLeftWidth',
	'boxSizing',
	'direction',
	'tabSize',
];

function copyStyles(from, to) {
	const style = getComputedStyle(from);
	for (const prop of COPIED) to.style[prop] = style[prop];
}

function padX(el) {
	const style = getComputedStyle(el);
	return parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
}
